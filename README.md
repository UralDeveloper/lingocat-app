# tg-langSchool

Telegram Mini App для изучения английского русскоговорящими. Монорепо (npm workspaces):
`server/` — Fastify + Drizzle (SQLite через better-sqlite3), `web/` — Vite + React + TypeScript.

## Запуск
```
npm install
cp .env.example server/.env     # заполнить значения
npm run dev:server              # http://localhost:3000, миграции и seed применяются при старте
npm run dev:web                 # http://localhost:5173, /api проксируется на сервер
npm test                        # vitest (initData, FSRS, энергия, оплата)
npm run build                   # tsc + vite build
```
Вне Telegram при `DEV_AUTH=1` вход идёт под фиктивным пользователем (в production отключён).

## Переменные окружения (server/.env)
- `BOT_TOKEN` — токен бота (проверка initData, счета Stars, long-polling)
- `JWT_SECRET` — секрет подписи сессий (обязателен в production)
- `DATABASE_PATH` — файл SQLite, `DEV_AUTH`, `PORT`, `BOT_POLLING`
- `PREMIUM_STARS`, `PREMIUM_DAYS`, `FREE_LESSONS_PER_DAY`, `ADS_PER_DAY`

## Подключение бота и домена
1. В @BotFather: `/newbot`, токен — в `BOT_TOKEN`.
2. Нужен HTTPS-домен: собрать `web` (`web/dist`), раздавать через nginx/Caddy, путь `/api/` проксировать на сервер (с отрезанием префикса `/api`).
3. @BotFather: `/newapp` (или `/setmenubutton`) и указать URL домена.
4. Оплата Stars: провайдер не нужен, валюта XTR. Сервер сам принимает `pre_checkout_query` и `successful_payment` через long-polling.

## База данных
Миграции: `npm run db:generate -w server` после правки `server/src/db/schema.ts`.
Переход на Postgres: заменить `sqlite-core` на `pg-core` в схеме, драйвер на `postgres`/`pg`,
`dialect: 'postgresql'` в `drizzle.config.ts`, пересоздать миграции.

## Заглушки
- `POST /ads/reward` засчитывает награду без проверки; нужен серверный колбэк рекламной сети (Adsgram).
- Результат урока присылает клиент, ответы на сервере не перепроверяются.
- Аудио: `audio_url` пуст, фронт использует speechSynthesis (en-US).
