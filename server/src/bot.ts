import { timingSafeEqual } from 'node:crypto';
import { and, count, eq, lte, ne, or, isNull } from 'drizzle-orm';
import type { Db } from './db/index.js';
import { subscriptions, userCards, users } from './db/schema.js';
import type { Config } from './config.js';
import { getPremiumUntil } from './lib/usage.js';
import { today } from './lib/dates.js';
import { confirmLogin } from './lib/adminLogin.js';

export const api = (token: string, method: string, body: unknown) =>
  fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }).then((r) => r.json() as Promise<{ ok: boolean; result?: any; description?: string; parameters?: { retry_after?: number } }>);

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

type Call = (method: string, body: unknown) => Promise<unknown>;
const sleep = (ms: number) => new Promise((x) => setTimeout(x, ms));

// Отправка текста одному пользователю (используется рассылкой)
export const makeSender = (cfg: Config) => async (chatId: number, text: string) => {
  const r = await api(cfg.botToken, 'sendMessage', { chat_id: chatId, text, link_preview_options: { is_disabled: true } });
  return { ok: r.ok, retryAfter: r.parameters?.retry_after };
};

export function appUrl(cfg: Config, admin = false): string | null {
  if (!cfg.webappUrl) return null;
  try {
    const u = new URL(cfg.webappUrl);
    if (u.protocol !== 'https:') return null;
    if (admin) u.searchParams.set('page', 'admin');
    return u.toString();
  } catch { return null; }
}

const openButton = (cfg: Config, text: string, admin = false) => {
  const url = appUrl(cfg, admin);
  return url ? { reply_markup: { inline_keyboard: [[{ text, web_app: { url } }]] } } : {};
};

export function dueCount(db: Db, userId: number, now = Date.now()) {
  return db.select({ c: count() }).from(userCards)
    .where(and(eq(userCards.userId, userId), lte(userCards.due, now))).get()?.c ?? 0;
}

const plural = (n: number, a: string, b: string, c: string) => {
  const m = n % 100, d = n % 10;
  return m >= 11 && m <= 14 ? c : d === 1 ? a : d >= 2 && d <= 4 ? b : c;
};

function upsertUser(db: Db, from: any) {
  const fields = { username: from.username ?? null, firstName: from.first_name ?? null, languageCode: from.language_code ?? null };
  const cur = db.select().from(users).where(eq(users.tgId, from.id)).get();
  if (cur) {
    db.update(users).set(fields).where(eq(users.id, cur.id)).run();
    return { ...cur, ...fields };
  }
  return db.insert(users).values({ tgId: from.id, ...fields }).returning().get();
}

const claimFails = new Map<number, { n: number; at: number }>();

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

