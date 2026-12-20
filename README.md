# tg-langSchool

Telegram Mini App для изучения английского русскоговорящими. Монорепо (npm workspaces):
`server/` — Fastify + Drizzle (SQLite через better-sqlite3), `web/` — Vite + React + TypeScript.

## Запуск
```
npm install
cp .env.example server/.env     # заполнить значения
npm run dev:server              # http://localhost:3000, миграции и seed применяются при старте
npm run dev:web                 # http://localhost:5173, /api проксируется на сервер
npm test                        # vitest (initData, FSRS, энергия, оплата, админка, бот, напоминания)
npm run build                   # tsc + vite build
```
Вне Telegram при `DEV_AUTH=1` вход идёт под фиктивным пользователем (в production отключён).

## Переменные окружения (server/.env)
- `BOT_TOKEN` — токен бота (проверка initData, счета Stars, long-polling)
- `JWT_SECRET` — секрет подписи сессий (обязателен в production)
- `DATABASE_PATH` — файл SQLite, `DEV_AUTH`, `PORT`, `BOT_POLLING`
- `PREMIUM_STARS`, `PREMIUM_DAYS`, `FREE_LESSONS_PER_DAY`, `ADS_PER_DAY`
- `WEBAPP_URL` — https-адрес Mini App (кнопки бота и кнопка меню)
- `ADMIN_TELEGRAM_IDS` — Telegram id админов через запятую; `ADMIN_CLAIM_SECRET` — секрет для `/admin_claim`
- `CORS_ORIGINS` — дополнительные origin; `https://uraldeveloper.github.io` и localhost разрешены всегда
- `AUDIO_DIR` (по умолчанию `./data/audio`), `REMINDER_HOUR` (час UTC, по умолчанию 15), `REMINDERS=0` отключает напоминания, `BROADCAST_DELAY_MS`

## Бот
Long-polling, вебхук не нужен (при старте активный вебхук снимается, кнопка меню ставится на `WEBAPP_URL`).
- `/start` — приветствие Lingo Cat и кнопка открытия Mini App; `/review` — сколько карточек ждут повторения;
  `/premium` — счёт в Stars (или срок действующего premium); `/help`; `/mute` и `/unmute` — напоминания.
- Напоминание: раз в сутки после `REMINDER_HOUR` (UTC) тем, у кого есть карточки к повторению или кто не занимался сегодня.
  Не больше одного сообщения в сутки, `/mute` отключает; не заходившим больше 30 дней и заблокировавшим бота не пишем.
- `/admin` — кнопка админки (только админам), `/admin_claim <секрет>` — см. ниже.

## Админка
Открывается как `?page=admin` (или `#/admin`, или `start_param=admin`) на адресе Mini App; админам показана кнопка в профиле и команда `/admin`.
Вкладки: статистика, контент (курс → юнит → урок → упражнения, формы под каждый тип, загрузка аудио), слова, пользователи (поиск, выдача и снятие premium), рассылка (всем или выбранным, пауза между отправками).
- Права проверяются на сервере для всех `/admin/*`: админ — `telegram_id` из `ADMIN_TELEGRAM_IDS` или `users.is_admin`.
- Первый админ без правки env: пока `ADMIN_TELEGRAM_IDS` пуст и в базе нет админов, `/admin_claim <ADMIN_CLAIM_SECRET>` в личке с ботом делает отправителя админом (один раз; сообщение с секретом бот удаляет).
- Аудио: mp3/ogg до 2 МБ, тип определяется по содержимому, имя файла — хеш, хранение в `server/data/audio`, раздача `/audio/<файл>`.

## Запуск на сервере и туннель (ops/)
- `ops/run-server.sh` запускает API через `conn exec tg-langSchool lingo_cat`: токен бота передаётся только в окружение процесса. Несекретные настройки — `~/lingocat-ops/server.env`, секреты `jwt.secret` и `admin_claim.secret` рядом (права 600).
- `ops/systemd/*.service` копируются в `~/.config/systemd/user/`; `systemctl --user enable --now lingocat-server lingocat-tunnel` (нужен `loginctl enable-linger`).
- Сборка перед запуском: `npm run build -w server`.
- Quick-туннель Cloudflare (`cloudflared` в `~/bin`) даёт временный адрес `https://….trycloudflare.com`, который меняется при каждом перезапуске туннеля.
  После старта туннеля `ops/update-api-url.sh` сам берёт адрес из `~/lingocat-ops/tunnel.log`, проверяет `/health`, записывает его в переменную репозитория `API_URL` и запускает публикацию Pages. Вручную: `ops/update-api-url.sh [--force] [--no-watch]`.
- Постоянное решение: именованный туннель Cloudflare со своим доменом или VPS с HTTPS.

## База данных
Миграции: `npm run db:generate -w server` после правки `server/src/db/schema.ts`.
Переход на Postgres: заменить `sqlite-core` на `pg-core` в схеме, драйвер на `postgres`/`pg`,
`dialect: 'postgresql'` в `drizzle.config.ts`, пересоздать миграции.

## Заглушки
- `POST /ads/reward` засчитывает награду без проверки; нужен серверный колбэк рекламной сети (Adsgram).
- Результат урока присылает клиент, ответы на сервере не перепроверяются.
- Аудио: если файл не загружен через админку, фронт использует speechSynthesis (en-US).
- Хранилище: SQLite и локальные файлы аудио, масштабирование на несколько инстансов не рассчитано.
