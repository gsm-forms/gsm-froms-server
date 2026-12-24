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

main에 머지되면 CI 통과 후 `ghcr.io/gsm-forms/gsm-froms-server`에 `latest`와 커밋 SHA 태그로 이미지가 올라갑니다 (linux/amd64).

```bash
docker run -d --env-file .env.production -p 3000:3000 -v uploads:/app/uploads ghcr.io/gsm-forms/gsm-froms-server:latest
```

환경 변수는 [.env.example](.env.example)을 참고합니다. `TOKEN_ENCRYPTION_KEY`는 새로 만들고, `STORAGE_DIR`은 넣지 않습니다(이미지 기본값 `/app/uploads`). `DB_HOST`는 컨테이너에서 접속할 수 있는 주소로 바꿉니다(`127.0.0.1`은 컨테이너 자신입니다). 패키지가 비공개면 받기 전에 `read:packages` 권한 토큰으로 `docker login ghcr.io`를 합니다. 시작할 때 마이그레이션이 적용되므로 인스턴스는 하나만 띄웁니다.

## 구조

모놀리식 — Nest 앱 하나·배포 하나·DB 하나. 기능마다 `src/<feature>/` 모듈로 나눕니다. 자세한 규칙은 [AGENTS.md](AGENTS.md#아키텍처-모놀리식).
