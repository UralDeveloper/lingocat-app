import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDb, runMigrations } from '../src/db/index.js';
import { seed } from '../src/seed.js';
import { buildApp } from '../src/app.js';
import { handleUpdate, runReminders } from '../src/bot.js';
import { config, type Config } from '../src/config.js';
import { signSession } from '../src/lib/session.js';
import * as s from '../src/db/schema.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const audioDir = mkdtempSync(join(tmpdir(), 'audio-'));
const sent: [number, string][] = [];
const cfg: Config = {
  ...config, devAuth: false, jwtSecret: 'test', botToken: 't:1', adminTelegramIds: [111], audioDir,
  broadcastDelayMs: 0, webappUrl: 'https://example.github.io/app/', adminClaimSecret: 'sekret', reminderHour: 0, corsOrigins: ['https://uraldeveloper.github.io'],
};
const db = createDb(':memory:');
runMigrations(db);
seed(db);
const app = buildApp(db, cfg, { send: async (chat, text) => { sent.push([chat, text]); return { ok: chat !== 666 }; } });

async function login(tgId: number) {
  let u = db.select().from(s.users).where(eq(s.users.tgId, tgId)).get();
  if (!u) u = db.insert(s.users).values({ tgId, firstName: `u${tgId}`, username: `user${tgId}` }).returning().get();
  return { id: u.id, headers: { authorization: `Bearer ${await signSession(u.id, cfg.jwtSecret)}` } };
}
const admin = await login(111);
const plain = await login(222);
const req = (who: { headers: Record<string, string> }, method: string, url: string, payload?: unknown) =>
  app.inject({ method: method as any, url, payload: payload as any, headers: who.headers });
const j = async (r: ReturnType<typeof req>) => { const x = await r; return { code: x.statusCode, body: x.json() }; };

