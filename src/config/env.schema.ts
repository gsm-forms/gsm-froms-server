import { z } from 'zod';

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
  // DataGSM refresh token 암호화 키: 32바이트의 base64
  TOKEN_ENCRYPTION_KEY: z
    .base64()
    .refine((v) => Buffer.from(v, 'base64').length === 32, '32바이트여야 함'),
});
export type Env = z.infer<typeof envSchema>;
