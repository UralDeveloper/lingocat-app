import 'dotenv/config';

const env = process.env;
const int = (v: string | undefined, d: number) => (v ? Number(v) : d);

export const config = {
  port: int(env.PORT, 3000),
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
};

export type Config = typeof config;

if (config.production && config.jwtSecret === 'dev-secret-change-me') {
  throw new Error('JWT_SECRET обязателен в production');
}
