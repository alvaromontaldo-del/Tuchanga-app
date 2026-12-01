import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RECOVERY_MAX_OTP_ATTEMPTS,
  RECOVERY_OTP_TTL_MS,
  RECOVERY_OTP_TTL_SEC,
  RECOVERY_RESEND_COOLDOWN_MS,
  formatRecoveryOtpCountdown,
  isRecoveryOtpLocked,
} from './passwordRecovery';

describe('recuperar contraseña (#183)', () => {
  it('el código dura 1 hora (3600 s, igual que Email OTP Expiration del dashboard)', () => {
    expect(RECOVERY_OTP_TTL_SEC).toBe(3600);
    expect(RECOVERY_OTP_TTL_MS).toBe(60 * 60 * 1000);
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

  it('el contador arranca en 60:00 y no muestra 5:00', () => {
    expect(formatRecoveryOtpCountdown(RECOVERY_OTP_TTL_SEC)).toBe('60:00');
    expect(formatRecoveryOtpCountdown(RECOVERY_OTP_TTL_SEC)).not.toBe('5:00');
    expect(formatRecoveryOtpCountdown(3599)).toBe('59:59');
    expect(formatRecoveryOtpCountdown(0)).toBe('0:00');
  });

  it('la pantalla usa el TTL, cuenta intentos y los reinicia al reenviar', () => {
    const src = readFileSync(
      join(__dirname, '../screens/auth/ResetPasswordScreen.tsx'),
      'utf8',
    );
    expect(src).toContain('RECOVERY_OTP_TTL_MS');
    expect(src).toContain('formatRecoveryOtpCountdown(otpRemainingSec)');
    expect(src).toContain('Código válido por');
    expect(src).not.toContain('5:00');
    expect(src).not.toMatch(/5 minutos/);
    expect(src).toContain('isRecoveryOtpLocked(failedOtpAttempts)');
    expect(src).toContain("result.code === 'otp_rejected'");
    expect(src).toContain('setFailedOtpAttempts(0)');
  });
});
