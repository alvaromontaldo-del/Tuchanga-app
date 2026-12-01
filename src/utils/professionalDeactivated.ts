import type { AuthUser } from '../services/auth';

type MaybeUser = Pick<AuthUser, 'professionalStatus' | 'professionalRestoreAllowed'> | null | undefined;

/**
 * Baja del perfil profesional (propia o de un admin): la cuenta se usa solo como cliente.
 * No toca el rol comercio, que es independiente.
 */
export function isProfessionalDeactivated(user: MaybeUser): boolean {
  return user?.professionalStatus === 'deactivated';
}

/** La baja propia se puede restaurar desde la app. La de un admin, no. */
export function canRestoreProfessionalProfile(user: MaybeUser): boolean {
  return isProfessionalDeactivated(user) && user?.professionalRestoreAllowed !== false;
}
