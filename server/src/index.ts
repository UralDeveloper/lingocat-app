import { config } from './config.js';
import { createDb, runMigrations } from './db/index.js';
import { seed } from './seed.js';
import { buildApp } from './app.js';
import { startPolling } from './bot.js';

const db = createDb(config.dbPath);
runMigrations(db);
seed(db);

const app = buildApp(db, config);
if (config.botToken && config.botPolling) startPolling(db, config, app.log);
if (config.devAuth) app.log.warn('DEV_AUTH включён: вход без Telegram разрешён');

app.listen({ port: config.port, host: '0.0.0.0' }).catch((e) => {
  app.log.error(e);
  process.exit(1);
});
