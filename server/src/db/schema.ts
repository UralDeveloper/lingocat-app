import { sqliteTable, integer, text, real, unique } from 'drizzle-orm/sqlite-core';

// Для перехода на Postgres: заменить sqlite-core на pg-core (serial/timestamp/jsonb),
// остальная логика запросов остаётся прежней.
const id = () => integer('id').primaryKey({ autoIncrement: true });
const now = () => integer('created_at').notNull().$defaultFn(() => Date.now());

export const users = sqliteTable('users', {
  id: id(),
  tgId: integer('tg_id').notNull().unique(),
  username: text('username'),
  firstName: text('first_name'),
  languageCode: text('language_code'),
  xp: integer('xp').notNull().default(0),
  streak: integer('streak').notNull().default(0),
  lastActiveDate: text('last_active_date'), // YYYY-MM-DD
  isAdmin: integer('is_admin', { mode: 'boolean' }).notNull().default(false),
  muted: integer('muted', { mode: 'boolean' }).notNull().default(false), // напоминания отключены
  lastReminderDate: text('last_reminder_date'), // YYYY-MM-DD
  createdAt: now(),
});

export const courses = sqliteTable('courses', {
  id: id(),
  title: text('title').notNull(),
  level: text('level').notNull(),
  description: text('description'),
});

export const units = sqliteTable('units', {
  id: id(),
  courseId: integer('course_id').notNull().references(() => courses.id),
  title: text('title').notNull(),
  order: integer('order').notNull(),
});

export const lessons = sqliteTable('lessons', {
  id: id(),
  unitId: integer('unit_id').notNull().references(() => units.id),
  title: text('title').notNull(),
  theory: text('theory'), // markdown
  xpReward: integer('xp_reward').notNull().default(20),
  order: integer('order').notNull(),
});

export const exercises = sqliteTable('exercises', {
  id: id(),
  lessonId: integer('lesson_id').notNull().references(() => lessons.id),
  type: text('type', {
    enum: ['choice', 'listening', 'fill_blank', 'match_pairs', 'sentence_builder', 'type_word'],
  }).notNull(),
  prompt: text('prompt').notNull(),
  payload: text('payload', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  audioUrl: text('audio_url'),
  order: integer('order').notNull(),
});

export const lessonProgress = sqliteTable('lesson_progress', {
  id: id(),
  userId: integer('user_id').notNull().references(() => users.id),
  lessonId: integer('lesson_id').notNull().references(() => lessons.id),
  bestScore: real('best_score').notNull().default(0),
  attempts: integer('attempts').notNull().default(0),
  completedAt: integer('completed_at'),
}, (t) => [unique().on(t.userId, t.lessonId)]);

export const vocabItems = sqliteTable('vocab_items', {
  id: id(),
  word: text('word').notNull().unique(),
  translation: text('translation').notNull(),
  transcription: text('transcription'),
  example: text('example'),
  audioUrl: text('audio_url'),
});

// Поля карточки FSRS (ts-fsrs 5.x Card)
export const userCards = sqliteTable('user_cards', {
  id: id(),
  userId: integer('user_id').notNull().references(() => users.id),
  vocabId: integer('vocab_id').notNull().references(() => vocabItems.id),
  due: integer('due').notNull(),
  stability: real('stability').notNull().default(0),
  difficulty: real('difficulty').notNull().default(0),
  elapsedDays: integer('elapsed_days').notNull().default(0),
  scheduledDays: integer('scheduled_days').notNull().default(0),
  learningSteps: integer('learning_steps').notNull().default(0),
  reps: integer('reps').notNull().default(0),
  lapses: integer('lapses').notNull().default(0),
  state: integer('state').notNull().default(0),
  lastReview: integer('last_review'),
}, (t) => [unique().on(t.userId, t.vocabId)]);

export const reviewLogs = sqliteTable('review_logs', {
  id: id(),
  userId: integer('user_id').notNull().references(() => users.id),
  cardId: integer('card_id').notNull().references(() => userCards.id),
  rating: integer('rating').notNull(),
  state: integer('state').notNull(),
  due: integer('due').notNull(),
  stability: real('stability').notNull(),
  difficulty: real('difficulty').notNull(),
  elapsedDays: integer('elapsed_days').notNull(),
  lastElapsedDays: integer('last_elapsed_days').notNull(),
  scheduledDays: integer('scheduled_days').notNull(),
  learningSteps: integer('learning_steps').notNull(),
  reviewedAt: integer('reviewed_at').notNull(),
});

export const subscriptions = sqliteTable('subscriptions', {
  id: id(),
  userId: integer('user_id').notNull().references(() => users.id),
  premiumUntil: integer('premium_until').notNull(),
  source: text('source', { enum: ['stars', 'admin'] }).notNull().default('stars'),
  chargeId: text('charge_id').unique(), // telegram_payment_charge_id, защита от повторов
  amount: integer('amount'),
  createdAt: now(),
});

export const adRewards = sqliteTable('ad_rewards', {
  id: id(),
  userId: integer('user_id').notNull().references(() => users.id),
  kind: text('kind').notNull(),
  createdAt: now(),
});

export const dailyUsage = sqliteTable('daily_usage', {
  id: id(),
  userId: integer('user_id').notNull().references(() => users.id),
  date: text('date').notNull(), // YYYY-MM-DD
  lessonsCompleted: integer('lessons_completed').notNull().default(0),
  bonusEnergy: integer('bonus_energy').notNull().default(0),
}, (t) => [unique().on(t.userId, t.date)]);

// Аккаунты веб-админки (вход по логину и паролю, не связан с Telegram)
export const adminAccounts = sqliteTable('admin_accounts', {
  id: id(),
  login: text('login').notNull().unique(),
  passwordHash: text('password_hash').notNull(), // scrypt$N$r$p$соль$хэш
  createdAt: now(),
  lastLoginAt: integer('last_login_at'),
});

// Сессии веб-админки: в cookie случайный токен, в базе только его sha256
export const adminSessions = sqliteTable('admin_sessions', {
  id: id(),
  tokenHash: text('token_hash').notNull().unique(),
  accountId: integer('account_id').notNull().references(() => adminAccounts.id),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
  revokedAt: integer('revoked_at'),
  ip: text('ip'),
  userAgent: text('user_agent'),
});
