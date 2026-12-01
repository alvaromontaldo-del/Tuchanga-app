/** Avisos oficiales de YaChanga (#218). No incluye chat ni pedidos operativos. */

export type AppNotificationAudience = 'cliente' | 'profesional' | 'comercio';

export type SessionRoleLike = 'client' | 'professional' | 'commerce' | string | null | undefined;

export type AppNotificationRow = {
  id: string;
  audience: AppNotificationAudience;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  storeId: string | null;
  readAt: string | null;
  createdAt: string;
};

/**
 * Tipos que se listan en la campanita: solo avisos originados por una acción
 * del admin (decisión 2026-12-01, con la corrección de que la prueba de 20 y 10
 * días también entra). El chat, las cotizaciones y el tablero de pedidos no
 * entran: ya se ven en Mensajes o en Pedidos.
 */
export const APP_NOTIFICATION_INBOX_TYPES = [
  'store_approved',
  'store_rejected',
  'store_trial_notice_10',
  'store_trial_notice_20',
  'professional_aprobado',
  'professional_rechazado',
  'professional_desactivado',
  'matricula_aprobada',
  'matricula_rechazada',
  'matricula_fotos_rechazadas',
  'antecedentes_aprobados',
  'antecedentes_rechazados',
] as const;

export type AppNotificationInboxType = (typeof APP_NOTIFICATION_INBOX_TYPES)[number];

export const APP_NOTIFICATION_CATALOG: {
  type: string;
  audience: AppNotificationAudience | 'varios';
  title: string;
  inInbox: boolean;
  notes: string;
}[] = [
  { type: 'store_approved', audience: 'comercio', title: 'Comercio aprobado', inInbox: true, notes: 'Acción del admin. Ya tenía push. Entra a la campanita (solo lectura).' },
  { type: 'store_rejected', audience: 'comercio', title: 'Comercio no aprobado', inInbox: true, notes: 'Acción del admin. Tiene push y entra a la campanita (solo lectura).' },
  { type: 'store_trial_notice_20', audience: 'comercio', title: 'Quedan 20 días de prueba', inInbox: true, notes: 'Aviso de la prueba del comercio (se considera aviso de admin). Ya tenía push. Entra a la campanita (solo lectura).' },
  { type: 'store_trial_notice_10', audience: 'comercio', title: 'Quedan 10 días de prueba (o menos)', inInbox: true, notes: 'Aviso de la prueba del comercio (se considera aviso de admin). Ya tenía push. Entra a la campanita (solo lectura).' },
  { type: 'professional_aprobado', audience: 'profesional', title: 'Perfil profesional aprobado', inInbox: true, notes: 'Acción del admin. Entra a la campanita (solo lectura). Todavía no tiene push.' },
  { type: 'professional_rechazado', audience: 'profesional', title: 'Perfil profesional no aprobado', inInbox: true, notes: 'Acción del admin. Entra a la campanita (solo lectura). El cuerpo lo arma el servidor con el motivo.' },
  { type: 'professional_desactivado', audience: 'profesional', title: 'Perfil profesional dado de baja', inInbox: true, notes: 'Solo si la baja la hace el admin, no el propio usuario. Entra a la campanita (solo lectura).' },
  { type: 'matricula_aprobada', audience: 'profesional', title: 'Matrícula verificada', inInbox: true, notes: 'Acción del admin. Entra a la campanita (solo lectura).' },
  { type: 'matricula_rechazada', audience: 'profesional', title: 'Matrícula rechazada', inInbox: true, notes: 'Acción del admin. El cuerpo usa el texto de #77. El push sigue aparte, no se reescribe.' },
  { type: 'matricula_fotos_rechazadas', audience: 'profesional', title: 'Fotos de la matrícula rechazadas', inInbox: true, notes: 'Acción del admin. El cuerpo usa el texto de #77. El push sigue aparte, no se reescribe.' },
  { type: 'antecedentes_aprobados', audience: 'profesional', title: 'Antecedentes verificados', inInbox: true, notes: 'Acción del admin. Entra a la campanita (solo lectura).' },
  { type: 'antecedentes_rechazados', audience: 'profesional', title: 'Antecedentes rechazados', inInbox: true, notes: 'Acción del admin. El cuerpo usa el texto de #77. El push sigue aparte, no se reescribe.' },
  { type: 'chat_message', audience: 'varios', title: 'Mensaje de chat', inInbox: false, notes: 'Sigue en la burbuja de Mensajes. No se duplica en la campanita.' },
  { type: 'quote_or_review', audience: 'varios', title: 'Cotización o reseña', inInbox: false, notes: 'Sigue en el chat. No se duplica en la campanita.' },
  { type: 'store_board', audience: 'comercio', title: 'Pedido de materiales (tablero)', inInbox: false, notes: 'Sigue en Pedidos y en la push del tablero.' },
  { type: 'payment_or_pin', audience: 'varios', title: 'Pago, seña o PIN de retiro', inInbox: false, notes: 'No se muestra el desglose de plata al profesional ni el PIN al comercio.' },
];

export function audiencesForAppNotifications(input: {
  isCommerceShell: boolean;
}): AppNotificationAudience[] {
  if (input.isCommerceShell) return ['comercio'];
  return ['cliente', 'profesional'];
}

export function isOfficialStorePushKind(kind: string | null | undefined): boolean {
  const k = String(kind ?? '').trim();
  return (
    k === 'store_approved' ||
    k === 'store_rejected' ||
    k === 'store_trial_notice_10' ||
    k === 'store_trial_notice_20'
  );
}

/** ¿Este tipo se lista en la campanita (solo acciones del admin)? */
export function isAdminInboxType(type: string | null | undefined): boolean {
  const t = String(type ?? '').trim();
  return (APP_NOTIFICATION_INBOX_TYPES as readonly string[]).includes(t);
}

export function parseAppNotificationRow(raw: unknown): AppNotificationRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === 'string' ? row.id : '';
  const audience = row.audience;
  const type = typeof row.type === 'string' ? row.type : '';
  const title = typeof row.title === 'string' ? row.title.trim() : '';
  const body = typeof row.body === 'string' ? row.body.trim() : '';
  const createdAt = typeof row.created_at === 'string' ? row.created_at : '';
  if (!id || !type || !title || !body || !createdAt) return null;
  if (audience !== 'cliente' && audience !== 'profesional' && audience !== 'comercio') return null;
  const data =
    row.data && typeof row.data === 'object' && !Array.isArray(row.data)
      ? (row.data as Record<string, unknown>)
      : {};
  return {
    id,
    audience,
    type,
    title,
    body,
    data,
    storeId: typeof row.store_id === 'string' ? row.store_id : null,
    readAt: typeof row.read_at === 'string' ? row.read_at : null,
    createdAt,
  };
}

/** El listado nunca debería traer datos sensibles; se usa en tests de regresión. */
export const APP_NOTIFICATION_FORBIDDEN_KEYS = ['apellido', 'pin', 'saldo', 'dni'] as const;
