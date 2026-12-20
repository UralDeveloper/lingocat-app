#!/bin/bash
# Запуск API-сервера. Токен бота берётся из хранилища подключений и передаётся
# только в окружение процесса: ни в unit-файлы, ни в файлы проекта он не попадает.
# Несекретные настройки — в $OPS/server.env, секрет JWT — в $OPS/jwt.secret (права 600).
# Код первичной настройки админки сервер пишет в $OPS/setup_code (права 600), пока нет ни одного админа.
set -euo pipefail
OPS="${LINGOCAT_OPS:-$HOME/lingocat-ops}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONN="${CONN_BIN:-$HOME/claude-web/bin/conn}"
cd "$ROOT/server"
set -a; . "$OPS/server.env"; set +a
export JWT_SECRET="$(cat "$OPS/jwt.secret")"
export SETUP_CODE_FILE="${SETUP_CODE_FILE:-$OPS/setup_code}"
# подпуть за прокси (из WEBAPP_URL, например /tgLang): нужен для Path cookie админки
export BASE_PATH="${BASE_PATH:-$(printf %s "${WEBAPP_URL:-}" | sed -E 's#^https?://[^/]+##; s#/+$##')}"
exec "$CONN" exec tg-langSchool lingo_cat -- sh -c 'BOT_TOKEN="$TOKEN" exec node dist/index.js'
