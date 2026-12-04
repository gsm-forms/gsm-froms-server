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

`.env`의 `DB_PASSWORD`를 바꿔도 이미 만들어진 DB 볼륨의 비밀번호는 그대로입니다. 데이터를 지우지 않고 맞추려면 (프롬프트에는 **이전** 비밀번호 입력):

```bash
docker compose up -d
docker compose exec mysql mysql -u gsm -p -e "ALTER USER CURRENT_USER() IDENTIFIED BY '새 비밀번호'"
```

## 구조

모놀리식 — Nest 앱 하나·배포 하나·DB 하나. 기능마다 `src/<feature>/` 모듈로 나눕니다. 자세한 규칙은 [AGENTS.md](AGENTS.md#아키텍처-모놀리식).
