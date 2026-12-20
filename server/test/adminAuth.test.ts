import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, runMigrations } from '../src/db/index.js';
import { buildApp } from '../src/app.js';
import { config, type Config } from '../src/config.js';
import * as s from '../src/db/schema.js';
import { makeFailLimiter } from '../src/lib/failLimiter.js';
import { hashPassword, verifyPassword } from '../src/lib/password.js';

const H = { 'x-requested-with': 'lingocat-admin' };
const PW = 'correct horse battery';

function setupApp(over: Partial<Config> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'adm-'));
  const webDir = join(dir, 'web');
  mkdirSync(join(webDir, 'assets'), { recursive: true });
  writeFileSync(join(webDir, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(join(webDir, 'admin.html'), '<!doctype html><meta name="robots" content="noindex"><div id="root"></div>');
  const cfg: Config = { ...config, devAuth: false, jwtSecret: 'test', botToken: 't:1', webDir, setupCodeFile: join(dir, 'ops', 'setup_code'), basePath: '/tgLang', ...over };
  const db = createDb(':memory:');
  runMigrations(db);
  const app = buildApp(db, cfg, { legacyRoutes: false });
  const post = (url: string, payload: unknown, headers: Record<string, string> = {}, remoteAddress = '10.0.0.1') =>
    app.inject({ method: 'POST', url, payload: payload as any, headers: { ...H, ...headers }, remoteAddress });
  const code = () => readFileSync(cfg.setupCodeFile, 'utf8').trim();
  const cookieOf = (r: { headers: Record<string, any> }) => String(r.headers['set-cookie']).split(';')[0];
  const createAdmin = async (login = 'owner', password = PW) => {
    const r = await post('/api/admin/setup', { code: code(), login, password });
    return cookieOf(r);
  };
  return { app, db, cfg, post, code, cookieOf, createAdmin, dir };
}

describe('первичная настройка', () => {
  it('код установки в файле с правами 600; без кода и с чужим кодом аккаунт не создаётся', async () => {
    const t = setupApp();
    expect(statSync(t.cfg.setupCodeFile).mode & 0o777).toBe(0o600);
    expect(t.code().length).toBeGreaterThanOrEqual(16);
    const st = (await t.app.inject({ method: 'GET', url: '/api/admin/state' })).json();
    expect(st).toMatchObject({ setupRequired: true, setupAvailable: true, authenticated: false });
    expect((await t.post('/api/admin/setup', { login: 'owner', password: PW })).statusCode).toBe(400);
    expect((await t.post('/api/admin/setup', { code: 'wrong', login: 'owner', password: PW })).statusCode).toBe(403);
    expect(t.db.select().from(s.adminAccounts).all()).toHaveLength(0);
  });
  it('с кодом: аккаунт со scrypt-хэшем, сессия, файл удалён, повторная настройка 409', async () => {
    const t = setupApp();
    const code = t.code();
    const weak = await t.post('/api/admin/setup', { code, login: 'owner', password: 'short' });
    expect(weak.statusCode).toBe(400);
    expect(weak.json().error).toBe('password_too_short');
    expect((await t.post('/api/admin/setup', { code, login: 'a b', password: PW })).statusCode).toBe(400);
    const r = await t.post('/api/admin/setup', { code, login: 'Owner', password: PW });
    expect(r.statusCode).toBe(200);
    const acc = t.db.select().from(s.adminAccounts).get()!;
    expect(acc.login).toBe('owner');
    expect(acc.passwordHash).toMatch(/^scrypt\$\d+\$8\$1\$/);
    expect(acc.passwordHash).not.toContain(PW);
    expect(existsSync(t.cfg.setupCodeFile)).toBe(false);
    const me = await t.app.inject({ method: 'GET', url: '/api/admin/me', headers: { cookie: t.cookieOf(r) } });
    expect(me.json().login).toBe('owner');
    expect((await t.post('/api/admin/setup', { code, login: 'second', password: PW })).statusCode).toBe(409);
    expect(t.db.select().from(s.adminAccounts).all()).toHaveLength(1);
  });
  it('подбор кода установки блокируется', async () => {
    const t = setupApp();
    for (let i = 0; i < 5; i++) expect((await t.post('/api/admin/setup', { code: 'x' + i, login: 'owner', password: PW })).statusCode).toBe(403);
    const r = await t.post('/api/admin/setup', { code: t.code(), login: 'owner', password: PW });
    expect(r.statusCode).toBe(429);
  });
  it('если админы уже есть, остаточный файл кода удаляется при старте', async () => {
    const t = setupApp();
    await t.createAdmin();
    writeFileSync(t.cfg.setupCodeFile, 'stale');
    buildApp(t.db, t.cfg, { legacyRoutes: false });
    expect(existsSync(t.cfg.setupCodeFile)).toBe(false);
  });
});

describe('вход и сессия', () => {
  it('успешный вход: cookie HttpOnly, SameSite=Strict, Path с подпутём, Secure за https-прокси', async () => {
    const t = setupApp({ trustProxy: true });
    await t.createAdmin();
    const r = await t.post('/api/admin/login', { login: ' OWNER ', password: PW }, { 'x-forwarded-proto': 'https' });
    expect(r.statusCode).toBe(200);
    const c = String(r.headers['set-cookie']);
    expect(c).toMatch(/^lc_admin=[A-Za-z0-9_-]{40,}/);
    expect(c).toContain('HttpOnly');
    expect(c).toContain('Secure');
    expect(c).toContain('SameSite=Strict');
    expect(c).toContain('Path=/tgLang/api/admin');
    expect(c).toContain('Max-Age=43200');
    expect(t.db.select().from(s.adminAccounts).get()!.lastLoginAt).toBeGreaterThan(0);
    // в базе только хэш токена
    const token = c.split(';')[0].split('=')[1];
    expect(t.db.select().from(s.adminSessions).all().some((x) => x.tokenHash === token)).toBe(false);
    expect((await t.app.inject({ method: 'GET', url: '/api/admin/stats', headers: { cookie: t.cookieOf(r) } })).statusCode).toBe(200);
  });
  it('неверный пароль и неверный логин дают одинаковый ответ', async () => {
    const t = setupApp();
    await t.createAdmin();
    const a = await t.post('/api/admin/login', { login: 'owner', password: 'wrong password!!' });
    const b = await t.post('/api/admin/login', { login: 'nobody', password: 'wrong password!!' });
    const c = await t.post('/api/admin/login', { login: '', password: '' });
    for (const r of [a, b, c]) { expect(r.statusCode).toBe(401); expect(r.headers['set-cookie']).toBeUndefined(); }
    expect(a.body).toBe(b.body);
    expect(a.body).toBe(c.body);
  });
  it('5 неудач подряд блокируют вход даже с верным паролем (по логину и по IP)', async () => {
    const t = setupApp();
    await t.createAdmin();
    for (let i = 0; i < 5; i++) expect((await t.post('/api/admin/login', { login: 'owner', password: 'bad password ' + i }, {}, `10.1.0.${i}`)).statusCode).toBe(401);
    const byLogin = await t.post('/api/admin/login', { login: 'owner', password: PW }, {}, '10.1.0.99');
    expect(byLogin.statusCode).toBe(429);
    expect(Number(byLogin.headers['retry-after'])).toBeGreaterThan(800);
    // по IP: разные логины с одного адреса
    for (let i = 0; i < 5; i++) await t.post('/api/admin/login', { login: 'u' + i + 'xx', password: 'bad password' }, {}, '10.2.0.1');
    expect((await t.post('/api/admin/login', { login: 'owner', password: PW }, {}, '10.2.0.1')).statusCode).toBe(429);
  });
  it('лимитер: блок на 15 минут, потом снова можно', () => {
    const l = makeFailLimiter(5, 15 * 60000);
    for (let i = 0; i < 5; i++) l.fail('k', 1000);
    expect(l.blocked('k', 2000)).toBeGreaterThan(0);
    expect(l.blocked('k', 1000 + 15 * 60000 - 1)).toBeGreaterThan(0);
    expect(l.blocked('k', 1000 + 15 * 60000)).toBe(0);
    for (let i = 0; i < 4; i++) l.fail('z', 1000);
    l.reset('z');
    l.fail('z', 1000);
    expect(l.blocked('z', 1000)).toBe(0);
  });
  it('истёкшая сессия не работает', async () => {
    const t = setupApp();
    const cookie = await t.createAdmin();
    expect((await t.app.inject({ method: 'GET', url: '/api/admin/stats', headers: { cookie } })).statusCode).toBe(200);
    t.db.update(s.adminSessions).set({ expiresAt: Date.now() - 1000 }).run();
    expect((await t.app.inject({ method: 'GET', url: '/api/admin/stats', headers: { cookie } })).statusCode).toBe(401);
  });
  it('выход отзывает сессию на сервере', async () => {
    const t = setupApp();
    const cookie = await t.createAdmin();
    const out = await t.post('/api/admin/logout', {}, { cookie });
    expect(out.statusCode).toBe(200);
    expect(String(out.headers['set-cookie'])).toContain('Max-Age=0');
    expect((await t.app.inject({ method: 'GET', url: '/api/admin/stats', headers: { cookie } })).statusCode).toBe(401);
    expect(t.db.select().from(s.adminSessions).get()!.revokedAt).toBeGreaterThan(0);
  });
  it('/admin/* без сессии, с мусорной cookie и токеном приложения даёт 401', async () => {
    const t = setupApp();
    await t.createAdmin();
    for (const u of ['/api/admin/stats', '/api/admin/me', '/api/admin/tree', '/api/admin/users', '/api/admin/sessions', '/api/admin/broadcast']) {
      expect((await t.app.inject({ method: 'GET', url: u })).statusCode, u).toBe(401);
      expect((await t.app.inject({ method: 'GET', url: u, headers: { cookie: 'lc_admin=abc' } })).statusCode, u).toBe(401);
    }
    for (const u of ['/api/admin/courses', '/api/admin/password', '/api/admin/logout']) {
      expect((await t.post(u, {})).statusCode, u).toBe(401);
    }
  });
});

describe('CSRF и заголовки', () => {
  it('изменяющие запросы без заголовка или с чужим Origin отклоняются', async () => {
    const t = setupApp();
    const cookie = await t.createAdmin();
    const body = { title: 'X', level: 'A1' };
    const noHdr = await t.app.inject({ method: 'POST', url: '/api/admin/courses', headers: { cookie }, payload: body });
    expect(noHdr.statusCode).toBe(403);
    const evil = await t.post('/api/admin/courses', body, { cookie, origin: 'https://evil.example' });
    expect(evil.statusCode).toBe(403);
    expect((await t.post('/api/admin/login', { login: 'owner', password: PW }, { origin: 'https://evil.example' })).statusCode).toBe(403);
    const same = await t.post('/api/admin/courses', body, { cookie, origin: 'http://localhost:80', host: 'localhost:80' });
    expect(same.statusCode).toBe(200);
  });
  it('no-store для /api/admin/*, noindex для /admin и страница админки отдельная', async () => {
    const t = setupApp();
    const r = await t.app.inject({ method: 'GET', url: '/api/admin/state' });
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['x-robots-tag']).toContain('noindex');
    const p = await t.app.inject({ method: 'GET', url: '/admin' });
    expect(p.statusCode).toBe(200);
    expect(p.headers['x-robots-tag']).toContain('noindex');
    expect(p.body).toContain('name="robots" content="noindex"');
    expect((await t.app.inject({ method: 'GET', url: '/admin/x' })).body).toContain('noindex');
    const home = await t.app.inject({ method: 'GET', url: '/' });
    expect(home.body).not.toContain('noindex');
    expect(home.headers['x-robots-tag']).toBeUndefined();
    expect((await t.app.inject({ method: 'GET', url: '/api/courses' })).statusCode).toBe(401);
  });
});

