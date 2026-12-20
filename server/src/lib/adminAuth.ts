import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { and, count, eq, gt, isNull, lt, ne } from 'drizzle-orm';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Db } from '../db/index.js';
import { adminAccounts, adminSessions } from '../db/schema.js';
import type { Config } from '../config.js';
import { dummyVerify, hashPassword, passwordProblem, verifyPassword } from './password.js';
import { makeFailLimiter } from './failLimiter.js';

export const SESSION_TTL_MS = 12 * 3600000;
export const COOKIE = 'lc_admin';
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'lingocat-admin';

declare module 'fastify' {
  interface FastifyRequest { adminId?: number; adminSessionId?: number }
}

const sha = (s: string) => createHash('sha256').update(s).digest();
const normLogin = (l: string) => l.trim().toLowerCase();
const LOGIN_RE = /^[a-z0-9._-]{3,32}$/;

// Одноразовый код установки: на диске в файле (права 600), в памяти только sha256
export function makeSetup(db: Db, cfg: Config, log?: { error: (m: string) => void }) {
  const file = resolve(cfg.setupCodeFile);
  let hash: Buffer | null = null;
  const hasAdmins = () => (db.select({ c: count() }).from(adminAccounts).get()?.c ?? 0) > 0;

  if (hasAdmins()) {
    rmSync(file, { force: true }); // остаток от прошлого запуска
  } else {
    const code = randomBytes(12).toString('base64url');
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, code + '\n', { mode: 0o600 });
      chmodSync(file, 0o600);
      hash = sha(code);
    } catch {
      log?.error('не удалось записать файл кода установки; первичная настройка недоступна');
    }
  }
  return {
    required: () => !hasAdmins(),
    available: () => !!hash,
    verify(code: string) { return !!hash && timingSafeEqual(sha(code.trim()), hash); },
    consume() { hash = null; rmSync(file, { force: true }); },
  };
}
export type Setup = ReturnType<typeof makeSetup>;

function readCookie(req: FastifyRequest): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim() || null;
  }
  return null;
}

// Проверка сессии по cookie: возвращает аккаунт и id сессии
export function authenticate(db: Db, req: FastifyRequest, now = Date.now()) {
  const token = readCookie(req);
  if (!token || token.length > 128) return null;
  const row = db.select({ sid: adminSessions.id, aid: adminAccounts.id, login: adminAccounts.login })
    .from(adminSessions).innerJoin(adminAccounts, eq(adminAccounts.id, adminSessions.accountId))
    .where(and(eq(adminSessions.tokenHash, sha(token).toString('hex')), isNull(adminSessions.revokedAt), gt(adminSessions.expiresAt, now))).get();
  return row ?? null;
}

