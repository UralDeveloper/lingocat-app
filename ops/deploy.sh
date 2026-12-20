#!/bin/bash
# Сборка сервера и фронта на месте и перезапуск службы. Запускать из любой папки.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
OPS="${LINGOCAT_OPS:-$HOME/lingocat-ops}"
PORT_API="$(grep -E '^PORT=' "$OPS/server.env" 2>/dev/null | tail -n1 | cut -d= -f2 || true)"
cd "$ROOT"
npm ci
npm run build -w server
npm run build -w web
systemctl --user restart lingocat-server
# сервер стартует несколько секунд (токен берётся из хранилища подключений)
for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null "http://127.0.0.1:${PORT_API:-3055}/api/health" 2>/dev/null; then
    echo "lingocat-server: $(systemctl --user is-active lingocat-server), /api/health 200"; exit 0
  fi
  sleep 1
done
echo "сервер не ответил на /api/health" >&2; exit 1
