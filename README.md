# gsm-froms-server
광주소프트웨어마이스터고등학교 전용 폼 및 설문조사 서비스 GSM Forms Server

## 개발

```bash
pnpm install
pnpm start:dev   # http://localhost:3000, API 문서: http://localhost:3000/docs
pnpm lint && pnpm build && pnpm test && pnpm test:e2e   # CI와 동일
```

## 구조

모놀리식 — Nest 앱 하나·배포 하나·DB 하나. 기능마다 `src/<feature>/` 모듈로 나눕니다. 자세한 규칙은 [AGENTS.md](AGENTS.md#아키텍처-모놀리식).
