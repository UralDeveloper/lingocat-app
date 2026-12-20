#!/bin/bash
# Quick-туннель Cloudflare на локальный порт сервера. Адрес вида https://<слова>.trycloudflare.com
# меняется при каждом перезапуске; после старта его подхватывает update-api-url.sh.
set -euo pipefail
exec "${CLOUDFLARED_BIN:-$HOME/bin/cloudflared}" tunnel --no-autoupdate --url "http://127.0.0.1:${PORT:-3055}"