async function handleCommand(db: Db, cfg: Config, msg: any, call: Call) {
  const m = /^\/([a-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(msg.text.trim());
  if (!m) return;
  const cmd = m[1].toLowerCase();
  const arg = (m[2] ?? '').trim();
  const chat_id = msg.chat.id;
  const say = (text: string, extra: object = {}) => call('sendMessage', { chat_id, text, ...extra });
  const user = upsertUser(db, msg.from);
  const isAdmin = user.isAdmin || cfg.adminTelegramIds.includes(user.tgId);

  switch (cmd) {
    case 'start':
      if (arg.startsWith('login_')) {
        // вход в веб-админку: подтверждает только админ; сам код в логи и ответы не попадает
        if (!isAdmin) { await say('Эта функция только для администраторов.'); break; }
        await say(confirmLogin(db, user.id, arg.slice(6)) === 'ok'
          ? 'Вход в веб-админку подтверждён. Вернитесь на страницу входа. Если это были не вы, не открывайте чужие ссылки и сообщите разработчику.'
          : 'Код входа устарел или уже использован. Запросите новый на странице входа.');
        break;
      }
      await say(`Мяу, ${user.firstName ?? 'друг'}! Я Lingo Cat, твой проводник в английский. 🐱\n\nКороткие уроки, слова с умным повторением и награды за каждый день занятий. Жми кнопку, и начнём!`,
        openButton(cfg, 'Открыть Lingo Cat'));
      break;
    case 'review': {
      const n = dueCount(db, user.id);
      await say(n > 0
        ? `К повторению ${n} ${plural(n, 'карточка', 'карточки', 'карточек')}. Самое время освежить слова! 🐾`
        : 'Сейчас повторять нечего, но в приложении ждут новые слова. 😺', openButton(cfg, 'Повторить слова'));
      break;
    }
    case 'premium': {
      const until = getPremiumUntil(db, user.id);
      if (until) {
        await say(`Premium активен до ${new Date(until).toLocaleDateString('ru-RU')}. Уроки без лимита! 😸`);
        break;
      }
      await call('sendInvoice', {
        chat_id, title: 'Premium', description: `Безлимитные уроки на ${cfg.premiumDays} дн.`,
        payload: `premium:${user.id}`, currency: 'XTR', prices: [{ label: 'Premium', amount: cfg.premiumStars }],
      });
      break;
    }
    case 'help':
      await say('Что я умею:\n/start — открыть приложение\n/review — повторение слов\n/premium — Premium без лимита уроков\n/mute — отключить напоминания\n/unmute — включить напоминания\n/help — эта справка');
      break;
    case 'mute':
      db.update(users).set({ muted: true }).where(eq(users.id, user.id)).run();
      await say('Напоминания отключены. Вернуть: /unmute. 😿');
      break;
    case 'unmute':
      db.update(users).set({ muted: false }).where(eq(users.id, user.id)).run();
      await say('Напоминания включены, буду мяукать раз в день. 😸');
      break;
    case 'admin':
      if (isAdmin) await say('Админка', openButton(cfg, 'Открыть админку', true));
      break;
    case 'admin_claim': {
      // Одноразовая привязка: только пока нет ни админов из env, ни админов в базе
      const f = claimFails.get(user.tgId);
      if (f && f.n >= 5 && Date.now() - f.at < 3600000) return;
      const hasAdmin = cfg.adminTelegramIds.length > 0
        || (db.select({ c: count() }).from(users).where(eq(users.isAdmin, true)).get()?.c ?? 0) > 0;
      if (arg) Promise.resolve(call('deleteMessage', { chat_id, message_id: msg.message_id })).catch(() => {});
      if (hasAdmin || !cfg.adminClaimSecret || !safeEqual(arg, cfg.adminClaimSecret)) {
        claimFails.set(user.tgId, { n: (f && Date.now() - f.at < 3600000 ? f.n : 0) + 1, at: Date.now() });
        await say('Неизвестная команда. /help');
        return;
      }
      db.update(users).set({ isAdmin: true }).where(eq(users.id, user.id)).run();
      await say('Готово: вы администратор. Админка по /admin.');
      break;
    }
    default:
      await say('Не знаю такой команды. /help');
  }
}

// Обработка апдейта: команды, pre_checkout_query и successful_payment
export async function handleUpdate(
  db: Db, cfg: Config, update: any,
  call: Call = (m, b) => api(cfg.botToken, m, b),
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
    await call('sendMessage', { chat_id: update.message.chat?.id ?? update.message.from?.id, text: 'Спасибо! Premium включён. 😻' }).catch(() => {});
    return;
  }
  const msg = update.message;
  if (msg?.text?.startsWith('/') && msg.from && msg.chat?.type === 'private') await handleCommand(db, cfg, msg, call);
}

// Ежедневное напоминание: не больше одного в сутки на пользователя
export async function runReminders(db: Db, cfg: Config, call: Call, now = new Date(), delayMs = 50) {
  if (now.getUTCHours() < cfg.reminderHour) return 0;
  const date = today(now);
  const ms = now.getTime();
  const inactiveSince = today(new Date(ms - 30 * 86400000));
  const candidates = db.select().from(users)
    .where(and(eq(users.muted, false), or(isNull(users.lastReminderDate), ne(users.lastReminderDate, date)))).all();
  let sent = 0;
  for (const u of candidates) {
    const lastSeen = u.lastActiveDate ?? today(new Date(u.createdAt));
    if (lastSeen < inactiveSince) continue; // давно не заходил, не беспокоим
    const due = dueCount(db, u.id, ms);
    if (due === 0 && u.lastActiveDate === date) continue;
    // отметка до отправки: при сбое повтора в тот же день не будет
    db.update(users).set({ lastReminderDate: date }).where(eq(users.id, u.id)).run();
    const text = due > 0
      ? `Мяу! Ждут ${due} ${plural(due, 'карточка', 'карточки', 'карточек')} на повторение. Пара минут, и слова останутся в памяти. 🐾`
      : 'Мяу! Сегодня ты ещё не занимался. Один короткий урок сохранит серию. 🐱';
    try {
      const r = await call('sendMessage', { chat_id: u.tgId, text, ...openButton(cfg, 'Заниматься') }) as { ok?: boolean; error_code?: number } | undefined;
      if (r && r.ok === false && (r.error_code === 403 || r.error_code === 400)) {
        db.update(users).set({ muted: true }).where(eq(users.id, u.id)).run();
      } else sent++;
    } catch { /* сеть: пропускаем до завтра */ }
    if (delayMs) await sleep(delayMs);
  }
  return sent;
}

// Long-polling бота
export function startPolling(db: Db, cfg: Config, log: { error: (m: unknown) => void; info?: (m: unknown) => void }) {
  let offset = 0;
  let stop = false;
  const call: Call = (m, b) => api(cfg.botToken, m, b);
  (async () => {
    try {
      // активный вебхук блокирует getUpdates
      const wh = await api(cfg.botToken, 'getWebhookInfo', {});
      if (wh.result?.url) await api(cfg.botToken, 'deleteWebhook', {});
      const url = appUrl(cfg);
      if (url) await api(cfg.botToken, 'setChatMenuButton', { menu_button: { type: 'web_app', text: 'Lingo Cat', web_app: { url } } });
    } catch (e) { log.error(e); }
    while (!stop) {
      try {
        const r = await api(cfg.botToken, 'getUpdates', {
          offset, timeout: 30, allowed_updates: ['pre_checkout_query', 'message'],
        });
        for (const u of r.result ?? []) {
          offset = u.update_id + 1;
          try { await handleUpdate(db, cfg, u); } catch (e) { log.error(e); }
        }
        if (!r.ok) await sleep(5000);
      } catch (e) {
        log.error(e);
        await sleep(5000);
      }
    }
  })();
  let busy = false;
  const timer = cfg.reminders ? setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await runReminders(db, cfg, call); } catch (e) { log.error(e); } finally { busy = false; }
  }, 5 * 60000) : null;
  return () => { stop = true; if (timer) clearInterval(timer); };
}
