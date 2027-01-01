#!/usr/bin/env bash
# 서버의 ~/gsm-forms 에서 cron이 매일 실행한다. 디스크나 업로드 총량이 70%를 넘으면 Discord로 알린다.
set -euo pipefail
cd "$(dirname "$0")"
compose() { IMAGE_TAG=unused docker compose --env-file .env.production -f docker-compose.prod.yml "$@"; }
threshold=70
max=$((8 * 1024 * 1024 * 1024)) # src/files/files.rules.ts의 MAX_TOTAL_BYTES와 같은 값

disk=$(df -P . | awk 'NR == 2 { print $5 + 0 }')
used=$(compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql -h 127.0.0.1 -u "$MYSQL_USER" -N -e "SELECT COALESCE(SUM(size), 0) FROM files" "$MYSQL_DATABASE"' </dev/null)
status="디스크 ${disk}%, 업로드 총량 $((used / 1024 / 1024))MiB / $((max / 1024 / 1024))MiB"
echo "$(date -u +%FT%TZ) $status"

if ((disk > threshold || used * 100 > max * threshold)); then
  # 웹훅 주소는 비밀이라 레포에 두지 않는다
  webhook=$(sed -n 's/^ALERT_WEBHOOK_URL=//p' .env.production | tr -d '\r')
  curl -fsS -H 'Content-Type: application/json' -d "{\"content\":\"GSM Forms 저장 공간이 ${threshold}%를 넘었습니다: $status\"}" "${webhook:?.env.production에 ALERT_WEBHOOK_URL 필요}"
fi
