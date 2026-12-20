import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { and, count, eq, gt, isNull, lt } from 'drizzle-orm';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Db } from '../db/index.js';
import { adminLogins, adminSessions } from '../db/schema.js';
import type { Config } from '../config.js';
import { signSession } from './session.js';
import { isAdminUser } from './admin.js';
import { makeLimiter } from './rateLimit.js';

export const LOGIN_TTL_MS = 5 * 60000;
export const SESSION_TTL_MS = 12 * 3600000;
const MAX_PENDING = 500;

const hash = (code: string) => createHash('sha256').update(code).digest('hex');
const validCode = (c: string) => /^[A-Za-z0-9_-]{22}$/.test(c);

// Бот: подтверждение кода отправителем-админом. Возвращает итог для ответа пользователю.
export function confirmLogin(db: Db, userId: number, code: string, now = Date.now()): 'ok' | 'expired' {
  if (!validCode(code)) return 'expired';
  const r = db.update(adminLogins).set({ userId })
    .where(and(eq(adminLogins.codeHash, hash(code)), gt(adminLogins.expiresAt, now), isNull(adminLogins.userId), isNull(adminLogins.consumedAt)))
    .run();
  return r.changes ? 'ok' : 'expired';
}

export async function revokeSession(db: Db, jti: string) {
  db.update(adminSessions).set({ revokedAt: Date.now() }).where(eq(adminSessions.jti, jti)).run();
}

export function sessionActive(db: Db, jti: string, now = Date.now()): boolean {
  const s = db.select().from(adminSessions).where(eq(adminSessions.jti, jti)).get();
  return !!s && !s.revokedAt && s.expiresAt > now;
}

// Публичные эндпоинты входа (без токена). Коды не логируются.
export function registerAdminLogin(app: FastifyInstance, db: Db, cfg: Config) {
  const startLimit = makeLimiter(10, 60000);
  const pollLimit = makeLimiter(60, 60000);
  const pub = { config: { public: true } };

  app.post('/admin/login/start', pub, async (req, reply) => {
    if (!startLimit(req.ip)) return reply.code(429).send({ error: 'rate_limited' });
    const now = Date.now();
    db.delete(adminLogins).where(lt(adminLogins.expiresAt, now - 3600000)).run();
    db.delete(adminSessions).where(lt(adminSessions.expiresAt, now - 86400000)).run();
    const pending = db.select({ c: count() }).from(adminLogins).where(gt(adminLogins.expiresAt, now)).get()?.c ?? 0;
    if (pending >= MAX_PENDING) return reply.code(429).send({ error: 'rate_limited' });
    const code = randomBytes(16).toString('base64url'); // 128 бит
    db.insert(adminLogins).values({ codeHash: hash(code), expiresAt: now + LOGIN_TTL_MS }).run();
    return { code, link: `https://t.me/${cfg.botUsername}?start=login_${code}`, expiresIn: LOGIN_TTL_MS / 1000 };
  });

  app.post('/admin/login/poll', pub, async (req, reply) => {
    if (!pollLimit(req.ip)) return reply.code(429).send({ error: 'rate_limited' });
    const { code } = z.object({ code: z.string().max(64) }).parse(req.body ?? {});
    if (!validCode(code)) return reply.code(410).send({ status: 'expired' });
    const now = Date.now();
    const row = db.select().from(adminLogins).where(eq(adminLogins.codeHash, hash(code))).get();
    if (!row || row.consumedAt || row.expiresAt <= now) return reply.code(410).send({ status: 'expired' });
    if (!row.userId) return { status: 'pending' };
    // код одноразовый: токен выдаётся ровно один раз
    const used = db.update(adminLogins).set({ consumedAt: now })
      .where(and(eq(adminLogins.id, row.id), isNull(adminLogins.consumedAt))).run();
    if (!used.changes) return reply.code(410).send({ status: 'expired' });
    if (!isAdminUser(db, cfg, row.userId)) return reply.code(403).send({ error: 'forbidden' });
    const jti = randomUUID();
    db.insert(adminSessions).values({ jti, userId: row.userId, expiresAt: now + SESSION_TTL_MS }).run();
    const token = await signSession(row.userId, cfg.jwtSecret, { ttl: '12h', jti });
    return { status: 'ok', token, expiresIn: SESSION_TTL_MS / 1000 };
  });
}
