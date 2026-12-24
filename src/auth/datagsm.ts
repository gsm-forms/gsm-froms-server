import { HttpException, HttpStatus } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { z } from 'zod';

// 문서: https://docs.datagsm.kr/oauth/oidc
export const DATAGSM_ISSUER = 'https://oauth.authorization.datagsm.kr';
export const DATAGSM_SCOPES = [
  'openid',
  'datagsm:account_read',
  'datagsm:student_read',
];

const urlOf = (input: Parameters<typeof fetch>[0]) =>
  input instanceof Request ? input.url : input.toString();

// 패키지가 DataGSM 응답의 상태 코드·헤더를 버리므로, 요청 단위로 429를 기록해 둔다
const upstream = new AsyncLocalStorage<{ retryAfter?: string | null }>();

export const dataGsmFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  const store = upstream.getStore();
  if (response.status === 429 && store) {
    store.retryAfter = response.headers.get('retry-after');
  }
  if (!response.ok || !urlOf(input).endsWith('/jwks')) return response;
  // DataGSM JWKS는 use·alg를 null로 내려주는데, 패키지는 null인 use를 서명용이 아닌 키로 보고 버린다.
  const { keys } = (await response.json()) as { keys: object[] };
  return Response.json({
    keys: keys.map((key) =>
      Object.fromEntries(Object.entries(key).filter(([, v]) => v !== null)),
    ),
  });
};

// fn 안에서 인증 제공자(dataGsmFetch를 거치는 모든 요청)가 429를 내고 fn이 실패했으면 RATE_LIMITED로 바꾼다
export async function withRateLimit<T>(
  fn: () => Promise<T>,
  provider = 'DataGSM',
): Promise<T> {
  const store: { retryAfter?: string | null } = {};
  try {
    return await upstream.run(store, fn);
  } catch (error) {
    if (store.retryAfter === undefined) throw error;
    throw new HttpException(
      {
        code: 'RATE_LIMITED',
        message: `${provider} 호출 한도를 넘었습니다`,
        retryAfter: store.retryAfter,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

// 패키지의 safeRedirectPath와 같은 규칙: 다르면 여기서 허용한 경로가 조용히 '/'로 바뀐다
export const redirectSchema = z
  .string()
  .max(2048)
  .regex(/^\/(?!\/)[\x21-\x5b\x5d-\x7e]*$/);

export const callbackQuerySchema = z.union([
  // 사용자가 동의를 거부하는 등 DataGSM이 실패를 돌려보낸 경우
  z.object({ error: z.string().max(256) }),
  z.object({
    code: z.string().min(1).max(2048),
    state: z.string().min(1).max(256),
    iss: z.string().max(512).optional(),
  }),
]);
export type CallbackQuery = z.infer<typeof callbackQuerySchema>;

// ID Token claim과 합쳐진 userinfo를 users 행으로. 문서: https://docs.datagsm.kr/oauth/http/userinfo
export const dataGsmUserSchema = z
  .object({
    id: z.number().int().positive(),
    email: z.email().max(255),
    status: z.enum(['PENDING', 'ACTIVE']),
    objectType: z.enum(['STUDENT', 'TEACHER']).nullish(),
    student: z
      .object({
        id: z.number().int().positive().nullish(),
        name: z.string().max(100).nullish(),
        role: z
          .enum([
            'STUDENT_COUNCIL',
            'DORMITORY_MANAGER',
            'GENERAL_STUDENT',
            'GRADUATE',
            'WITHDRAWN',
          ])
          .nullish(),
        studentNumber: z.number().int().nullish(),
        grade: z.number().int().nullish(),
        classNum: z.number().int().nullish(),
      })
      .nullish(),
    teacher: z.object({ name: z.string().max(100).nullish() }).nullish(),
  })
  .transform(({ id, email, status, objectType, student, teacher }) => ({
    datagsmId: String(id),
    datagsmStudentId: student?.id ? String(student.id) : null,
    email,
    status,
    objectType: objectType ?? null,
    name: student?.name ?? teacher?.name ?? null,
    studentRole: student?.role ?? null,
    studentNumber: student?.studentNumber ?? null,
    grade: student?.grade ?? null,
    classNum: student?.classNum ?? null,
  }));
