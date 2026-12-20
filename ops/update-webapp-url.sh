#!/bin/bash
# Берёт текущий адрес quick-туннеля из лога, записывает его в WEBAPP_URL ($OPS/server.env)
# и перезапускает сервер: при старте бот сам ставит кнопку меню на новый адрес.
# Без изменений адреса ничего не делает (--force — перезапустить в любом случае).
# Использование: ops/update-webapp-url.sh [--force]
set -euo pipefail
OPS="${LINGOCAT_OPS:-$HOME/lingocat-ops}"
LOG="${TUNNEL_LOG:-$OPS/tunnel.log}"
ENV_FILE="$OPS/server.env"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
FORCE=0
for a in "$@"; do case "$a" in --force) FORCE=1;; *) echo "неизвестный аргумент: $a" >&2; exit 2;; esac; done

url=""
for _ in $(seq 1 60); do
  url="$(grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" 2>/dev/null | tail -n1 || true)"
  [ -n "$url" ] && break
  sleep 1
done
[ -n "$url" ] || { echo "адрес туннеля не найден в $LOG" >&2; exit 1; }

# туннель должен реально отвечать, иначе кнопка поведёт в пустоту
ok=0
for _ in $(seq 1 40); do
  if [ "$(curl -s -o /dev/null -m 5 -w '%{http_code}' "$url/api/health")" = 200 ]; then ok=1; break; fi
  sleep 3
done
[ "$ok" = 1 ] || { echo "$url не отвечает на /api/health" >&2; exit 1; }

new="$url/"
cur="$(grep -E '^WEBAPP_URL=' "$ENV_FILE" | tail -n1 | cut -d= -f2- || true)"
if [ "$cur" = "$new" ] && [ "$FORCE" = 0 ]; then echo "WEBAPP_URL уже $new"; exit 0; fi
if grep -qE '^WEBAPP_URL=' "$ENV_FILE"; then
  sed -i "s|^WEBAPP_URL=.*|WEBAPP_URL=$new|" "$ENV_FILE"
else
  echo "WEBAPP_URL=$new" >> "$ENV_FILE"
fi
echo "WEBAPP_URL = $new"
systemctl --user restart lingocat-server
