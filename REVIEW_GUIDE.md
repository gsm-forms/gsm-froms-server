# 코드 리뷰 가이드

GSM Forms 서버(NestJS 모놀리식) 리뷰 규칙입니다. CodeRabbit이 `.coderabbit.yaml`의 `knowledge_base.code_guidelines`로 이 파일을 읽습니다.

## 우선순위 (critical/major)
- **권한**: 폼 수정·삭제·응답 조회는 폼 소유자(또는 권한 받은 사람)만 가능해야 합니다. 소유자 확인은 레코드를 불러온 뒤 서비스에서 합니다. 접근 가능한 경로에서 실제로 남의 폼·응답에 접근할 수 있으면 `critical`, 우회 경로는 없지만 서비스에 소유자 확인이 빠졌으면 `major`.
- **응답 데이터 보호**: 학생 응답·개인정보(이름, 학번, 이메일)가 다른 사용자에게 노출되거나 로그에 남으면 `critical`. 익명 폼에서 응답자를 식별할 수 있는 값이 저장·반환돼도 `critical`.
- **응답 제출 규칙**: 마감·비공개 폼 제출, 1인 1회 제한 우회, 동시 요청으로 인한 중복 제출을 막는지 확인합니다.
- **입력 검증**: 요청 body·param·query는 스키마/DTO로 검증해야 합니다. 검증 없는 `any` body는 `major`.
- **응답 형태**: ORM 엔티티를 그대로 반환하지 않고 응답 DTO로 변환해야 합니다.
- 하위 호환을 깨는 API·DB 스키마 변경은 `major` 이상.

## 프로젝트 규칙
- **모놀리식 구조**: 기능마다 `src/<feature>/` 모듈 하나(module·controller·service·DTO·테스트). 계층별 최상위 폴더(`controllers/`, `services/`), 마이크로서비스 도입은 지적합니다.
- 컨트롤러는 HTTP만, 비즈니스 규칙은 서비스에. 가드·인터셉터·데코레이터에 비즈니스 로직이 들어가면 `minor`.
- 모듈 간 순환 참조, `forwardRef()` 남용은 `major`.
- 설정은 `@nestjs/config`로. 서비스 곳곳의 `process.env` 직접 참조, 하드코딩된 비밀 값은 지적합니다(비밀 값은 `critical`).
- 에러는 Nest 예외(`NotFoundException` 등)로 던집니다. `null`·에러 코드 반환은 `minor`.
- ESM 프로젝트입니다: 상대 import는 `.js`로 끝나야 하고, 테스트는 Vitest(`vi.fn()`)입니다.
- 외부 호출(HTTP, DB)에는 타임아웃과 에러 처리가 있어야 합니다.
- 새 기능·버그 수정에는 `*.spec.ts` 테스트가 함께 있어야 합니다. 없으면 `minor`.
- 로그는 `Logger`로. `console.log`는 `nit`.

## 지적하지 않을 것
- oxlint·prettier가 잡는 스타일 문제
- 이름 취향, 주석 문체
- `pnpm-lock.yaml`, `.agents/`, `.claude/`, 마이그레이션 등 생성 파일
