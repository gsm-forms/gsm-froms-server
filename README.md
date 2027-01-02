# gsm-froms-server
광주소프트웨어마이스터고등학교 전용 폼 및 설문조사 서비스 GSM Forms Server

## 개발

```bash
pnpm install
cp .env.example .env
docker compose up -d --wait   # MySQL (localhost:3307)
pnpm start:dev   # API: http://localhost:3000/api/v1, 문서: http://localhost:3000/docs
pnpm lint && pnpm build && pnpm test && pnpm test:e2e   # CI와 동일
```

### DB 마이그레이션

서버를 시작하면 아직 적용되지 않은 마이그레이션이 자동 적용됩니다. 엔티티를 바꿨다면 (새 엔티티는 먼저 `src/config/typeorm.options.ts`의 `entities`에 등록):

```bash
pnpm migration:generate src/migrations/이름   # 생성 후 src/migrations/migrations.ts에 추가
pnpm migration:check                          # 빠진 변경이 없는지 확인 (CI에서도 실행)
pnpm migration:revert                         # 마지막 마이그레이션 1개 되돌리기 (로컬 DB에서만)
```

`.env`의 `DB_PASSWORD`를 바꿔도 이미 만들어진 DB 볼륨의 비밀번호는 그대로입니다. 데이터를 지우지 않고 맞추려면 (프롬프트에는 **이전** 비밀번호 입력):

```bash
docker compose up -d
docker compose exec mysql mysql -u gsm -p -e "ALTER USER CURRENT_USER() IDENTIFIED BY '새 비밀번호'"
```

## 배포

main에 머지되면 테스트(`build`)와 함께 `ghcr.io/gsm-forms/gsm-froms-server`에 이미지가 올라갑니다(`image`). 둘 다 성공하면 `deploy` job이 [docker-compose.prod.yml](docker-compose.prod.yml)을 서버의 `~/gsm-forms`에 복사해 그 커밋의 이미지를 띄웁니다. 시작할 때 마이그레이션이 적용되므로 인스턴스는 하나만 띄웁니다.

- GitHub 시크릿: `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`
- 서버: Docker와 `~/gsm-forms/.env.production`. 항목은 [.env.example](.env.example)을 참고합니다. `TOKEN_ENCRYPTION_KEY`는 새로 만들고, `STORAGE_DIR`은 넣지 않으며, `DB_HOST=mysql`, `DB_PORT=3306`, `PORT=3000`을 씁니다.

### 백업과 복원

서버의 cron이 매일 04:00(한국 시간)에 [backup.sh](.github/scripts/backup.sh)를 실행해 DB와 업로드 파일을 `~/backups/<UTC 시각>/`에 저장하고 14일치를 남깁니다. 업로드 파일은 `uploads/`에 두고, 지난 백업과 같은 파일은 하드 링크라 용량을 한 번만 씁니다(서버에 `rsync` 필요). 같은 서버에만 있으므로 VM을 잃으면 함께 사라집니다. `.env.production`은 백업에 없으니 따로 보관합니다. `TOKEN_ENCRYPTION_KEY`가 없으면 복원해도 로그인 토큰을 읽을 수 없습니다.

```bash
# 처음 한 번만 (서버 시간대는 UTC)
(crontab -l 2>/dev/null; echo '0 19 * * * bash $HOME/gsm-forms/backup.sh >> $HOME/backup.log 2>&1') | crontab -
```

복원하면 **지금 DB를 지우고 백업 시점의 내용으로 다시 만듭니다.** 먼저 `bash backup.sh`로 지금 상태를 저장하고, 서버의 `~/gsm-forms`에서 실행합니다. DB를 지우지 않고 덮어쓰면 백업 뒤에 생긴 테이블이 남아, 앱이 마이그레이션을 다시 적용하다 실패할 수 있습니다.

새 서버라면 `.env.production`, `docker-compose.prod.yml`, 백업 폴더를 먼저 옮기고 `bash backup.sh`는 건너뜁니다. 앱 컨테이너가 없으므로 `IMAGE_TAG`에는 배포할 커밋 SHA를 직접 넣습니다.

```bash
B=~/backups/<UTC 시각>
export IMAGE_TAG=$(docker inspect gsm-forms-app-1 --format '{{.Config.Image}}' | sed 's/.*://')
c() { docker compose --env-file .env.production -f docker-compose.prod.yml "$@"; }
c stop app
c up -d --wait mysql
# 백업 파일이 깨졌으면 DB를 지우지 않는다
gzip -t $B/db.sql.gz && c exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -h 127.0.0.1 -u "$MYSQL_USER" -e "DROP DATABASE $MYSQL_DATABASE; CREATE DATABASE $MYSQL_DATABASE"'
zcat $B/db.sql.gz | c exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -h 127.0.0.1 -u "$MYSQL_USER" "$MYSQL_DATABASE"'
tar -C $B/uploads -cf - . | c run --rm --no-deps -T app tar -C /app/uploads -xf -
c up -d --wait app
```

`uploads/` 대신 `uploads.tar.gz`가 있는 예전 백업은 `tar -C $B/uploads -cf - .` 자리에 `zcat $B/uploads.tar.gz`를 씁니다.

### 서버 알림

서버의 cron이 매일 09:00(한국 시간)에 [monitor.sh](.github/scripts/monitor.sh)를 실행해, 아래 경우 Discord로 알립니다. 웹훅 주소는 레포에 두지 않고 서버의 `.env.production`에 `ALERT_WEBHOOK_URL`로 넣습니다.

- 디스크 사용률이나 업로드 총량(8GiB 기준)이 70%를 넘음
- 마지막 명단 동기화가 실패했거나 48시간 넘게 성공이 없음
- DataGSM OpenAPI 키 만료가 7일 이내이거나 만료일이 적혀 있지 않음

DataGSM OpenAPI 키의 유효 기간은 일반 계정 30일, 관리자 계정 365일이고, DataGSM 웹 콘솔에서 갱신합니다([문서](https://docs.datagsm.kr/api)). scope와 설명을 그대로 두면 키 값은 같으니 `.env.production`의 `DATAGSM_OPENAPI_KEY_EXPIRES_AT`만 바꾸면 됩니다. 바꾸거나 재발급하면 옛 키가 바로 무효가 되므로, `DATAGSM_OPENAPI_KEY`도 바꾸고 앱을 다시 만듭니다(`docker restart`로는 반영되지 않습니다).

```bash
IMAGE_TAG=$(docker inspect gsm-forms-app-1 --format '{{.Config.Image}}' | sed 's/.*://') docker compose --env-file .env.production -f docker-compose.prod.yml up -d app
```

```bash
# 처음 한 번만
(crontab -l 2>/dev/null; echo '0 0 * * * bash $HOME/gsm-forms/monitor.sh >> $HOME/monitor.log 2>&1') | crontab -
```

## 구조

모놀리식 — Nest 앱 하나·배포 하나·DB 하나. 기능마다 `src/<feature>/` 모듈로 나눕니다. 자세한 규칙은 [AGENTS.md](AGENTS.md#아키텍처-모놀리식).
