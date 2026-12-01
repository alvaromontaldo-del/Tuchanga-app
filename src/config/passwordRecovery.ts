/**
 * Validez del código (OTP) de recuperación de contraseña: 5 minutos (#183).
 *
 * IMPORTANTE: el vencimiento real lo impone Supabase Auth (Authentication →
 * Providers → Email → «Email OTP Expiration», en segundos; debe ser 300).
 * Esta constante solo alimenta el contador visible en pantalla: tiene que
 * coincidir con ese ajuste del dashboard.
 */
export const RECOVERY_OTP_TTL_SEC = 5 * 60;
export const RECOVERY_OTP_TTL_MS = RECOVERY_OTP_TTL_SEC * 1000;

/**
 * Mínimo entre reenvíos (rate limit de Supabase Auth, «Minimum interval between
 * emails»: 60 s). El código dura 5 minutos pero se puede pedir otro cada 60 s.
 */
export const RECOVERY_RESEND_COOLDOWN_MS = 60 * 1000;

/**
 * Intentos fallidos de código permitidos por cada código enviado. Como el código
 * ahora dura 5 minutos, al llegar al límite se exige pedir uno nuevo.
 */
export const RECOVERY_MAX_OTP_ATTEMPTS = 5;

/** ¿Ya se agotaron los intentos para el código actual? */
export function isRecoveryOtpLocked(failedAttempts: number): boolean {
  return failedAttempts >= RECOVERY_MAX_OTP_ATTEMPTS;
}
