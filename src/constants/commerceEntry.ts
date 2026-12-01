/**
 * #188 — Entrada «Registrar mi comercio» desde el Perfil de un usuario que ya existe
 * (por ejemplo, solo cliente). Reutiliza el alta de siempre (`RegisterStore`):
 * nombre, rubros, dirección con buscador y mapa. Queda en revisión y la prueba gratis
 * empieza cuando el admin lo aprueba (lo decide la base, no la app).
 */
export type CommerceEntryState =
  /** No tiene ningún comercio: puede registrar uno. */
  | 'register'
  /** Tenía un alta rechazada: puede reenviarla. */
  | 'resubmit'
  /** Alta enviada, esperando al equipo: se muestra el estado, no un alta nueva. */
  | 'pending'
  /** Comercio habilitado (prueba, activo, suspendido o pausado): se entra al módulo. */
  | 'enabled';

/** Mismos estados que habilitan el shell comercio (`COMMERCE_SHELL_STATUSES`). */
const ENABLED_STATUSES = new Set(['trial', 'active', 'unpaid', 'paused']);

export function commerceEntryState(
  stores: readonly { status: string }[],
): CommerceEntryState {
  if (stores.some((s) => ENABLED_STATUSES.has(s.status))) return 'enabled';
  if (stores.some((s) => s.status === 'pending_approval')) return 'pending';
  if (stores.length > 0 && stores.every((s) => s.status === 'rejected')) return 'resubmit';
  return 'register';
}

export const COMMERCE_REGISTER_ROW_COPY: Record<
  'register' | 'resubmit',
  { title: string; subtitle: string }
> = {
  register: {
    title: 'Registrar mi comercio',
    subtitle: 'Vendé materiales a profesionales. Empieza con prueba gratis cuando lo aprobemos',
  },
  resubmit: {
    title: 'Reenviar mi comercio',
    subtitle: 'Tu alta anterior fue rechazada: corregí los datos y volvé a enviarla',
  },
};
