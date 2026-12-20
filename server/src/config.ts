import 'dotenv/config';

const env = process.env;
const int = (v: string | undefined, d: number) => (v ? Number(v) : d);

export const config = {
  port: int(env.PORT, 3000),
  host: env.HOST ?? '0.0.0.0',
  trustProxy: env.TRUST_PROXY === '1',
  webDir: env.WEB_DIR ?? '../web/dist',
  botUsername: env.BOT_USERNAME ?? 'lingocat_bot',
  production: env.NODE_ENV === 'production',
  dbPath: env.DATABASE_PATH ?? './data/app.db',
  jwtSecret: env.JWT_SECRET ?? 'dev-secret-change-me',
  botToken: env.BOT_TOKEN ?? '',
  devAuth: env.DEV_AUTH === '1' && env.NODE_ENV !== 'production',
  botPolling: env.BOT_POLLING !== '0',
  premiumStars: int(env.PREMIUM_STARS, 150),
  premiumDays: int(env.PREMIUM_DAYS, 30),
  freeLessonsPerDay: int(env.FREE_LESSONS_PER_DAY, 5),
  adsPerDay: int(env.ADS_PER_DAY, 3),
  webappUrl: env.WEBAPP_URL ?? '',
  adminTelegramIds: (env.ADMIN_TELEGRAM_IDS ?? '').split(',').map((x) => Number(x.trim())).filter((x) => Number.isInteger(x) && x > 0),
  adminClaimSecret: env.ADMIN_CLAIM_SECRET ?? '',
  corsOrigins: [...(env.CORS_ORIGINS ?? '').split(',').map((x) => x.trim()).filter(Boolean)],
  audioDir: env.AUDIO_DIR ?? './data/audio',
  reminderHour: int(env.REMINDER_HOUR, 15), // час по UTC
  reminders: env.REMINDERS !== '0',
  broadcastDelayMs: int(env.BROADCAST_DELAY_MS, 60),
};

export type Config = typeof config;

if (config.production && config.jwtSecret === 'dev-secret-change-me') {
  throw new Error('JWT_SECRET обязателен в production');
}
