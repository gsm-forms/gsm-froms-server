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

## 구조

모놀리식 — Nest 앱 하나·배포 하나·DB 하나. 기능마다 `src/<feature>/` 모듈로 나눕니다. 자세한 규칙은 [AGENTS.md](AGENTS.md#아키텍처-모놀리식).
