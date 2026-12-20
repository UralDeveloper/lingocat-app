import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, runMigrations } from '../src/db/index.js';
import { seed } from '../src/seed.js';
import { buildApp } from '../src/app.js';
import { handleUpdate } from '../src/bot.js';
import { config, type Config } from '../src/config.js';

const cfg: Config = { ...config, devAuth: true, jwtSecret: 'test', botToken: 't:1' };
const db = createDb(':memory:');
runMigrations(db);
seed(db);
const app = buildApp(db, cfg);
let auth: Record<string, string>;

const call = async (method: 'GET' | 'POST', url: string, payload?: unknown) => {
  const r = await app.inject({ method, url, payload: payload as any, headers: auth });
  return { code: r.statusCode, body: r.json() };
};

beforeAll(async () => {
  const r = await app.inject({ method: 'POST', url: '/auth', payload: { dev: true } });
  auth = { authorization: `Bearer ${r.json().token}` };
});

describe('авторизация', () => {
  it('без токена 401, с неверным initData 401', async () => {
    expect((await app.inject({ method: 'GET', url: '/me' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/auth', payload: { initData: 'x=1' } })).statusCode).toBe(401);
  });
});

describe('FSRS', () => {
  it('due → answer переносит срок и пишет лог', async () => {
    const due = await call('GET', '/review/due');
    expect(due.body).toHaveLength(10);
    const card = due.body[0];
    const ans = await call('POST', '/review/answer', { cardId: card.cardId, rating: 3 });
    expect(ans.code).toBe(200);
    expect(ans.body.reps).toBe(1);
    expect(ans.body.due).toBeGreaterThan(Date.now());
    const again = await call('GET', '/review/due');
    expect(again.body.find((c: any) => c.cardId === card.cardId)).toBeUndefined();
    expect((await call('POST', '/review/answer', { cardId: card.cardId, rating: 9 })).code).toBe(400);
  });
});

describe('энергия и реклама', () => {
  it('лимит 5 уроков, награда за рекламу даёт +1', async () => {
    const lessons = (await call('GET', '/courses')).body[0].units[0].lessons;
    const id = lessons[0].id;
    for (let i = 0; i < 5; i++) expect((await call('POST', `/lessons/${id}/complete`, { correct: 4, total: 4 })).code).toBe(200);
    expect((await call('GET', `/lessons/${id}`)).code).toBe(402);
    const r = await call('POST', '/ads/reward');
    expect(r.body.energy.left).toBe(1);
    expect((await call('GET', `/lessons/${id}`)).code).toBe(200);
  });
});

describe('оплата Stars', () => {
  it('successful_payment выдаёт premium и идемпотентен', async () => {
    const me = (await call('GET', '/me')).body;
    const upd = { message: { successful_payment: { invoice_payload: `premium:${me.id}`, telegram_payment_charge_id: 'c1', total_amount: 150 } } };
    await handleUpdate(db, cfg, upd, async () => ({ ok: true }));
    await handleUpdate(db, cfg, upd, async () => ({ ok: true }));
    const after = (await call('GET', '/me')).body;
    expect(after.premium.active).toBe(true);
    expect(after.premium.until - Date.now()).toBeLessThan(cfg.premiumDays * 86400000 + 1000);
  });
});
