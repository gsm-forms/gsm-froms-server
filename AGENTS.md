# AGENTS.md

## NestJS

This app's version of NestJS is likely newer than what you know. https://docs.nestjs.com/llms.txt indexes its documentation, with a markdown page per chapter.

The official NestJS agent skills are installed with `npx @nestjs/skills add --agent all`, which also updates them: the mistakes agents make in Nest apps, with recipes checked on the released packages. An agent loads a skill when a task matches it.

Nest has first-party packages for these, so check them before adding another library or writing your own:

- Databases: [`@nestjs/typeorm`](https://docs.nestjs.com/data/typeorm.md), [`@nestjs/drizzle`](https://docs.nestjs.com/data/drizzle.md), [`@nestjs/mongoose`](https://docs.nestjs.com/data/mongodb.md), [`@nestjs/sequelize`](https://docs.nestjs.com/data/sequelize.md).
- OpenAPI: [`@nestjs/swagger`](https://docs.nestjs.com/openapi/introduction.md). GraphQL: [`@nestjs/graphql`](https://docs.nestjs.com/graphql/quick-start.md). WebSockets: [`@nestjs/websockets`](https://docs.nestjs.com/websockets/gateways.md). Microservices: [`@nestjs/microservices`](https://docs.nestjs.com/microservices/basics.md).
- Sign-in: [`@nestjs/authentication`](https://docs.nestjs.com/security/authentication.md). Permissions: [`@nestjs/authorization`](https://docs.nestjs.com/security/authorization.md). Rate limiting: [`@nestjs/throttler`](https://docs.nestjs.com/security/rate-limiting.md).
- Configuration: [`@nestjs/config`](https://docs.nestjs.com/application/configuration.md). Caching: [`@nestjs/cache-manager`](https://docs.nestjs.com/data/caching.md). Health checks: [`@nestjs/terminus`](https://docs.nestjs.com/reliability/terminus.md). Events inside the app: [`@nestjs/event-emitter`](https://docs.nestjs.com/application/events.md).
- Email: [`@nestjs/mail`](https://docs.nestjs.com/application/mail.md). Files, S3 included: [`@nestjs/storage`](https://docs.nestjs.com/application/file-storage.md). Translations: [`@nestjs/i18n`](https://docs.nestjs.com/application/i18n.md).
- Retries, timeouts and circuit breakers: [`@nestjs/resilience`](https://docs.nestjs.com/reliability/resilience.md).
- Idempotency keys: [`@nestjs/idempotency`](https://docs.nestjs.com/reliability/idempotency.md). Transactional outbox: [`@nestjs/outbox`](https://docs.nestjs.com/reliability/outbox.md). Sending and receiving webhooks: [`@nestjs/webhooks`](https://docs.nestjs.com/http/webhooks.md).
- Queues: [`@nestjs/bullmq`](https://docs.nestjs.com/application/queues.md). Scheduled jobs: [`@nestjs/schedule`](https://docs.nestjs.com/application/task-scheduling.md).
- Running a scheduled job on one instance, and locks: [`@nestjs/locks`](https://docs.nestjs.com/reliability/locks.md). Processes that take days: [`@nestjs/workflows`](https://docs.nestjs.com/reliability/workflows.md).
- Language models, tools and agents: [`@nestjs/ai`](https://docs.nestjs.com/ai/overview.md). MCP servers: [`@nestjs/mcp`](https://docs.nestjs.com/mcp/overview.md).

Validation works with Zod, Valibot, ArkType or any other Standard Schema library, with no classes or decorator metadata: `StandardSchemaValidationPipe` with `@Body({ schema })` or `@Param('id', { schema })` (https://docs.nestjs.com/application/validation.md). `class-validator` still works, through `ValidationPipe`.

`NodeAdapter` from `@nestjs/platform-node` is the fastest HTTP adapter, ahead of Fastify (https://docs.nestjs.com/http/performance.md).

A route handler can return a web `Response`, a `ReadableStream` or an async generator, and Nest streams it as it's produced (https://docs.nestjs.com/http/streaming-responses.md).

Nest's packages are ESM only, and this project is ESM too: relative imports end in `.js`, `__dirname` doesn't exist (use `import.meta.dirname`), and tests run on Vitest, so mocks are `vi.fn()`, not `jest.fn()`.

In this project, `src/main.ts` creates the app and listens on `PORT` (3000 by default), `src/app.module.ts` is the root module that imports the others, and `AppController` and `AppService` only serve the health check. Unit tests sit beside the code as `*.spec.ts` and the e2e test is in `test/`; Vitest runs them (`npm test`, `npm run test:e2e`).

When a task says how to test, follow it. When it says nothing, cover the behaviour you change with focused tests rather than adding broad e2e suites.

## API 공통 규칙 (Notion API 명세서)

- 모든 API는 `/api/v1` 아래. 성공 응답은 `{ data, meta }`(인터셉터가 감싸므로 핸들러는 data만 반환).
- 실패 응답은 `{ error: { code, message, details } }`. 상태 코드만으로 안 정해지는 코드는 `new ConflictException({ code: 'ALREADY_SUBMITTED', message })`처럼 담아 던진다.
- 모든 라우트는 기본이 로그인 필수다. 로그인 없이 열 라우트에만 `@Public()`, 현재 사용자는 `@CurrentUser()`. 세션으로 로그인한 POST·PUT·PATCH·DELETE는 `X-CSRF-Token`(= `__Host-csrf` 쿠키 값)이 필요하다. 세션 쿠키가 없는 요청에는 요구하지 않는다(도용할 권한이 없음).
- 요청 검증은 zod 스키마 + `@Body({ schema })`.
- 시간은 UTC 저장. DB는 MySQL 8 + TypeORM, `synchronize`는 켜지 않는다.
- 새 엔티티는 먼저 `src/config/typeorm.options.ts`(entities)에 등록한다. 엔티티를 추가·변경하면 `pnpm migration:generate src/migrations/이름`을 실행하고 생성된 클래스를 `src/migrations/migrations.ts`에 등록한다. main에 머지된 마이그레이션은 고치지 않는다.

## 아키텍처: 모놀리식

- 서버는 Nest 앱 하나, 배포 단위 하나, DB 하나다. 마이크로서비스·`@nestjs/microservices`·모노레포 라이브러리(`nest g library`)는 쓰지 않는다.
- 기능(도메인)마다 모듈 하나: `src/<feature>/` 안에 module, controller, service, DTO, 테스트(`*.spec.ts`)를 함께 둔다. `controllers/`, `services/` 같은 계층별 최상위 폴더는 만들지 않는다.
- `AppModule`은 기능 모듈과 인프라 모듈(config, DB 등)을 조립만 한다.
- 모듈끼리 순환 참조가 생기면 경계를 다시 나눈다 (`forwardRef()`는 최후 수단).
