import { eq } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import { users } from '../db/schema.js';
import type { Config } from '../config.js';

export function isAdminUser(db: Db, cfg: Config, userId: number): boolean {
  const u = db.select().from(users).where(eq(users.id, userId)).get();
  return !!u && (u.isAdmin || cfg.adminTelegramIds.includes(u.tgId));
}
