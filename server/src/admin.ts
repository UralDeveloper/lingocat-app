import type { FastifyInstance } from 'fastify';
import multipart from '@fastify/multipart';
import { z } from 'zod';
import { and, asc, count, desc, eq, gt, gte, inArray, like, or, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Db } from './db/index.js';
import * as s from './db/schema.js';
import type { Config } from './config.js';
import { authenticate, csrfOk, registerAdminAuth, type Setup } from './lib/adminAuth.js';
import { audioUrlSchema, exerciseTypes, parsePayload } from './lib/exercises.js';
import { getPremiumUntil } from './lib/usage.js';
import { today } from './lib/dates.js';

export type Sender = (chatId: number, text: string) => Promise<{ ok: boolean; retryAfter?: number }>;

const MAX_AUDIO = 2 * 1024 * 1024;

// Тип аудио определяем по содержимому, а не по имени или заголовку клиента
export function sniffAudio(b: Buffer): 'mp3' | 'ogg' | null {
  if (b.length < 4) return null;
  if (b.subarray(0, 4).toString('latin1') === 'OggS') return 'ogg';
  if (b.subarray(0, 3).toString('latin1') === 'ID3') return 'mp3';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'mp3';
  return null;
}

const id = z.coerce.number().int().positive();
const title = z.string().trim().min(1).max(200);
const order = z.number().int().min(0).max(100000);

