#!/bin/bash
# Берёт текущий адрес quick-туннеля из лога, записывает его в переменную репозитория API_URL
# и запускает публикацию фронтенда. Без изменений адреса ничего не делает (--force — всё равно собрать).
# Использование: ops/update-api-url.sh [--force] [--no-watch]
set -euo pipefail
REPO="${REPO:-UralDeveloper/lingocat-app}"
LOG="${TUNNEL_LOG:-$HOME/lingocat-ops/tunnel.log}"
FORCE=0; WATCH=1
for a in "$@"; do case "$a" in --force) FORCE=1;; --no-watch) WATCH=0;; *) echo "неизвестный аргумент: $a" >&2; exit 2;; esac; done

url=""
for _ in $(seq 1 60); do
  url="$(grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" 2>/dev/null | tail -n1 || true)"
  [ -n "$url" ] && break
  sleep 1
done
[ -n "$url" ] || { echo "адрес туннеля не найден в $LOG" >&2; exit 1; }

# туннель должен реально отвечать, иначе публиковать нечего
ok=0
for _ in $(seq 1 30); do
  if [ "$(curl -s -o /dev/null -m 5 -w '%{http_code}' "$url/health")" = 200 ]; then ok=1; break; fi
  sleep 2
done
[ "$ok" = 1 ] || { echo "$url не отвечает на /health" >&2; exit 1; }

cur="$(gh variable get API_URL -R "$REPO" 2>/dev/null || true)"
if [ "$cur" = "$url" ] && [ "$FORCE" = 0 ]; then echo "API_URL уже $url"; exit 0; fi
gh variable set API_URL --body "$url" -R "$REPO"
echo "API_URL = $url"
gh workflow run pages.yml -R "$REPO"
[ "$WATCH" = 1 ] || exit 0
sleep 5
run="$(gh run list -R "$REPO" --workflow pages.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
gh run watch "$run" -R "$REPO" --exit-status >/dev/null && echo "публикация готова"
