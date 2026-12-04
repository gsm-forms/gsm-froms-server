export const DATAGSM_PROVIDER = 'datagsm';
export const SESSION_COOKIE = '__Host-sid';
// 프론트가 읽어서 X-CSRF-Token 헤더로 돌려보내는 쿠키 (HttpOnly 아님)
export const CSRF_COOKIE = '__Host-csrf';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
