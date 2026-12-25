import { z } from 'zod';

// .env.example처럼 비워 둔 값은 미설정으로 본다
const optional = z
  .string()
  .optional()
  .transform((v) => v || undefined);

export const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().positive(),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().min(1),
  DB_NAME: z.string().min(1),
  DATAGSM_CLIENT_ID: z.string().min(1),
  DATAGSM_CLIENT_SECRET: z.string().min(1),
  DATAGSM_REDIRECT_URI: z.url(),
  FRONTEND_URL: z.url(),
  // 업로드한 파일을 저장할 디렉터리. 배포할 때는 지워지지 않는 볼륨이어야 한다
  STORAGE_DIR: z.string().min(1).default('uploads'),
  // 명단 동기화(student:read) OpenAPI 키. 30일마다 만료되며, 없으면 동기화만 막힌다
  DATAGSM_OPENAPI_KEY: optional,
  // Discord 앱·봇. 비워 두면 Discord 연동만 막힌다
  DISCORD_CLIENT_ID: optional,
  DISCORD_CLIENT_SECRET: optional,
  DISCORD_REDIRECT_URI: optional.pipe(z.url().optional()),
  DISCORD_BOT_TOKEN: optional,
  // 학생이 참여해 있어야 하는 서버 ID. 쉼표로 여러 개를 쓰면 한 곳만 참여해도 된다
  DISCORD_GUILD_ID: optional,
  // 명단 동기화를 실행할 수 있는 서비스 운영자 이메일 (쉼표로 구분)
  OPERATOR_EMAILS: z
    .string()
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((e) => e.trim())
        .filter(Boolean),
    ),
  // DataGSM refresh token과 임시 저장 답의 암호화 키: 32바이트의 base64
  TOKEN_ENCRYPTION_KEY: z
    .base64()
    .refine((v) => Buffer.from(v, 'base64').length === 32, '32바이트여야 함'),
});
export type Env = z.infer<typeof envSchema>;
