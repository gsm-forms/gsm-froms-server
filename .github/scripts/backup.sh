#!/usr/bin/env bash
# 서버의 ~/gsm-forms 에서 cron이 매일 실행한다. DB와 업로드 파일을 ~/backups/<UTC 시각>/ 에 저장하고 14일치만 남긴다.
# shortcut: 같은 서버에만 둔다. VM이나 디스크를 잃으면 함께 사라지므로, 저장소가 정해지면 암호화해서 밖으로도 보낸다.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
dir=${BACKUP_DIR:-$HOME/backups}
# compose 파일이 요구해서 넣는다. 컨테이너를 띄우지 않으니 값은 쓰이지 않는다
compose() { IMAGE_TAG=unused docker compose --env-file .env.production -f docker-compose.prod.yml "$@"; }

mkdir -p "$dir"
tmp=$(mktemp -d "$dir/.tmp.XXXXXX")
trap 'rm -rf "$tmp"' EXIT

# 파일보다 DB를 먼저 뜬다. 반대로 하면 그 사이 올린 파일이 DB에만 있게 된다
compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysqldump -h 127.0.0.1 -u "$MYSQL_USER" --single-transaction --no-tablespaces --set-gtid-purged=OFF "$MYSQL_DATABASE"' </dev/null | gzip >"$tmp/db.sql.gz"
mkdir "$tmp/raw"
compose exec -T app tar -C /app/uploads -cf - . </dev/null | tar -xpf - -C "$tmp/raw"
# 올린 파일은 바뀌지 않으므로, 지난 백업에도 있는 파일은 하드 링크로 남겨 용량을 한 번만 쓴다
prev=$(find "$dir" -mindepth 2 -maxdepth 2 -path "$dir/20*Z/uploads" | sort | tail -1)
rsync -a ${prev:+--link-dest="$(realpath "$prev")"} "$tmp/raw/" "$tmp/uploads/"
rm -rf "$tmp/raw"

# 끝까지 저장된 것만 백업으로 친다
name=$(date -u +%Y%m%dT%H%M%SZ)
mv "$tmp" "$dir/$name"
# 새 백업이 성공했을 때만 오래된 것을 지운다
find "$dir" -mindepth 1 -maxdepth 1 -type d -name '20*Z' -mtime +13 -exec rm -rf {} +
echo "$name 백업 완료: $(du -sh "$dir/$name" | cut -f1)"
