import { and, eq, gt, sql } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import { adRewards, dailyUsage, subscriptions, users } from '../db/schema.js';
import type { Config } from '../config.js';
import { startOfDayMs, today } from './dates.js';

export function getPremiumUntil(db: Db, userId: number): number | null {
  const row = db.select({ m: sql<number | null>`max(${subscriptions.premiumUntil})` })
    .from(subscriptions).where(eq(subscriptions.userId, userId)).get();
  return row?.m && row.m > Date.now() ? row.m : null;
}

export function getUsage(db: Db, userId: number) {
  const date = today();
  return db.select().from(dailyUsage)
    .where(and(eq(dailyUsage.userId, userId), eq(dailyUsage.date, date))).get()
    ?? { lessonsCompleted: 0, bonusEnergy: 0 };
}

export function adsToday(db: Db, userId: number): number {
  const r = db.select({ c: sql<number>`count(*)` }).from(adRewards)
    .where(and(eq(adRewards.userId, userId), gt(adRewards.createdAt, startOfDayMs() - 1))).get();
  return r?.c ?? 0;
}

export function buildMe(db: Db, cfg: Config, userId: number) {
  const u = db.select().from(users).where(eq(users.id, userId)).get()!;
  const premiumUntil = getPremiumUntil(db, userId);
  const usage = getUsage(db, userId);
  const total = cfg.freeLessonsPerDay + usage.bonusEnergy;
  return {
    id: u.id, firstName: u.firstName, username: u.username,
    xp: u.xp, streak: u.streak,
    premium: { active: !!premiumUntil, until: premiumUntil },
    energy: {
      unlimited: !!premiumUntil,
      total, used: usage.lessonsCompleted,
      left: premiumUntil ? null : Math.max(0, total - usage.lessonsCompleted),
    },
    adsLeft: Math.max(0, cfg.adsPerDay - adsToday(db, userId)),
  };
}
