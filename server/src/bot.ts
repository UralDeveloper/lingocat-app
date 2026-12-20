import { eq } from 'drizzle-orm';
import type { Db } from './db/index.js';
import { subscriptions, users } from './db/schema.js';
import type { Config } from './config.js';
import { getPremiumUntil } from './lib/usage.js';

const api = (token: string, method: string, body: unknown) =>
  fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }).then((r) => r.json() as Promise<{ ok: boolean; result?: any; description?: string }>);

// Ссылка на оплату Premium в Stars (валюта XTR, provider_token пустой)
export async function createPremiumInvoice(cfg: Config, userId: number) {
  const res = await api(cfg.botToken, 'createInvoiceLink', {
    title: 'Premium',
    description: `Безлимитные уроки на ${cfg.premiumDays} дн.`,
    payload: `premium:${userId}`,
    currency: 'XTR',
    prices: [{ label: 'Premium', amount: cfg.premiumStars }],
  });
  if (!res.ok) throw new Error(res.description ?? 'createInvoiceLink failed');
  return res.result as string;
}

// Обработка апдейта: pre_checkout_query и successful_payment
export async function handleUpdate(
  db: Db, cfg: Config, update: any,
  call: (method: string, body: unknown) => Promise<unknown> = (m, b) => api(cfg.botToken, m, b),
) {
  const pcq = update.pre_checkout_query;
  if (pcq) {
    const uid = Number(String(pcq.invoice_payload ?? '').split(':')[1]);
    const exists = uid && db.select().from(users).where(eq(users.id, uid)).get();
    await call('answerPreCheckoutQuery', exists
      ? { pre_checkout_query_id: pcq.id, ok: true }
      : { pre_checkout_query_id: pcq.id, ok: false, error_message: 'Пользователь не найден' });
    return;
  }
  const pay = update.message?.successful_payment;
  if (pay) {
    const [kind, uidStr] = String(pay.invoice_payload).split(':');
    const userId = Number(uidStr);
    if (kind !== 'premium' || !userId) return;
    const dup = db.select().from(subscriptions)
      .where(eq(subscriptions.chargeId, pay.telegram_payment_charge_id)).get();
    if (dup) return;
    const base = Math.max(Date.now(), getPremiumUntil(db, userId) ?? 0);
    db.insert(subscriptions).values({
      userId, source: 'stars', chargeId: pay.telegram_payment_charge_id,
      amount: pay.total_amount, premiumUntil: base + cfg.premiumDays * 86400000,
    }).run();
  }
}

// Long-polling бота
export function startPolling(db: Db, cfg: Config, log: { error: (m: unknown) => void }) {
  let offset = 0;
  let stop = false;
  (async () => {
    while (!stop) {
      try {
        const r = await api(cfg.botToken, 'getUpdates', {
          offset, timeout: 30, allowed_updates: ['pre_checkout_query', 'message'],
        });
        for (const u of r.result ?? []) {
          offset = u.update_id + 1;
          await handleUpdate(db, cfg, u);
        }
        if (!r.ok) await new Promise((x) => setTimeout(x, 5000));
      } catch (e) {
        log.error(e);
        await new Promise((x) => setTimeout(x, 5000));
      }
    }
  })();
  return () => { stop = true; };
}
