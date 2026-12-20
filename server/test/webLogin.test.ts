import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, runMigrations } from '../src/db/index.js';
import { seed } from '../src/seed.js';
import { buildApp } from '../src/app.js';
import { handleUpdate } from '../src/bot.js';
import { config, type Config } from '../src/config.js';
import * as s from '../src/db/schema.js';

const webDir = mkdtempSync(join(tmpdir(), 'web-'));
mkdirSync(join(webDir, 'assets'));
writeFileSync(join(webDir, 'index.html'), '<!doctype html><div id="root"></div>');
writeFileSync(join(webDir, 'assets', 'app-abc123.js'), 'console.log(1)');

const cfg: Config = { ...config, devAuth: false, jwtSecret: 'test', botToken: 't:1', adminTelegramIds: [111], webDir, reminderHour: 0 };
const db = createDb(':memory:');
runMigrations(db);
seed(db);
const app = buildApp(db, cfg, { legacyRoutes: false });
const replies: string[] = [];
const call = async (_m: string, b: any) => { if (b?.text) replies.push(b.text); return { ok: true }; };
const ip = (n: string) => ({ 'x-forwarded-for': n });

const start = async (remote = '10.0.0.1') =>
  (await app.inject({ method: 'POST', url: '/api/admin/login/start', remoteAddress: remote })).json() as { code: string; link: string; expiresIn: number };
const poll = (code: string, remote = '10.0.0.1') =>
  app.inject({ method: 'POST', url: '/api/admin/login/poll', payload: { code }, remoteAddress: remote });
const botStart = (tgId: number, code: string) => handleUpdate(db, cfg, {
  update_id: 1, message: { message_id: 1, text: `/start login_${code}`, from: { id: tgId, first_name: 'x' }, chat: { id: tgId, type: 'private' } },
}, call);

describe('вход в веб-админку через бота', () => {
  it('успешный вход: код -> подтверждение в боте -> токен -> запросы -> выход', async () => {
    const st = await start('10.1.0.1');
    expect(st.code).toMatch(/^[A-Za-z0-9_-]{22}$/); // 128 бит
    expect(st.link).toBe(`https://t.me/lingocat_bot?start=login_${st.code}`);
    expect((await poll(st.code, '10.1.0.1')).json()).toEqual({ status: 'pending' });
    // в базе только хэш
    expect(db.select().from(s.adminLogins).all().some((r) => r.codeHash.includes(st.code))).toBe(false);
    await botStart(111, st.code);
    expect(replies.at(-1)).toContain('подтверждён');
    const ok = (await poll(st.code, '10.1.0.1')).json();
    expect(ok.status).toBe('ok');
    const auth = { authorization: `Bearer ${ok.token}` };
    expect((await app.inject({ method: 'GET', url: '/api/admin/stats', headers: auth })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/api/admin/logout', headers: auth })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/admin/stats', headers: auth })).statusCode).toBe(401);
  });

  it('повторное использование кода отклоняется', async () => {
    const st = await start('10.2.0.1');
    await botStart(111, st.code);
    expect((await poll(st.code, '10.2.0.1')).json().status).toBe('ok');
    const again = await poll(st.code, '10.2.0.1');
    expect(again.statusCode).toBe(410);
    // и повторное подтверждение в боте уже не проходит
    await botStart(111, st.code);
    expect(replies.at(-1)).toContain('устарел');
  });

  it('просроченный код', async () => {
    const st = await start('10.3.0.1');
    db.update(s.adminLogins).set({ expiresAt: Date.now() - 1000 }).run();
    await botStart(111, st.code);
    expect(replies.at(-1)).toContain('устарел');
    expect((await poll(st.code, '10.3.0.1')).statusCode).toBe(410);
  });

  it('не админ получает отказ, токен не выдаётся', async () => {
    const st = await start('10.4.0.1');
    await botStart(222, st.code);
    expect(replies.at(-1)).toContain('администратор');
    expect((await poll(st.code, '10.4.0.1')).json()).toEqual({ status: 'pending' });
  });

  it('мусорный и чужой код не подходят', async () => {
    expect((await poll('x', '10.5.0.1')).statusCode).toBe(410);
    expect((await poll('A'.repeat(22), '10.5.0.1')).statusCode).toBe(410);
  });

  it('rate limit по IP на start и poll', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await app.inject({ method: 'POST', url: '/api/admin/login/start', remoteAddress: '10.9.0.1' })).statusCode);
    expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true);
    expect(codes[10]).toBe(429);
    // другой IP не затронут
    expect((await app.inject({ method: 'POST', url: '/api/admin/login/start', remoteAddress: '10.9.0.2' })).statusCode).toBe(200);
    let last = 0;
    for (let i = 0; i < 62; i++) last = (await poll('A'.repeat(22), '10.9.0.3')).statusCode;
    expect(last).toBe(429);
  });
});

describe('раздача фронта', () => {
  it('/, /admin и вложенные пути отдают index.html без кэша', async () => {
    for (const u of ['/', '/admin', '/admin/x']) {
      const r = await app.inject({ method: 'GET', url: u });
      expect(r.statusCode, u).toBe(200);
      expect(r.headers['content-type']).toContain('text/html');
      expect(r.headers['cache-control']).toBe('no-cache');
      expect(r.headers['x-content-type-options']).toBe('nosniff');
      expect(r.headers['x-frame-options']).toBeUndefined();
    }
  });
  it('ассеты immutable, неизвестный файл 404, API без токена 401', async () => {
    const a = await app.inject({ method: 'GET', url: '/assets/app-abc123.js' });
    expect(a.statusCode).toBe(200);
    expect(a.headers['cache-control']).toContain('immutable');
    expect((await app.inject({ method: 'GET', url: '/assets/nope.js' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/courses' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/nope' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/courses' })).headers['content-type']).toContain('text/html');
  });
});
