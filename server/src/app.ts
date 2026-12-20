import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import cors from '@fastify/cors';
import { z } from 'zod';
import { and, asc, eq, lte, notInArray, sql } from 'drizzle-orm';
import { createEmptyCard, fsrs, State, type Card, type Grade } from 'ts-fsrs';
import type { Db } from './db/index.js';
import * as s from './db/schema.js';
import type { Config } from './config.js';
import { verifyInitData } from './lib/initData.js';
import { readSession, signSession } from './lib/session.js';
import { makeSetup } from './lib/adminAuth.js';
import { today, yesterday } from './lib/dates.js';
import { adsToday, buildMe, getPremiumUntil, getUsage } from './lib/usage.js';
import { createReadStream, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createPremiumInvoice, makeSender } from './bot.js';
import { registerAdmin, type Sender } from './admin.js';

declare module 'fastify' {
  interface FastifyRequest { userId: number }
}

const scheduler = fsrs();
const NEW_PER_SESSION = 10;

export function buildApp(db: Db, cfg: Config, deps: { send?: Sender; legacyRoutes?: boolean } = {}) {
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test', trustProxy: cfg.trustProxy });
  // Фронт отдаётся с того же origin; CORS нужен только для явно разрешённых источников и локальной разработки
  const allowed = (o: string) => cfg.corsOrigins.includes(o) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
  app.register(cors, {
    origin: (origin, cb) => cb(null, !origin || allowed(origin)),
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  // Код первичной настройки админки (если нет аккаунтов) создаётся один раз на процесс
  const setup = makeSetup(db, cfg, app.log);

  const routes = async (app: FastifyInstance) => {
    // Авторизация по Bearer-токену сессии (кроме /auth и /health)
    app.addHook('preHandler', async (req, reply) => {
      if (req.method === 'OPTIONS' || (req.routeOptions.config as any)?.public) return;
      const h = req.headers.authorization ?? '';
      try {
        req.userId = await readSession(h.replace(/^Bearer /, ''), cfg.jwtSecret);
      } catch {
        return reply.code(401).send({ error: 'unauthorized' });
      }
    });

    app.get('/health', { config: { public: true } }, async () => ({ ok: true }));

    app.post('/auth', { config: { public: true } }, async (req, reply) => {
      const body = z.object({ initData: z.string().optional(), dev: z.boolean().optional() }).parse(req.body ?? {});
      let tg: { id: number; first_name?: string; username?: string; language_code?: string };
      if (body.dev && cfg.devAuth) {
        tg = { id: 1000001, first_name: 'Dev', username: 'dev_user', language_code: 'ru' };
      } else {
        try {
          tg = verifyInitData(body.initData ?? '', cfg.botToken).user;
        } catch {
          return reply.code(401).send({ error: 'invalid initData' });
        }
      }
      const existing = db.select().from(s.users).where(eq(s.users.tgId, tg.id)).get();
      const fields = { username: tg.username ?? null, firstName: tg.first_name ?? null, languageCode: tg.language_code ?? null };
      let userId = existing?.id;
      if (existing) db.update(s.users).set(fields).where(eq(s.users.id, existing.id)).run();
      else userId = db.insert(s.users).values({ tgId: tg.id, ...fields }).returning({ id: s.users.id }).get().id;
      return { token: await signSession(userId!, cfg.jwtSecret), me: buildMe(db, cfg, userId!) };
    });

    app.get('/me', async (req) => buildMe(db, cfg, req.userId));

    // Аудио: только файлы с именем-хешем
    app.get('/audio/:file', { config: { public: true } }, async (req, reply) => {
      const file = String((req.params as any).file);
      if (!/^[a-f0-9]{32}\.(mp3|ogg)$/.test(file)) return reply.code(404).send({ error: 'not found' });
      const path = resolve(cfg.audioDir, file);
      if (!existsSync(path)) return reply.code(404).send({ error: 'not found' });
      return reply.header('content-type', file.endsWith('.mp3') ? 'audio/mpeg' : 'audio/ogg')
        .header('cache-control', 'public, max-age=31536000, immutable').send(createReadStream(path));
    });

    registerAdmin(app, db, cfg, deps.send ?? makeSender(cfg), setup);

    app.get('/courses', async (req) => {
      const done = new Set(db.select({ l: s.lessonProgress.lessonId }).from(s.lessonProgress)
        .where(and(eq(s.lessonProgress.userId, req.userId), sql`${s.lessonProgress.completedAt} is not null`)).all().map((r) => r.l));
      return db.select().from(s.courses).all().map((c) => ({
        ...c,
        units: db.select().from(s.units).where(eq(s.units.courseId, c.id)).orderBy(asc(s.units.order)).all().map((u) => ({
          id: u.id, title: u.title,
          lessons: db.select({ id: s.lessons.id, title: s.lessons.title, xpReward: s.lessons.xpReward })
            .from(s.lessons).where(eq(s.lessons.unitId, u.id)).orderBy(asc(s.lessons.order)).all()
            .map((l) => ({ ...l, completed: done.has(l.id) })),
        })),
      }));
    });

    app.get('/lessons/:id', async (req, reply) => {
      const id = Number((req.params as any).id);
      const lesson = db.select().from(s.lessons).where(eq(s.lessons.id, id)).get();
      if (!lesson) return reply.code(404).send({ error: 'not found' });
      const me = buildMe(db, cfg, req.userId);
      if (!me.energy.unlimited && me.energy.left! <= 0) return reply.code(402).send({ error: 'no_energy', energy: me.energy });
      const exercises = db.select().from(s.exercises).where(eq(s.exercises.lessonId, id)).orderBy(asc(s.exercises.order)).all();
      return { ...lesson, exercises };
    });

    app.post('/lessons/:id/complete', async (req, reply) => {
      const id = Number((req.params as any).id);
      const { correct, total } = z.object({ correct: z.number().int().min(0), total: z.number().int().min(1) })
        .refine((v) => v.correct <= v.total).parse(req.body);
      const lesson = db.select().from(s.lessons).where(eq(s.lessons.id, id)).get();
      if (!lesson) return reply.code(404).send({ error: 'not found' });
      const me = buildMe(db, cfg, req.userId);
      if (!me.energy.unlimited && me.energy.left! <= 0) return reply.code(402).send({ error: 'no_energy', energy: me.energy });

      // TODO: результат присылает клиент; для защиты от накрутки проверять ответы на сервере
      const score = correct / total;
      const xp = Math.round(lesson.xpReward * score);
      const date = today();
      const user = db.select().from(s.users).where(eq(s.users.id, req.userId)).get()!;
      const streak = user.lastActiveDate === date ? user.streak
        : user.lastActiveDate === yesterday() ? user.streak + 1 : 1;

      db.transaction((tx) => {
        tx.update(s.users).set({ xp: user.xp + xp, streak, lastActiveDate: date }).where(eq(s.users.id, user.id)).run();
        tx.insert(s.lessonProgress).values({ userId: user.id, lessonId: id, bestScore: score, attempts: 1, completedAt: Date.now() })
          .onConflictDoUpdate({
            target: [s.lessonProgress.userId, s.lessonProgress.lessonId],
            set: { bestScore: sql`max(${s.lessonProgress.bestScore}, ${score})`, attempts: sql`${s.lessonProgress.attempts} + 1`, completedAt: Date.now() },
          }).run();
        tx.insert(s.dailyUsage).values({ userId: user.id, date, lessonsCompleted: 1 })
          .onConflictDoUpdate({ target: [s.dailyUsage.userId, s.dailyUsage.date], set: { lessonsCompleted: sql`${s.dailyUsage.lessonsCompleted} + 1` } }).run();
      });
      return { xpEarned: xp, score, streak, me: buildMe(db, cfg, user.id) };
    });

    // Повторение слов (FSRS)
    const toCard = (c: typeof s.userCards.$inferSelect): Card => ({
      due: new Date(c.due), stability: c.stability, difficulty: c.difficulty,
      elapsed_days: c.elapsedDays, scheduled_days: c.scheduledDays, learning_steps: c.learningSteps,
      reps: c.reps, lapses: c.lapses, state: c.state as State,
      last_review: c.lastReview ? new Date(c.lastReview) : undefined,
    });

    app.get('/review/due', async (req) => {
      const uid = req.userId;
      // Новые слова превращаются в карточки лениво
      const have = db.select({ v: s.userCards.vocabId }).from(s.userCards).where(eq(s.userCards.userId, uid)).all().map((r) => r.v);
      const fresh = db.select().from(s.vocabItems)
        .where(have.length ? notInArray(s.vocabItems.id, have) : undefined).limit(NEW_PER_SESSION).all();
      for (const v of fresh) {
        const c = createEmptyCard(new Date());
        db.insert(s.userCards).values({
          userId: uid, vocabId: v.id, due: c.due.getTime(), stability: c.stability, difficulty: c.difficulty,
          elapsedDays: c.elapsed_days, scheduledDays: c.scheduled_days, learningSteps: c.learning_steps,
          reps: c.reps, lapses: c.lapses, state: c.state,
        }).run();
      }
      const rows = db.select({ card: s.userCards, vocab: s.vocabItems }).from(s.userCards)
        .innerJoin(s.vocabItems, eq(s.userCards.vocabId, s.vocabItems.id))
        .where(and(eq(s.userCards.userId, uid), lte(s.userCards.due, Date.now()))).orderBy(asc(s.userCards.due)).limit(30).all();
      return rows.map((r) => ({ cardId: r.card.id, state: r.card.state, vocab: r.vocab }));
    });

    app.post('/review/answer', async (req, reply) => {
      const { cardId, rating } = z.object({ cardId: z.number().int(), rating: z.number().int().min(1).max(4) }).parse(req.body);
      const row = db.select().from(s.userCards)
        .where(and(eq(s.userCards.id, cardId), eq(s.userCards.userId, req.userId))).get();
      if (!row) return reply.code(404).send({ error: 'not found' });
      const now = new Date();
      const { card, log } = scheduler.next(toCard(row), now, rating as Grade);
      db.transaction((tx) => {
        tx.update(s.userCards).set({
          due: card.due.getTime(), stability: card.stability, difficulty: card.difficulty,
          elapsedDays: card.elapsed_days, scheduledDays: card.scheduled_days, learningSteps: card.learning_steps,
          reps: card.reps, lapses: card.lapses, state: card.state, lastReview: now.getTime(),
        }).where(eq(s.userCards.id, cardId)).run();
        tx.insert(s.reviewLogs).values({
          userId: req.userId, cardId, rating: log.rating, state: log.state, due: log.due.getTime(),
          stability: log.stability, difficulty: log.difficulty, elapsedDays: log.elapsed_days,
          lastElapsedDays: log.last_elapsed_days, scheduledDays: log.scheduled_days,
          learningSteps: log.learning_steps, reviewedAt: now.getTime(),
        }).run();
      });
      return { cardId, due: card.due.getTime(), state: card.state, reps: card.reps, scheduledDays: card.scheduled_days };
    });

    // Монетизация
    app.post('/premium/invoice', async (req, reply) => {
      if (!cfg.botToken) return reply.code(503).send({ error: 'BOT_TOKEN не задан' });
      try {
        return { link: await createPremiumInvoice(cfg, req.userId) };
      } catch (e) {
        return reply.code(502).send({ error: String((e as Error).message) });
      }
    });

    // TODO: заглушка. Реальное подтверждение просмотра — серверный колбэк рекламной сети
    // (например, Adsgram reward URL с подписью), а не запрос от клиента.
    app.post('/ads/reward', async (req, reply) => {
      if (adsToday(db, req.userId) >= cfg.adsPerDay) return reply.code(429).send({ error: 'ads_limit' });
      const date = today();
      db.transaction((tx) => {
        tx.insert(s.adRewards).values({ userId: req.userId, kind: 'rewarded_stub' }).run();
        tx.insert(s.dailyUsage).values({ userId: req.userId, date, bonusEnergy: 1 })
          .onConflictDoUpdate({ target: [s.dailyUsage.userId, s.dailyUsage.date], set: { bonusEnergy: sql`${s.dailyUsage.bonusEnergy} + 1` } }).run();
      });
      return buildMe(db, cfg, req.userId);
    });
  };

  // API живёт под /api; без префикса маршруты нужны только тестам и локальной отладке
  app.register(routes, { prefix: '/api' });
  if (deps.legacyRoutes !== false) app.register(routes);

  app.setErrorHandler((err: any, _req, reply) => {
    if (err?.name === 'ZodError') return reply.code(400).send({ error: 'bad_request', details: err.issues });
    if (String(err?.code).startsWith('SQLITE_CONSTRAINT')) return reply.code(409).send({ error: 'conflict' });
    reply.send(err);
  });

  // Безопасные заголовки; X-Frame-Options не ставим, чтобы не мешать открытию в Telegram
  app.addHook('onSend', async (req, reply) => {
    reply.header('x-content-type-options', 'nosniff').header('referrer-policy', 'strict-origin-when-cross-origin');
    if (/^\/(api\/)?admin(\/|\?|$)/.test(req.url)) reply.header('x-robots-tag', 'noindex, nofollow');
  });

  // Собранный фронт: хэшированные ассеты кэшируются навсегда, HTML всегда перепроверяется
  const webDir = resolve(cfg.webDir);
  const indexPath = join(webDir, 'index.html');
  const adminPath = join(webDir, 'admin.html');
  if (existsSync(indexPath)) {
    app.register(fastifyStatic, {
      root: webDir,
      index: ['index.html'],
      setHeaders: (res, path) => {
        res.header('cache-control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
    // SPA: любой GET страницы (не /api и не файл) получает index.html
    app.setNotFoundHandler((req, reply) => {
      const path = req.url.split('?')[0];
      if (req.method === 'GET' && !path.startsWith('/api/') && !/\.[a-z0-9]+$/i.test(path)) {
        // админка — отдельная страница со своим бандлом, пользовательское приложение её код не грузит
        const page = /^\/admin(\/|$)/.test(path) && existsSync(adminPath) ? adminPath : indexPath;
        return reply.code(200).header('cache-control', 'no-cache').type('text/html; charset=utf-8').send(createReadStream(page));
      }
      reply.code(404).send({ error: 'not found' });
    });
  }

  return app;
}