// Регистрирует публичные маршруты входа/настройки и защищённые маршруты аккаунта внутри плагина /admin
export function registerAdminAuth(a: FastifyInstance, db: Db, cfg: Config, setup: Setup) {
  const pub = { config: { adminPublic: true } };
  const ipLimit = makeFailLimiter(5), loginLimit = makeFailLimiter(5), setupLimit = makeFailLimiter(5), pwLimit = makeFailLimiter(5);

  const cookie = (req: FastifyRequest, value: string, maxAge: number) => {
    const secure = cfg.production || req.protocol === 'https';
    // Path ограничен API админки (с подпутём за прокси), cookie не уходит на остальные адреса
    return `${COOKIE}=${value}; Path=${cfg.basePath}/api/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  };

  const startSession = (req: FastifyRequest, reply: FastifyReply, accountId: number) => {
    const now = Date.now();
    db.delete(adminSessions).where(lt(adminSessions.expiresAt, now - 86400000)).run();
    const token = randomBytes(32).toString('base64url');
    db.insert(adminSessions).values({
      tokenHash: sha(token).toString('hex'), accountId, createdAt: now, expiresAt: now + SESSION_TTL_MS,
      ip: req.ip, userAgent: String(req.headers['user-agent'] ?? '').slice(0, 200),
    }).run();
    db.update(adminAccounts).set({ lastLoginAt: now }).where(eq(adminAccounts.id, accountId)).run();
    reply.header('set-cookie', cookie(req, token, SESSION_TTL_MS / 1000));
  };

  const tooMany = (reply: FastifyReply, sec: number) => reply.code(429).header('retry-after', String(sec)).send({ error: 'too_many_attempts', retryAfter: sec });

  a.get('/state', pub, async (req) => {
    const me = authenticate(db, req);
    return { setupRequired: setup.required(), setupAvailable: setup.available(), authenticated: !!me, login: me?.login ?? null };
  });

  a.post('/login', pub, async (req, reply) => {
    const b = z.object({ login: z.string().max(100), password: z.string().max(500) }).parse(req.body ?? {});
    const login = normLogin(b.login);
    const ipKey = `ip:${req.ip}`, loginKey = `login:${login.slice(0, 64)}`;
    const wait = Math.max(ipLimit.blocked(ipKey), loginLimit.blocked(loginKey));
    if (wait) return tooMany(reply, wait);
    const acc = LOGIN_RE.test(login) ? db.select().from(adminAccounts).where(eq(adminAccounts.login, login)).get() : undefined;
    let ok = false;
    if (acc) ok = await verifyPassword(b.password, acc.passwordHash);
    else await dummyVerify(b.password);
    if (!ok) {
      ipLimit.fail(ipKey); loginLimit.fail(loginKey);
      return reply.code(401).send({ error: 'invalid_credentials' }); // один ответ на неверный логин и пароль
    }
    loginLimit.reset(loginKey);
    startSession(req, reply, acc!.id);
    return { ok: true, login: acc!.login };
  });

  // Первичная настройка: только пока нет аккаунтов и только с кодом установки
  a.post('/setup', pub, async (req, reply) => {
    const b = z.object({ code: z.string().max(100), login: z.string().max(100), password: z.string().max(500) }).parse(req.body ?? {});
    if (!setup.required()) return reply.code(409).send({ error: 'already_configured' });
    const key = `ip:${req.ip}`;
    const wait = setupLimit.blocked(key);
    if (wait) return tooMany(reply, wait);
    if (!setup.verify(b.code)) {
      setupLimit.fail(key);
      return reply.code(403).send({ error: 'bad_setup_code' });
    }
    const login = normLogin(b.login);
    if (!LOGIN_RE.test(login)) return reply.code(400).send({ error: 'bad_login' });
    const pp = passwordProblem(b.password);
    if (pp) return reply.code(400).send({ error: pp });
    const passwordHash = await hashPassword(b.password);
    // проверка и вставка синхронны: параллельный запрос не создаст второй аккаунт
    if (!setup.required() || !setup.verify(b.code)) return reply.code(409).send({ error: 'already_configured' });
    const acc = db.insert(adminAccounts).values({ login, passwordHash }).returning().get();
    setup.consume();
    startSession(req, reply, acc.id);
    return { ok: true, login };
  });

  // Всё ниже требует сессии (проверка в preHandler плагина)
  a.get('/me', async (req) => {
    const acc = db.select().from(adminAccounts).where(eq(adminAccounts.id, req.adminId!)).get()!;
    return { login: acc.login, createdAt: acc.createdAt, lastLoginAt: acc.lastLoginAt };
  });

  a.post('/logout', async (req, reply) => {
    db.update(adminSessions).set({ revokedAt: Date.now() }).where(eq(adminSessions.id, req.adminSessionId!)).run();
    reply.header('set-cookie', cookie(req, '', 0));
    return { ok: true };
  });

  a.post('/password', async (req, reply) => {
    const b = z.object({ current: z.string().max(500), next: z.string().max(500) }).parse(req.body ?? {});
    const key = `acc:${req.adminId}`;
    const wait = pwLimit.blocked(key);
    if (wait) return tooMany(reply, wait);
    const acc = db.select().from(adminAccounts).where(eq(adminAccounts.id, req.adminId!)).get()!;
    if (!(await verifyPassword(b.current, acc.passwordHash))) {
      pwLimit.fail(key);
      return reply.code(403).send({ error: 'wrong_password' });
    }
    pwLimit.reset(key);
    const pp = passwordProblem(b.next);
    if (pp) return reply.code(400).send({ error: pp });
    if (b.next === b.current) return reply.code(400).send({ error: 'same_password' });
    db.update(adminAccounts).set({ passwordHash: await hashPassword(b.next) }).where(eq(adminAccounts.id, acc.id)).run();
    // остальные сессии аккаунта завершаются
    db.update(adminSessions).set({ revokedAt: Date.now() })
      .where(and(eq(adminSessions.accountId, acc.id), ne(adminSessions.id, req.adminSessionId!), isNull(adminSessions.revokedAt))).run();
    return { ok: true };
  });

  a.get('/sessions', async (req) => db.select().from(adminSessions)
    .where(and(eq(adminSessions.accountId, req.adminId!), isNull(adminSessions.revokedAt), gt(adminSessions.expiresAt, Date.now()))).all()
    .map((s) => ({ id: s.id, createdAt: s.createdAt, expiresAt: s.expiresAt, ip: s.ip, userAgent: s.userAgent, current: s.id === req.adminSessionId })));

  a.delete('/sessions/:id', async (req, reply) => {
    const sid = z.coerce.number().int().positive().parse((req.params as any).id);
    const r = db.update(adminSessions).set({ revokedAt: Date.now() })
      .where(and(eq(adminSessions.id, sid), eq(adminSessions.accountId, req.adminId!), isNull(adminSessions.revokedAt))).run();
    return r.changes ? { ok: true } : reply.code(404).send({ error: 'not found' });
  });
}

// CSRF для изменяющих запросов: обязательный заголовок (cross-origin без CORS его не отправит)
// и, если браузер прислал Origin, он должен совпадать с хостом сервера или быть разрешённым
export function csrfOk(req: FastifyRequest, cfg: Config): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
  if (req.headers[CSRF_HEADER] !== CSRF_VALUE) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  if (origin === 'null') return false;
  try {
    const u = new URL(origin);
    if (u.host === req.host) return true;
    if (cfg.corsOrigins.includes(origin)) return true;
    return !cfg.production && /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
  } catch { return false; }
}
