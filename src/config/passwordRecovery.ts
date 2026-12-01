/**
 * Validez del código (OTP) de recuperación de contraseña: 1 hora (#183).
 *
 * IMPORTANTE: el vencimiento real lo impone Supabase Auth (Authentication →
 * Providers → Email → «Email OTP Expiration», en segundos). El dashboard está
 * en 3600 s y se deja así. Esta constante solo alimenta el contador visible
 * en pantalla: tiene que coincidir con ese ajuste (3600, no 300).
 */
export const RECOVERY_OTP_TTL_SEC = 3600;
export const RECOVERY_OTP_TTL_MS = RECOVERY_OTP_TTL_SEC * 1000;

/**
 * Mínimo entre reenvíos (rate limit de Supabase Auth, «Minimum interval between
 * emails»: 60 s). El código dura 1 hora (3600 s) pero se puede pedir otro cada 60 s.
 */
export const RECOVERY_RESEND_COOLDOWN_MS = 60 * 1000;

/**
 * Intentos fallidos de código permitidos por cada código enviado. Al llegar
 * al límite se exige pedir uno nuevo.
 */
export const RECOVERY_MAX_OTP_ATTEMPTS = 5;

/**
 * Texto del contador visible. Con 3600 s arranca en «60:00» y corre hacia atrás.
 * Nunca se hardcodea «5:00».
 */
export function formatRecoveryOtpCountdown(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** ¿Ya se agotaron los intentos para el código actual? */
export function isRecoveryOtpLocked(failedAttempts: number): boolean {
  return failedAttempts >= RECOVERY_MAX_OTP_ATTEMPTS;
}