export function registerAdmin(app: FastifyInstance, db: Db, cfg: Config, send: Sender, setup: Setup) {
  app.register(async (a) => {
    a.register(multipart, { limits: { fileSize: MAX_AUDIO, files: 1, fields: 0 } });

    // Админка не использует Bearer-токены приложения: общий хук авторизации пропускаем, проверка ниже
    a.addHook('onRoute', (o) => { o.config = { ...(o.config as object), public: true } as any; });
    a.addHook('onSend', async (_req, reply) => { reply.header('cache-control', 'no-store'); });

    // Сессия проверяется на сервере для каждого запроса, кроме входа/настройки
    a.addHook('preHandler', async (req, reply) => {
      if (!csrfOk(req, cfg)) return reply.code(403).send({ error: 'csrf' });
      if ((req.routeOptions.config as any)?.adminPublic) return;
      const me = authenticate(db, req);
      if (!me) return reply.code(401).send({ error: 'unauthorized' });
      req.adminId = me.aid;
      req.adminSessionId = me.sid;
    });

    registerAdminAuth(a, db, cfg, setup);

    a.get('/stats', async () => {
      const weekAgo = today(new Date(Date.now() - 6 * 86400000));
      const n = (r: { c: number } | undefined) => r?.c ?? 0;
      return {
        users: n(db.select({ c: count() }).from(s.users).get()),
        active7d: n(db.select({ c: count() }).from(s.users).where(gte(s.users.lastActiveDate, weekAgo)).get()),
        lessonsCompleted: db.select({ c: sql<number>`coalesce(sum(${s.dailyUsage.lessonsCompleted}), 0)` }).from(s.dailyUsage).get()?.c ?? 0,
        premium: n(db.select({ c: sql<number>`count(distinct ${s.subscriptions.userId})` }).from(s.subscriptions)
          .where(gt(s.subscriptions.premiumUntil, Date.now())).get()),
        adRewards: n(db.select({ c: count() }).from(s.adRewards).get()),
      };
    });

    // Контент
    a.get('/tree', async () => db.select().from(s.courses).all().map((c) => ({
      ...c,
      units: db.select().from(s.units).where(eq(s.units.courseId, c.id)).orderBy(asc(s.units.order)).all().map((u) => ({
        ...u,
        lessons: db.select({ id: s.lessons.id, title: s.lessons.title, order: s.lessons.order, xpReward: s.lessons.xpReward })
          .from(s.lessons).where(eq(s.lessons.unitId, u.id)).orderBy(asc(s.lessons.order)).all(),
      })),
    })));

    const notFound = (reply: any) => reply.code(404).send({ error: 'not found' });
    const nextOrder = (table: any, col: any, whereCol: any, v: number) =>
      (db.select({ m: sql<number>`coalesce(max(${col}), 0)` }).from(table).where(eq(whereCol, v)).get()?.m ?? 0) + 1;

    const courseBody = z.object({ title, level: z.string().trim().min(1).max(20), description: z.string().max(1000).nullish() });
    a.post('/courses', async (req) => db.insert(s.courses).values(courseBody.parse(req.body)).returning().get());
    a.patch('/courses/:id', async (req, reply) => {
      const cid = id.parse((req.params as any).id);
      const row = db.update(s.courses).set(courseBody.partial().parse(req.body)).where(eq(s.courses.id, cid)).returning().get();
      return row ?? notFound(reply);
    });
    a.delete('/courses/:id', async (req, reply) => {
      const cid = id.parse((req.params as any).id);
      if (!db.select().from(s.courses).where(eq(s.courses.id, cid)).get()) return notFound(reply);
      db.transaction((tx) => {
        const unitIds = tx.select({ i: s.units.id }).from(s.units).where(eq(s.units.courseId, cid)).all().map((r) => r.i);
        removeUnits(tx as unknown as Db, unitIds);
        tx.delete(s.courses).where(eq(s.courses.id, cid)).run();
      });
      return { ok: true };
    });

    const unitBody = z.object({ courseId: id, title, order: order.optional() });
    a.post('/units', async (req, reply) => {
      const b = unitBody.parse(req.body);
      if (!db.select().from(s.courses).where(eq(s.courses.id, b.courseId)).get()) return notFound(reply);
      return db.insert(s.units).values({ ...b, order: b.order ?? nextOrder(s.units, s.units.order, s.units.courseId, b.courseId) }).returning().get();
    });
    a.patch('/units/:id', async (req, reply) => {
      const b = unitBody.omit({ courseId: true }).partial().parse(req.body);
      return db.update(s.units).set(b).where(eq(s.units.id, id.parse((req.params as any).id))).returning().get() ?? notFound(reply);
    });
    a.delete('/units/:id', async (req, reply) => {
      const uid = id.parse((req.params as any).id);
      if (!db.select().from(s.units).where(eq(s.units.id, uid)).get()) return notFound(reply);
      db.transaction((tx) => removeUnits(tx as unknown as Db, [uid]));
      return { ok: true };
    });

    const lessonBody = z.object({ unitId: id, title, theory: z.string().max(20000).nullish(), xpReward: z.number().int().min(0).max(1000).optional(), order: order.optional() });
    a.get('/lessons/:id', async (req, reply) => {
      const lid = id.parse((req.params as any).id);
      const l = db.select().from(s.lessons).where(eq(s.lessons.id, lid)).get();
      if (!l) return notFound(reply);
      return { ...l, exercises: db.select().from(s.exercises).where(eq(s.exercises.lessonId, lid)).orderBy(asc(s.exercises.order)).all() };
    });
    a.post('/lessons', async (req, reply) => {
      const b = lessonBody.parse(req.body);
      if (!db.select().from(s.units).where(eq(s.units.id, b.unitId)).get()) return notFound(reply);
      return db.insert(s.lessons).values({ ...b, order: b.order ?? nextOrder(s.lessons, s.lessons.order, s.lessons.unitId, b.unitId) }).returning().get();
    });
    a.patch('/lessons/:id', async (req, reply) => {
      const b = lessonBody.omit({ unitId: true }).partial().parse(req.body);
      return db.update(s.lessons).set(b).where(eq(s.lessons.id, id.parse((req.params as any).id))).returning().get() ?? notFound(reply);
    });
    a.delete('/lessons/:id', async (req, reply) => {
      const lid = id.parse((req.params as any).id);
      if (!db.select().from(s.lessons).where(eq(s.lessons.id, lid)).get()) return notFound(reply);
      db.transaction((tx) => removeLessons(tx as unknown as Db, [lid]));
      return { ok: true };
    });

    const exBase = z.object({
      lessonId: id, type: z.enum(exerciseTypes), prompt: z.string().trim().min(1).max(500),
      payload: z.unknown(), audioUrl: audioUrlSchema.optional(), order: order.optional(),
    });
    a.post('/exercises', async (req, reply) => {
      const b = exBase.parse(req.body);
      if (!db.select().from(s.lessons).where(eq(s.lessons.id, b.lessonId)).get()) return notFound(reply);
      const payload = parsePayload(b.type, b.payload);
      return db.insert(s.exercises).values({
        lessonId: b.lessonId, type: b.type, prompt: b.prompt, payload, audioUrl: b.audioUrl || null,
        order: b.order ?? nextOrder(s.exercises, s.exercises.order, s.exercises.lessonId, b.lessonId),
      }).returning().get();
    });
    a.patch('/exercises/:id', async (req, reply) => {
      const eid = id.parse((req.params as any).id);
      const cur = db.select().from(s.exercises).where(eq(s.exercises.id, eid)).get();
      if (!cur) return notFound(reply);
      const b = exBase.omit({ lessonId: true }).partial().parse(req.body);
      const type = b.type ?? cur.type;
      const set: Partial<typeof s.exercises.$inferInsert> = {};
      if (b.type) set.type = b.type;
      if (b.prompt !== undefined) set.prompt = b.prompt;
      if (b.order !== undefined) set.order = b.order;
      if (b.audioUrl !== undefined) set.audioUrl = b.audioUrl || null;
      // при смене типа или payload проверяем итоговую пару заново
      if (b.payload !== undefined || b.type) set.payload = parsePayload(type, b.payload !== undefined ? b.payload : cur.payload);
      return db.update(s.exercises).set(set).where(eq(s.exercises.id, eid)).returning().get();
    });
    a.delete('/exercises/:id', async (req, reply) => {
      const r = db.delete(s.exercises).where(eq(s.exercises.id, id.parse((req.params as any).id))).returning().get();
      return r ? { ok: true } : notFound(reply);
    });

    // Слова
    const vocabBody = z.object({
      word: title, translation: title,
      transcription: z.string().max(100).nullish(), example: z.string().max(500).nullish(), audioUrl: audioUrlSchema.optional(),
    });
    a.get('/vocab', async (req) => {
      const q = z.object({ q: z.string().max(100).optional(), limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) }).parse(req.query);
      const w = q.q ? or(like(s.vocabItems.word, `%${q.q}%`), like(s.vocabItems.translation, `%${q.q}%`)) : undefined;
      return {
        total: db.select({ c: count() }).from(s.vocabItems).where(w).get()!.c,
        items: db.select().from(s.vocabItems).where(w).orderBy(asc(s.vocabItems.word)).limit(q.limit).offset(q.offset).all(),
      };
    });
    a.post('/vocab', async (req) => {
      const b = vocabBody.parse(req.body);
      return db.insert(s.vocabItems).values({ ...b, audioUrl: b.audioUrl || null }).returning().get();
    });
    a.patch('/vocab/:id', async (req, reply) => {
      const b = vocabBody.partial().parse(req.body);
      const set = { ...b, ...(b.audioUrl !== undefined ? { audioUrl: b.audioUrl || null } : {}) };
      return db.update(s.vocabItems).set(set).where(eq(s.vocabItems.id, id.parse((req.params as any).id))).returning().get() ?? notFound(reply);
    });
    a.delete('/vocab/:id', async (req, reply) => {
      const vid = id.parse((req.params as any).id);
      if (!db.select().from(s.vocabItems).where(eq(s.vocabItems.id, vid)).get()) return notFound(reply);
      db.transaction((tx) => {
        const cards = tx.select({ i: s.userCards.id }).from(s.userCards).where(eq(s.userCards.vocabId, vid)).all().map((r) => r.i);
        if (cards.length) tx.delete(s.reviewLogs).where(inArray(s.reviewLogs.cardId, cards)).run();
        tx.delete(s.userCards).where(eq(s.userCards.vocabId, vid)).run();
        tx.delete(s.vocabItems).where(eq(s.vocabItems.id, vid)).run();
      });
      return { ok: true };
    });

    // Аудио: имя файла — хеш содержимого, расширение по сигнатуре
    a.post('/audio', async (req, reply) => {
      const file = await req.file();
      if (!file) return reply.code(400).send({ error: 'file_required' });
      let buf: Buffer;
      try { buf = await file.toBuffer(); } catch { return reply.code(413).send({ error: 'file_too_large' }); }
      if (file.file.truncated || buf.length > MAX_AUDIO) return reply.code(413).send({ error: 'file_too_large' });
      const ext = sniffAudio(buf);
      if (!ext) return reply.code(415).send({ error: 'only_mp3_ogg' });
      const name = `${createHash('sha256').update(buf).digest('hex').slice(0, 32)}.${ext}`;
      const dir = resolve(cfg.audioDir);
      mkdirSync(dir, { recursive: true });
      writeFileSync(resolve(dir, name), buf);
      return { url: `/audio/${name}` };
    });

    // Пользователи
    const premiumInfo = (uid: number) => getPremiumUntil(db, uid);
    a.get('/users', async (req) => {
      const q = z.object({ q: z.string().max(100).optional(), limit: z.coerce.number().int().min(1).max(100).default(30), offset: z.coerce.number().int().min(0).default(0) }).parse(req.query);
      const term = q.q?.replace(/^@/, '');
      const w = term ? or(like(s.users.username, `%${term}%`), like(s.users.firstName, `%${term}%`), sql`cast(${s.users.tgId} as text) like ${'%' + term + '%'}`) : undefined;
      return {
        total: db.select({ c: count() }).from(s.users).where(w).get()!.c,
        items: db.select().from(s.users).where(w).orderBy(desc(s.users.createdAt)).limit(q.limit).offset(q.offset).all()
          .map((u) => ({
            id: u.id, tgId: u.tgId, username: u.username, firstName: u.firstName, xp: u.xp, streak: u.streak,
            lastActiveDate: u.lastActiveDate, muted: u.muted,
            premiumUntil: premiumInfo(u.id),
          })),
      };
    });
    a.post('/users/:id/premium', async (req, reply) => {
      const uid = id.parse((req.params as any).id);
      const { days } = z.object({ days: z.number().int().min(1).max(3650) }).parse(req.body);
      if (!db.select().from(s.users).where(eq(s.users.id, uid)).get()) return notFound(reply);
      const base = Math.max(Date.now(), premiumInfo(uid) ?? 0);
      db.insert(s.subscriptions).values({ userId: uid, source: 'admin', premiumUntil: base + days * 86400000 }).run();
      return { premiumUntil: premiumInfo(uid) };
    });
    a.delete('/users/:id/premium', async (req, reply) => {
      const uid = id.parse((req.params as any).id);
      if (!db.select().from(s.users).where(eq(s.users.id, uid)).get()) return notFound(reply);
      db.update(s.subscriptions).set({ premiumUntil: Date.now() })
        .where(and(eq(s.subscriptions.userId, uid), gt(s.subscriptions.premiumUntil, Date.now()))).run();
      return { premiumUntil: premiumInfo(uid) };
    });

    // Рассылка: фоновая задача, пауза между отправками
    interface Job { id: number; total: number; sent: number; failed: number; done: boolean }
    let job: Job | null = null;
    a.post('/broadcast', async (req, reply) => {
      const b = z.object({ text: z.string().trim().min(1).max(4000), userIds: z.array(id).max(10000).optional() }).parse(req.body);
      if (job && !job.done) return reply.code(409).send({ error: 'busy' });
      const rows = b.userIds
        ? db.select({ tgId: s.users.tgId }).from(s.users).where(inArray(s.users.id, b.userIds)).all()
        : db.select({ tgId: s.users.tgId }).from(s.users).all();
      const j: Job = { id: Date.now(), total: rows.length, sent: 0, failed: 0, done: rows.length === 0 };
      job = j;
      (async () => {
        for (const r of rows) {
          let res = await send(r.tgId, b.text).catch(() => ({ ok: false }) as { ok: boolean; retryAfter?: number });
          if (!res.ok && res.retryAfter) {
            await new Promise((x) => setTimeout(x, res.retryAfter! * 1000));
            res = await send(r.tgId, b.text).catch(() => ({ ok: false }));
          }
          res.ok ? j.sent++ : j.failed++;
          await new Promise((x) => setTimeout(x, cfg.broadcastDelayMs));
        }
        j.done = true;
      })();
      return j;
    });
    a.get('/broadcast', async () => job ?? { done: true, total: 0, sent: 0, failed: 0 });
  }, { prefix: '/admin' });
}

function removeLessons(tx: Db, lessonIds: number[]) {
  if (!lessonIds.length) return;
  tx.delete(s.exercises).where(inArray(s.exercises.lessonId, lessonIds)).run();
  tx.delete(s.lessonProgress).where(inArray(s.lessonProgress.lessonId, lessonIds)).run();
  tx.delete(s.lessons).where(inArray(s.lessons.id, lessonIds)).run();
}

function removeUnits(tx: Db, unitIds: number[]) {
  if (!unitIds.length) return;
  removeLessons(tx, tx.select({ i: s.lessons.id }).from(s.lessons).where(inArray(s.lessons.unitId, unitIds)).all().map((r) => r.i));
  tx.delete(s.units).where(inArray(s.units.id, unitIds)).run();
}
