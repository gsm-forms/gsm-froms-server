#!/usr/bin/env bash
# 서버의 ~/gsm-forms 에서 cron이 매일 실행한다. 저장 공간 부족, 명단 동기화 실패, DataGSM API 키 만료 임박을 Discord로 알린다.
set -euo pipefail
cd "$(dirname "$0")"
compose() { IMAGE_TAG=unused docker compose --env-file .env.production -f docker-compose.prod.yml "$@"; }
threshold=70
max=$((8 * 1024 * 1024 * 1024)) # src/files/files.rules.ts의 MAX_TOTAL_BYTES와 같은 값
sql() { compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql -h 127.0.0.1 -u "$MYSQL_USER" -N -e "$1" "$MYSQL_DATABASE"' sh "$1" </dev/null; }
env_value() { sed -n "s/^$1=//p" .env.production | tr -d '\r'; }
alerts=()

disk=$(df -P . | awk 'NR == 2 { print $5 + 0 }')
used=$(sql 'SELECT COALESCE(SUM(size), 0) FROM files')
status="디스크 ${disk}%, 업로드 총량 $((used / 1024 / 1024))MiB / $((max / 1024 / 1024))MiB"
if ((disk > threshold || used * 100 > max * threshold)); then
  alerts+=("저장 공간이 ${threshold}%를 넘었습니다: $status")
fi

# 마지막으로 끝난 동기화가 실패했거나, 이틀 넘게 성공이 없으면 1
roster=$(sql "SELECT COALESCE((SELECT state FROM roster_syncs WHERE state <> 'SYNCING' ORDER BY id DESC LIMIT 1) = 'SUCCEEDED' AND (SELECT MAX(startedAt) FROM roster_syncs WHERE state = 'SUCCEEDED') > UTC_TIMESTAMP() - INTERVAL 48 HOUR, 0) = 0")
status+=", 명단 동기화 실패 ${roster}"
if ((roster)); then
  alerts+=("학생 명단 동기화가 되지 않고 있습니다. DataGSM API 키와 앱 로그를 확인하세요")
fi

# DataGSM은 키 만료일을 알려주지 않아, 갱신할 때 .env.production에 적어 둔다
expires=$(env_value DATAGSM_OPENAPI_KEY_EXPIRES_AT)
if expires_at=$(date -u -d "${expires:-unset}" +%s 2>/dev/null); then
  days=$(((expires_at - $(date -u -d "$(date -u +%F)" +%s)) / 86400))
  status+=", API 키 만료까지 ${days}일"
  if ((days <= 7)); then
    alerts+=("DataGSM API 키 만료까지 ${days}일 남았습니다 (${expires}). 갱신하고 .env.production의 키와 만료일을 바꾸세요")
  fi
else
  alerts+=(".env.production의 DATAGSM_OPENAPI_KEY_EXPIRES_AT에 키 만료일(YYYY-MM-DD)을 적어 주세요")
fi
echo "$(date -u +%FT%TZ) $status"

if ((${#alerts[@]})); then
  # 웹훅 주소는 비밀이라 레포에 두지 않는다
  webhook=$(env_value ALERT_WEBHOOK_URL)
  message=$(printf '\\n%s' "${alerts[@]}")
  curl -fsS -H 'Content-Type: application/json' -d "{\"content\":\"GSM Forms 알림$message\"}" "${webhook:?.env.production에 ALERT_WEBHOOK_URL 필요}"
fi
