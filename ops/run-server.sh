#!/bin/bash
# Запуск API-сервера. Токен бота берётся из хранилища подключений и передаётся
# только в окружение процесса: ни в unit-файлы, ни в файлы проекта он не попадает.
# Несекретные настройки — в $OPS/server.env, секреты JWT и /admin_claim — в файлах $OPS/*.secret (права 600).
set -euo pipefail
OPS="${LINGOCAT_OPS:-$HOME/lingocat-ops}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONN="${CONN_BIN:-$HOME/claude-web/bin/conn}"
cd "$ROOT/server"
set -a; . "$OPS/server.env"; set +a
export JWT_SECRET="$(cat "$OPS/jwt.secret")" ADMIN_CLAIM_SECRET="$(cat "$OPS/admin_claim.secret")"
exec "$CONN" exec tg-langSchool lingo_cat -- sh -c 'BOT_TOKEN="$TOKEN" exec node dist/index.js'
