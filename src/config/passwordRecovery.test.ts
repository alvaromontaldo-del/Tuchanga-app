import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RECOVERY_MAX_OTP_ATTEMPTS,
  RECOVERY_OTP_TTL_MS,
  RECOVERY_OTP_TTL_SEC,
  RECOVERY_RESEND_COOLDOWN_MS,
  isRecoveryOtpLocked,
} from './passwordRecovery';

describe('recuperar contraseña (#183)', () => {
  it('el código dura 5 minutos (300 s)', () => {
    expect(RECOVERY_OTP_TTL_SEC).toBe(300);
    expect(RECOVERY_OTP_TTL_MS).toBe(5 * 60 * 1000);
  });

  it('el reenvío sigue limitado a 1 por minuto y es menor que la vida del código', () => {
    expect(RECOVERY_RESEND_COOLDOWN_MS).toBe(60 * 1000);
    expect(RECOVERY_RESEND_COOLDOWN_MS).toBeLessThan(RECOVERY_OTP_TTL_MS);
  });

  it('límite de intentos fallidos por código', () => {
    expect(RECOVERY_MAX_OTP_ATTEMPTS).toBe(5);
    expect(isRecoveryOtpLocked(RECOVERY_MAX_OTP_ATTEMPTS - 1)).toBe(false);
    expect(isRecoveryOtpLocked(RECOVERY_MAX_OTP_ATTEMPTS)).toBe(true);
  });

  it('la pantalla usa el TTL, cuenta intentos y los reinicia al reenviar', () => {
    const src = readFileSync(
      join(__dirname, '../screens/auth/ResetPasswordScreen.tsx'),
      'utf8',
    );
    expect(src).toContain('RECOVERY_OTP_TTL_MS');
    expect(src).toContain('isRecoveryOtpLocked(failedOtpAttempts)');
    expect(src).toContain("result.code === 'otp_rejected'");
    expect(src).toContain('setFailedOtpAttempts(0)');
  });
});
