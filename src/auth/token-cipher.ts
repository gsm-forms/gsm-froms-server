import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// AES-256-GCM. 저장 형식: base64(iv 12바이트 | 인증 태그 16바이트 | 암호문)
export function encrypt(plain: string, base64Key: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    'aes-256-gcm',
    Buffer.from(base64Key, 'base64'),
    iv,
  );
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

export function decrypt(stored: string, base64Key: string): string {
  const data = Buffer.from(stored, 'base64');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    Buffer.from(base64Key, 'base64'),
    data.subarray(0, 12),
    { authTagLength: 16 },
  );
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([
    decipher.update(data.subarray(28)),
    decipher.final(),
  ]).toString('utf8');
}
