import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';
import { CSRF_COOKIE, SESSION_COOKIE } from './auth/auth.constants.js';
import { SUMMARIES } from './swagger.summaries.js';

// 로그인 없이 호출하는 라우트 (@Public). 실제와 다르면 test/app.e2e-spec.ts가 실패한다
const PUBLIC = new Set([
  'GET /api/v1',
  'GET /api/v1/health',
  'GET /api/v1/auth/login',
  'GET /api/v1/auth/callback',
]);
// 로그인하지 않아도 되지만 하면 결과가 달라지는 라우트 (@Authenticate({ optional: true }))
const OPTIONAL = new Set(['GET /api/v1/forms/{formId}/results/public']);
const WRITE = new Set(['post', 'put', 'patch', 'delete']);

// 모든 성공 응답은 { data, meta }, 실패 응답은 { error }. data의 모양은 API마다 다르다.
const ENVELOPE = {
  type: 'object',
  properties: {
    data: { description: 'API마다 다른 결과' },
    meta: { type: 'object', description: '목록은 page·size·totalCount' },
  },
};
const ERROR = {
  type: 'object',
  properties: {
    error: {
      type: 'object',
      properties: {
        code: { type: 'string', example: 'VALIDATION_FAILED' },
        message: { type: 'string' },
        details: {},
      },
    },
  },
};

// UI: /docs, JSON: /docs-json
export function setupSwagger(app: INestApplication, frontend: string): void {
  const config = new DocumentBuilder()
    .setTitle('GSM Forms API')
    .setDescription(
      [
        '광주소프트웨어마이스터고 폼·설문 서비스 API',
        '',
        `로그인은 \`${SESSION_COOKIE}\` 쿠키 세션입니다. \`/api/v1/auth/login\`으로 로그인하면 쿠키가 생기고, Try it out은 그 쿠키를 자동으로 보냅니다.`,
        `POST·PUT·PATCH·DELETE는 \`${CSRF_COOKIE}\` 쿠키 값을 \`X-CSRF-Token\` 헤더에 넣어야 합니다. Authorize에 그 값을 입력하세요.`,
      ].join('\n'),
    )
    .setVersion('1.0')
    // 첫 주소가 Try it out의 기본값이다. 로컬 문서에서 운영을 부르지 않게 지금 서버를 먼저 둔다
    .addServer('/', '이 문서를 연 서버')
    .addServer(new URL(frontend).origin, '서비스 주소 (/api를 서버로 넘긴다)')
    .addCookieAuth(SESSION_COOKIE, undefined, 'session')
    .addApiKey({ type: 'apiKey', in: 'header', name: 'X-CSRF-Token' }, 'csrf')
    .build();
  SwaggerModule.setup('docs', app, () =>
    enrich(SwaggerModule.createDocument(app, config)),
  );
}

function enrich(doc: OpenAPIObject): OpenAPIObject {
  doc.components ??= {};
  doc.components.schemas = {
    ...doc.components.schemas,
    ApiResponse: ENVELOPE,
    ApiError: ERROR,
  };
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const [method, op] of Object.entries(item)) {
      if (typeof op !== 'object' || !op || Array.isArray(op)) continue;
      const operation = op as Record<string, any>;
      const key = `${method.toUpperCase()} ${path}`;
      operation.summary ??= SUMMARIES[key];
      if (!PUBLIC.has(key)) {
        operation.security = [
          WRITE.has(method) ? { session: [], csrf: [] } : { session: [] },
          ...(OPTIONAL.has(key) ? [{}] : []),
        ];
      }
      for (const [status, response] of Object.entries(
        operation.responses ?? {},
      )) {
        const r = response as Record<string, any>;
        if (status.startsWith('2') && status !== '204' && !r.content) {
          r.content = {
            'application/json': {
              schema: { $ref: '#/components/schemas/ApiResponse' },
            },
          };
        }
      }
      operation.responses = {
        ...operation.responses,
        default: {
          description: '실패 응답',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ApiError' },
            },
          },
        },
      };
    }
  }
  return doc;
}
