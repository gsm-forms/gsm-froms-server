#!/usr/bin/env bash
# 서버의 ~/gsm-forms 에서 IMAGE_TAG=<커밋 SHA> bash deploy.sh 로 실행한다.
# 새 버전이 healthy가 되지 않으면 이전 태그로 되돌리고, 어느 쪽이든 실패로 끝낸다.
# shortcut: 이미 적용된 마이그레이션은 되돌리지 않는다. 롤백된 옛 버전이 새 스키마와 맞는지는 마이그레이션 작성자가 책임진다.
set -u
cd "$(dirname "$0")"
compose() { docker compose --env-file .env.production -f docker-compose.prod.yml "$@"; }

prev=$(docker inspect "$(compose ps -q app)" --format '{{.Config.Image}}' 2>/dev/null | sed 's/.*://')

if compose up -d --wait --wait-timeout 300; then
  # 되돌릴 수 있게 최근 5개만 남긴다. 정리에 실패해도 배포는 성공이다
  docker images ghcr.io/gsm-forms/gsm-froms-server --format '{{.Repository}}:{{.Tag}}' | tail -n +6 | xargs -r docker rmi
  exit 0
fi

echo "배포 실패: 새 버전이 healthy가 되지 않았다" >&2
compose logs --tail 50 app >&2
if [ -n "$prev" ] && [ "$prev" != "$IMAGE_TAG" ]; then
  echo "이전 버전($prev)으로 되돌린다" >&2
  IMAGE_TAG=$prev compose up -d --wait --wait-timeout 120 || echo "롤백도 실패했다" >&2
fi
exit 1
