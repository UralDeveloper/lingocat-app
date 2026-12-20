# tg-langSchool

Telegram Mini App для изучения английского русскоговорящими. Монорепо (npm workspaces):
`server/` — Fastify + Drizzle (SQLite через better-sqlite3), `web/` — Vite + React + TypeScript.

## Запуск
```
npm install
cp .env.example server/.env     # заполнить значения
npm run dev:server              # http://localhost:3000, миграции и seed применяются при старте
npm run dev:web                 # http://localhost:5173, /api проксируется на сервер (порт 3000)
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
- `CORS_ORIGINS` — дополнительные origin (фронт отдаётся с того же origin, обычно не нужен); localhost разрешён всегда
- `HOST` (по умолчанию 0.0.0.0), `TRUST_PROXY=1` (брать IP клиента из X-Forwarded-For, нужно за туннелем для лимитов), `WEB_DIR` (собранный фронт, по умолчанию `../web/dist`), `BOT_USERNAME` (для ссылки входа в веб-админку, по умолчанию `lingocat_bot`)
- `AUDIO_DIR` (по умолчанию `./data/audio`), `REMINDER_HOUR` (час UTC, по умолчанию 15), `REMINDERS=0` отключает напоминания, `BROADCAST_DELAY_MS`

## Бот
Long-polling, вебхук не нужен (при старте активный вебхук снимается, кнопка меню ставится на `WEBAPP_URL`).
- `/start` — приветствие Lingo Cat и кнопка открытия Mini App; `/review` — сколько карточек ждут повторения;
  `/premium` — счёт в Stars (или срок действующего premium); `/help`; `/mute` и `/unmute` — напоминания.
- Напоминание: раз в сутки после `REMINDER_HOUR` (UTC) тем, у кого есть карточки к повторению или кто не занимался сегодня.
  Не больше одного сообщения в сутки, `/mute` отключает; не заходившим больше 30 дней и заблокировавшим бота не пишем.
- `/admin` — кнопка админки (только админам), `/admin_claim <секрет>` — см. ниже.

## Админка
Адрес: `/admin` на том же сервере (адаптивная, для ПК и телефона). В Mini App открывается кнопкой из профиля или командой `/admin` (там вход по initData, как раньше).
Вкладки: статистика, контент (курс → юнит → урок → упражнения, формы под каждый тип, загрузка аудио), слова, пользователи (поиск, выдача и снятие premium), рассылка (всем или выбранным, пауза между отправками).
- Права проверяются на сервере для всех `/api/admin/*`: админ — `telegram_id` из `ADMIN_TELEGRAM_IDS` или `users.is_admin`.
- Вход вне Telegram без пароля, через бота: страница запрашивает `POST /api/admin/login/start` (одноразовый код, 128 бит, действует 5 минут, в базе только хэш) и показывает ссылку `https://t.me/<бот>?start=login_<код>` с QR-кодом. Бот при `/start login_<код>` проверяет, что отправитель админ, и подтверждает код (не админу отказ). Страница опрашивает `POST /api/admin/login/poll` и по подтверждению получает токен сессии на 12 часов (один раз; код одноразовый). Кнопка «Выйти» отзывает сессию на сервере (`POST /api/admin/logout`). Лимиты по IP: 10 запросов кода и 60 опросов в минуту; коды в логи не пишутся.
- Первый админ без правки env: пока `ADMIN_TELEGRAM_IDS` пуст и в базе нет админов, `/admin_claim <ADMIN_CLAIM_SECRET>` в личке с ботом делает отправителя админом (один раз; сообщение с секретом бот удаляет).
- Аудио: mp3/ogg до 2 МБ, тип определяется по содержимому, имя файла — хеш, хранение в `server/data/audio`, раздача `/api/audio/<файл>`.

## Запуск на сервере и туннель (ops/)
Всё работает на одном сервере: Fastify отдаёт и API (`/api/*`), и собранный фронт (`web/dist`, SPA-фолбэк на `index.html`). Хэшированные ассеты кэшируются как immutable, `index.html` — `no-cache`; ставятся `X-Content-Type-Options: nosniff` и `Referrer-Policy`, `X-Frame-Options` не ставится, чтобы не мешать Telegram. GitHub используется только как хранилище кода (Pages отключены).
- `ops/run-server.sh` запускает сервер через `conn exec tg-langSchool lingo_cat`: токен бота передаётся только в окружение процесса. Несекретные настройки — `~/lingocat-ops/server.env` (PORT, HOST=127.0.0.1, TRUST_PROXY=1, WEBAPP_URL…), секреты `jwt.secret` и `admin_claim.secret` рядом (права 600).
- `ops/systemd/*.service` копируются в `~/.config/systemd/user/`; `systemctl --user enable --now lingocat-server lingocat-tunnel` (нужен `loginctl enable-linger`).
- Обновление: `ops/deploy.sh` (npm ci, сборка сервера и фронта, перезапуск `lingocat-server`, проверка `/api/health`).
- Quick-туннель Cloudflare (`cloudflared` в `~/bin`) даёт временный адрес `https://….trycloudflare.com`, он меняется при каждом перезапуске туннеля. `WEBAPP_URL` равен этому адресу. После старта туннеля `ops/update-webapp-url.sh` берёт адрес из `~/lingocat-ops/tunnel.log`, ждёт ответа `/api/health`, записывает `WEBAPP_URL` в `server.env` и перезапускает сервер; при старте бот сам ставит кнопку меню на новый адрес и снимает вебхук. Вручную: `ops/update-webapp-url.sh [--force]`. Текущий адрес: `grep WEBAPP_URL ~/lingocat-ops/server.env`.
- При смене адреса кнопка меню и кнопки в сообщениях бота обновляются сами. Если в BotFather настроено Main App (`/newapp`), его адрес нужно один раз пересохранить вручную на новый; кнопка меню этого не требует.
- Переход на постоянный домен: создать именованный туннель Cloudflare (`cloudflared tunnel login`, `tunnel create`, DNS-запись на свой домен), запускать его вместо quick-туннеля в `run-tunnel.sh`, прописать `WEBAPP_URL=https://домен/` в `server.env` и убрать `ExecStartPost` из `lingocat-tunnel.service`. Адрес перестанет меняться, `/newapp` пересохраняется один раз. Вариант без Cloudflare: VPS или nginx/Caddy с HTTPS перед портом сервера.

## База данных
Миграции: `npm run db:generate -w server` после правки `server/src/db/schema.ts`.
Переход на Postgres: заменить `sqlite-core` на `pg-core` в схеме, драйвер на `postgres`/`pg`,
`dialect: 'postgresql'` в `drizzle.config.ts`, пересоздать миграции.

## Заглушки
- `POST /ads/reward` засчитывает награду без проверки; нужен серверный колбэк рекламной сети (Adsgram).
- Результат урока присылает клиент, ответы на сервере не перепроверяются.
- Аудио: если файл не загружен через админку, фронт использует speechSynthesis (en-US).
- Хранилище: SQLite и локальные файлы аудио, масштабирование на несколько инстансов не рассчитано.