describe('права админа', () => {
  it('без токена 401, обычный пользователь 403 на всех /admin/*', async () => {
    expect((await app.inject({ method: 'GET', url: '/admin/stats' })).statusCode).toBe(401);
    for (const [m, u] of [['GET', '/admin/stats'], ['GET', '/admin/tree'], ['GET', '/admin/users'], ['POST', '/admin/courses'], ['POST', '/admin/broadcast'], ['POST', '/admin/audio'], ['GET', '/admin/vocab']]) {
      expect((await req(plain, m, u, m === 'POST' ? {} : undefined)).statusCode, `${m} ${u}`).toBe(403);
    }
    expect((await req(admin, 'GET', '/admin/stats')).statusCode).toBe(200);
  });
  it('/me показывает isAdmin', async () => {
    expect((await j(req(admin, 'GET', '/me'))).body.isAdmin).toBe(true);
    expect((await j(req(plain, 'GET', '/me'))).body.isAdmin).toBe(false);
  });
  it('флаг is_admin в базе даёт доступ', async () => {
    const u = await login(333);
    expect((await req(u, 'GET', '/admin/stats')).statusCode).toBe(403);
    db.update(s.users).set({ isAdmin: true }).where(eq(s.users.id, u.id)).run();
    expect((await req(u, 'GET', '/admin/stats')).statusCode).toBe(200);
  });
  it('CORS: чужой origin не получает заголовок', async () => {
    const ok = await app.inject({ method: 'OPTIONS', url: '/courses', headers: { origin: 'https://uraldeveloper.github.io', 'access-control-request-method': 'GET' } });
    expect(ok.headers['access-control-allow-origin']).toBe('https://uraldeveloper.github.io');
    const bad = await app.inject({ method: 'OPTIONS', url: '/courses', headers: { origin: 'https://evil.example', 'access-control-request-method': 'GET' } });
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('CRUD контента', () => {
  it('курс, юнит, урок, упражнения, каскадное удаление', async () => {
    const c = (await j(req(admin, 'POST', '/admin/courses', { title: 'Тест', level: 'B1' }))).body;
    const u = (await j(req(admin, 'POST', '/admin/units', { courseId: c.id, title: 'Юнит' }))).body;
    const l = (await j(req(admin, 'POST', '/admin/lessons', { unitId: u.id, title: 'Урок', theory: '# Т' }))).body;
    expect([u.order, l.order]).toEqual([1, 1]);
    const ex = await j(req(admin, 'POST', '/admin/exercises', { lessonId: l.id, type: 'choice', prompt: 'Q', payload: { options: ['a', 'b'], answer: 1 } }));
    expect(ex.code).toBe(200);
    expect((await j(req(admin, 'PATCH', `/admin/exercises/${ex.body.id}`, { prompt: 'Q2', order: 5 }))).body).toMatchObject({ prompt: 'Q2', order: 5 });
    expect((await j(req(admin, 'GET', `/admin/lessons/${l.id}`))).body.exercises).toHaveLength(1);
    expect((await j(req(admin, 'PATCH', `/admin/lessons/${l.id}`, { title: 'Новый' }))).body.title).toBe('Новый');
    // пользователь видит новый курс
    expect((await j(req(plain, 'GET', '/courses'))).body.some((x: any) => x.id === c.id)).toBe(true);
    expect((await req(admin, 'DELETE', `/admin/courses/${c.id}`)).statusCode).toBe(200);
    expect(db.select().from(s.exercises).where(eq(s.exercises.lessonId, l.id)).all()).toHaveLength(0);
    expect((await req(admin, 'GET', `/admin/lessons/${l.id}`)).statusCode).toBe(404);
  });

  it('payload валидируется по типу', async () => {
    const lessonId = db.select().from(s.lessons).get()!.id;
    const bad = (type: string, payload: unknown) => j(req(admin, 'POST', '/admin/exercises', { lessonId, type, prompt: 'p', payload }));
    expect((await bad('choice', { options: ['a', 'b'], answer: 5 })).code).toBe(400);
    expect((await bad('choice', { options: ['a'], answer: 0 })).code).toBe(400);
    expect((await bad('fill_blank', { sentence: 'нет пропуска', options: ['a', 'b'], answer: 'a' })).code).toBe(400);
    expect((await bad('fill_blank', { sentence: 'I ___ ok', options: ['am', 'is'], answer: 'are' })).code).toBe(400);
    expect((await bad('match_pairs', { pairs: [['a', 'б']] })).code).toBe(400);
    expect((await bad('sentence_builder', { words: ['a', 'b'], answer: ['a', 'z'] })).code).toBe(400);
    expect((await bad('unknown', {})).code).toBe(400);
    expect((await bad('type_word', { answer: 'cat', accept: ['kitty'] })).code).toBe(200);
    expect((await bad('match_pairs', { pairs: [['a', 'б'], ['c', 'д']] })).code).toBe(200);
    expect((await bad('sentence_builder', { words: ['a', 'b', 'x'], answer: ['b', 'a'] })).code).toBe(200);
    expect((await bad('listening', { text: 'Hi', options: ['Hi', 'Yo'], answer: 0 })).code).toBe(200);
  });

  it('audioUrl принимает только путь /audio/<хеш>', async () => {
    const lessonId = db.select().from(s.lessons).get()!.id;
    const mk = (audioUrl: string) => req(admin, 'POST', '/admin/exercises', { lessonId, type: 'type_word', prompt: 'p', payload: { answer: 'x' }, audioUrl });
    expect((await mk('http://evil/x.mp3')).statusCode).toBe(400);
    expect((await mk('/audio/../../etc/passwd')).statusCode).toBe(400);
    expect((await mk('/audio/' + 'a'.repeat(32) + '.mp3')).statusCode).toBe(200);
  });

  it('слова: CRUD, поиск, уникальность, удаление с карточками', async () => {
    const w = (await j(req(admin, 'POST', '/admin/vocab', { word: 'cat', translation: 'кошка' }))).body;
    expect((await req(admin, 'POST', '/admin/vocab', { word: 'cat', translation: 'кот' })).statusCode).toBe(409);
    expect((await j(req(admin, 'GET', '/admin/vocab?q=кош'))).body.items.map((x: any) => x.word)).toEqual(['cat']);
    expect((await j(req(admin, 'PATCH', `/admin/vocab/${w.id}`, { translation: 'кот' }))).body.translation).toBe('кот');
    await req(plain, 'GET', '/review/due');
    expect((await req(admin, 'DELETE', `/admin/vocab/${w.id}`)).statusCode).toBe(200);
    expect(db.select().from(s.userCards).where(eq(s.userCards.vocabId, w.id)).all()).toHaveLength(0);
  });
});

describe('аудио', () => {
  const upload = (who: { headers: Record<string, string> }, name: string, data: Buffer) => {
    const b = '----x';
    const body = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: audio/mpeg\r\n\r\n`), data, Buffer.from(`\r\n--${b}--\r\n`)]);
    return app.inject({ method: 'POST', url: '/admin/audio', payload: body, headers: { ...who.headers, 'content-type': `multipart/form-data; boundary=${b}` } });
  };
  it('загрузка mp3, имя из хеша, раздача по /audio', async () => {
    const data = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(100, 1)]);
    const r = await upload(admin, '../../evil.sh', data);
    expect(r.statusCode).toBe(200);
    const { url } = r.json();
    expect(url).toMatch(/^\/audio\/[a-f0-9]{32}\.mp3$/);
    const got = await app.inject({ method: 'GET', url });
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('audio/mpeg');
    expect(got.rawPayload.equals(data)).toBe(true);
  });
  it('ogg по сигнатуре; чужой формат, большой файл и обычный пользователь отклоняются', async () => {
    expect((await upload(admin, 'a.mp3', Buffer.concat([Buffer.from('OggS'), Buffer.alloc(50)]))).json().url).toMatch(/\.ogg$/);
    expect((await upload(admin, 'a.mp3', Buffer.from('<?php echo 1; ?>'))).statusCode).toBe(415);
    expect((await upload(admin, 'a.mp3', Buffer.concat([Buffer.from('ID3'), Buffer.alloc(2 * 1024 * 1024)]))).statusCode).toBe(413);
    expect((await upload(plain, 'a.mp3', Buffer.from('ID3....'))).statusCode).toBe(403);
  });
  it('/audio не отдаёт произвольные имена', async () => {
    expect((await app.inject({ method: 'GET', url: '/audio/..%2Fapp.db' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/audio/' + 'b'.repeat(32) + '.mp3' })).statusCode).toBe(404);
  });
});

describe('пользователи, premium, статистика', () => {
  it('поиск, выдача и снятие premium', async () => {
    const list = (await j(req(admin, 'GET', '/admin/users?q=user222'))).body;
    expect(list.items).toHaveLength(1);
    const uid = list.items[0].id;
    const g = await j(req(admin, 'POST', `/admin/users/${uid}/premium`, { days: 10 }));
    expect(g.body.premiumUntil).toBeGreaterThan(Date.now() + 9 * 86400000);
    expect((await j(req(plain, 'GET', '/me'))).body.premium.active).toBe(true);
    expect((await j(req(admin, 'GET', '/admin/stats'))).body.premium).toBe(1);
    expect((await j(req(admin, 'DELETE', `/admin/users/${uid}/premium`))).body.premiumUntil).toBeNull();
    expect((await j(req(plain, 'GET', '/me'))).body.premium.active).toBe(false);
    expect((await req(admin, 'POST', `/admin/users/${uid}/premium`, { days: 0 })).statusCode).toBe(400);
  });
  it('статистика считает пользователей и активных', async () => {
    const st = (await j(req(admin, 'GET', '/admin/stats'))).body;
    expect(st.users).toBeGreaterThanOrEqual(3);
    expect(st).toHaveProperty('active7d');
    expect(st).toHaveProperty('adRewards');
  });
});

describe('рассылка', () => {
  it('выбранным и всем, с учётом ошибок доставки', async () => {
    sent.length = 0;
    const r = await j(req(admin, 'POST', '/admin/broadcast', { text: 'Привет', userIds: [plain.id] }));
    expect(r.body.total).toBe(1);
    await new Promise((x) => setTimeout(x, 30));
    expect(sent).toEqual([[222, 'Привет']]);
    db.insert(s.users).values({ tgId: 666 }).run();
    sent.length = 0;
    await req(admin, 'POST', '/admin/broadcast', { text: 'Всем' });
    await new Promise((x) => setTimeout(x, 50));
    const st = (await j(req(admin, 'GET', '/admin/broadcast'))).body;
    expect(st).toMatchObject({ done: true, failed: 1 });
    expect(st.sent + st.failed).toBe(st.total);
  });
});

describe('бот', () => {
  const calls: any[] = [];
  const call = async (method: string, body: any) => { calls.push({ method, ...body }); return { ok: true }; };
  const msg = (id: number, text: string) => ({ update_id: 1, message: { message_id: 5, text, from: { id, first_name: 'Аня' }, chat: { id, type: 'private' } } });
  const last = () => calls[calls.length - 1];

  it('/start даёт web_app кнопку, /help и /review отвечают', async () => {
    await handleUpdate(db, cfg, msg(444, '/start'), call);
    expect(last().text).toContain('Lingo Cat');
    expect(last().reply_markup.inline_keyboard[0][0].web_app.url).toBe('https://example.github.io/app/');
    await handleUpdate(db, cfg, msg(444, '/help@lingocat_bot'), call);
    expect(last().text).toContain('/premium');
    await handleUpdate(db, cfg, msg(444, '/review'), call);
    expect(last().text).toContain('повторять нечего');
  });
  it('/premium шлёт инвойс в Stars, а у premium-пользователя сообщает срок', async () => {
    await handleUpdate(db, cfg, msg(444, '/premium'), call);
    expect(last()).toMatchObject({ method: 'sendInvoice', currency: 'XTR' });
    expect(last().prices[0].amount).toBe(cfg.premiumStars);
    const uid = db.select().from(s.users).where(eq(s.users.tgId, 444)).get()!.id;
    await handleUpdate(db, cfg, { message: { chat: { id: 444 }, successful_payment: { invoice_payload: `premium:${uid}`, telegram_payment_charge_id: 'zz', total_amount: 150 } } }, call);
    await handleUpdate(db, cfg, msg(444, '/premium'), call);
    expect(last().text).toContain('Premium активен');
  });
  it('/admin_claim работает один раз и только при пустом ADMIN_TELEGRAM_IDS', async () => {
    db.update(s.users).set({ isAdmin: false }).run(); // сбрасываем админов из прошлых тестов
    const open: Config = { ...cfg, adminTelegramIds: [] };
    await handleUpdate(db, open, msg(555, '/admin_claim wrong'), call);
    expect(db.select().from(s.users).where(eq(s.users.tgId, 555)).get()!.isAdmin).toBe(false);
    await handleUpdate(db, cfg, msg(555, '/admin_claim sekret'), call); // в env уже есть админ
    expect(db.select().from(s.users).where(eq(s.users.tgId, 555)).get()!.isAdmin).toBe(false);
    await handleUpdate(db, open, msg(555, '/admin_claim sekret'), call);
    expect(db.select().from(s.users).where(eq(s.users.tgId, 555)).get()!.isAdmin).toBe(true);
    expect(calls.some((c) => c.method === 'deleteMessage')).toBe(true);
    await handleUpdate(db, open, msg(556, '/admin_claim sekret'), call); // второй уже нельзя
    expect(db.select().from(s.users).where(eq(s.users.tgId, 556)).get()!.isAdmin).toBe(false);
  });
  it('/admin только админу, чужие чаты и не-private игнорируются', async () => {
    const n = calls.length;
    await handleUpdate(db, cfg, msg(444, '/admin'), call);
    expect(last().text).not.toBe('Админка');
    await handleUpdate(db, cfg, msg(111, '/admin'), call);
    expect(last().reply_markup.inline_keyboard[0][0].web_app.url).toContain('page=admin');
    const m = msg(111, '/start'); m.message.chat.type = 'group';
    const before = calls.length;
    await handleUpdate(db, cfg, m, call);
    expect(calls.length).toBe(before);
    expect(calls.length).toBeGreaterThan(n);
  });
});

describe('напоминания', () => {
  const calls: any[] = [];
  const call = async (method: string, body: any) => { calls.push({ method, ...body }); return { ok: true }; };
  const now = new Date();
  const mk = (tgId: number, extra: Partial<typeof s.users.$inferInsert> = {}) =>
    db.insert(s.users).values({ tgId, lastActiveDate: now.toISOString().slice(0, 10), ...extra }).returning().get();

  it('раз в сутки, не трогает muted, занимавшихся без карточек и давно ушедших', async () => {
    const todayStr = now.toISOString().slice(0, 10);
    const idle = mk(7001, { lastActiveDate: new Date(now.getTime() - 86400000).toISOString().slice(0, 10) });
    mk(7002, { muted: true, lastActiveDate: null });
    mk(7003); // занимался сегодня, карточек нет
    mk(7004, { lastActiveDate: '2020-01-01' });
    const withDue = mk(7005);
    db.insert(s.userCards).values({ userId: withDue.id, vocabId: 1, due: now.getTime() - 1000 }).run();
    await runReminders(db, { ...cfg, reminderHour: 0 }, call, now, 0);
    const targets = calls.filter((c) => c.method === 'sendMessage').map((c) => c.chat_id);
    expect(targets).toContain(7001);
    expect(targets).toContain(7005);
    for (const t of [7002, 7003, 7004]) expect(targets).not.toContain(t);
    expect(db.select().from(s.users).where(eq(s.users.id, idle.id)).get()!.lastReminderDate).toBe(todayStr);
    const n = calls.length;
    await runReminders(db, { ...cfg, reminderHour: 0 }, call, now, 0);
    expect(calls.length).toBe(n);
  });
  it('до заданного часа не отправляет', async () => {
    mk(7010, { lastActiveDate: '2000-01-01' });
    const early = new Date('2026-06-01T05:00:00Z');
    expect(await runReminders(db, { ...cfg, reminderHour: 15 }, call, early, 0)).toBe(0);
  });
});