describe('аккаунт', () => {
  it('смена пароля: нужен текущий, минимум 12, другие сессии завершаются', async () => {
    const t = setupApp();
    const c1 = await t.createAdmin();
    const c2 = t.cookieOf(await t.post('/api/admin/login', { login: 'owner', password: PW }));
    expect((await t.post('/api/admin/password', { current: 'nope nope nope', next: 'brand new password' }, { cookie: c1 })).statusCode).toBe(403);
    expect((await t.post('/api/admin/password', { current: PW, next: 'short' }, { cookie: c1 })).statusCode).toBe(400);
    expect((await t.post('/api/admin/password', { current: PW, next: PW }, { cookie: c1 })).statusCode).toBe(400);
    expect((await t.post('/api/admin/password', { current: PW, next: 'brand new password' }, { cookie: c1 })).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: '/api/admin/me', headers: { cookie: c1 } })).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: '/api/admin/me', headers: { cookie: c2 } })).statusCode).toBe(401);
    expect((await t.post('/api/admin/login', { login: 'owner', password: PW })).statusCode).toBe(401);
    expect((await t.post('/api/admin/login', { login: 'owner', password: 'brand new password' })).statusCode).toBe(200);
  });
  it('список и отзыв сессий', async () => {
    const t = setupApp();
    const c1 = await t.createAdmin();
    const c2 = t.cookieOf(await t.post('/api/admin/login', { login: 'owner', password: PW }));
    const list = (await t.app.inject({ method: 'GET', url: '/api/admin/sessions', headers: { cookie: c1 } })).json();
    expect(list).toHaveLength(2);
    const other = list.find((x: any) => !x.current);
    expect(JSON.stringify(list)).not.toContain('tokenHash');
    expect((await t.app.inject({ method: 'DELETE', url: `/api/admin/sessions/${other.id}`, headers: { cookie: c1, ...H } })).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: '/api/admin/me', headers: { cookie: c2 } })).statusCode).toBe(401);
    expect((await t.app.inject({ method: 'GET', url: '/api/admin/me', headers: { cookie: c1 } })).statusCode).toBe(200);
  });
  it('scrypt: верный и неверный пароль, соль случайная', async () => {
    const a = await hashPassword(PW), b = await hashPassword(PW);
    expect(a).not.toBe(b);
    expect(await verifyPassword(PW, a)).toBe(true);
    expect(await verifyPassword(PW + '!', a)).toBe(false);
    expect(await verifyPassword(PW, 'garbage')).toBe(false);
  });
});
