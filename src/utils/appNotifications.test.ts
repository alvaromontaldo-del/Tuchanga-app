import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  APP_NOTIFICATION_CATALOG,
  APP_NOTIFICATION_FORBIDDEN_KEYS,
  APP_NOTIFICATION_INBOX_TYPES,
  audiencesForAppNotifications,
  isAdminInboxType,
  isOfficialStorePushKind,
  parseAppNotificationRow,
} from './appNotifications';

describe('avisos de YaChanga (#218)', () => {
  it('en el inicio junta cliente y profesional; en comercio solo comercio', () => {
    expect(audiencesForAppNotifications({ isCommerceShell: false })).toEqual([
      'cliente',
      'profesional',
    ]);
    expect(audiencesForAppNotifications({ isCommerceShell: true })).toEqual(['comercio']);
  });

  it('reconoce los avisos oficiales del comercio y no el tablero de pedidos', () => {
    expect(isOfficialStorePushKind('store_approved')).toBe(true);
    expect(isOfficialStorePushKind('store_trial_notice_10')).toBe(true);
    expect(isOfficialStorePushKind('store_board')).toBe(false);
    expect(isOfficialStorePushKind('nueva_solicitud')).toBe(false);
  });

  it('en la campanita entran acciones del admin y la prueba de 20/10 días, no el chat', () => {
    expect([...APP_NOTIFICATION_INBOX_TYPES].sort()).toEqual(
      [
        'antecedentes_aprobados',
        'antecedentes_rechazados',
        'matricula_aprobada',
        'matricula_fotos_rechazadas',
        'matricula_rechazada',
        'professional_aprobado',
        'professional_desactivado',
        'professional_rechazado',
        'store_approved',
        'store_rejected',
        'store_trial_notice_10',
        'store_trial_notice_20',
      ].sort(),
    );
    expect(isAdminInboxType('store_approved')).toBe(true);
    expect(isAdminInboxType('store_rejected')).toBe(true);
    expect(isAdminInboxType('store_trial_notice_10')).toBe(true);
    expect(isAdminInboxType('store_trial_notice_20')).toBe(true);
    expect(isAdminInboxType('professional_aprobado')).toBe(true);
    expect(isAdminInboxType('professional_rechazado')).toBe(true);
    expect(isAdminInboxType('professional_desactivado')).toBe(true);
    expect(isAdminInboxType('matricula_aprobada')).toBe(true);
    expect(isAdminInboxType('matricula_rechazada')).toBe(true);
    expect(isAdminInboxType('matricula_fotos_rechazadas')).toBe(true);
    expect(isAdminInboxType('antecedentes_aprobados')).toBe(true);
    expect(isAdminInboxType('antecedentes_rechazados')).toBe(true);
    expect(isAdminInboxType('chat_message')).toBe(false);
    expect(isAdminInboxType('quote_or_review')).toBe(false);
    expect(isAdminInboxType('store_board')).toBe(false);
    expect(isAdminInboxType('payment_or_pin')).toBe(false);
  });

  it('parsea una fila sin exponer apellido, pin ni saldo', () => {
    const row = parseAppNotificationRow({
      id: '11111111-1111-4111-8111-111111111111',
      audience: 'profesional',
      type: 'professional_aprobado',
      title: 'Perfil profesional aprobado',
      body: 'Tu perfil profesional ya está visible en YaChanga. Ya podés recibir consultas.',
      data: { kind: 'professional_aprobado' },
      store_id: null,
      read_at: null,
      created_at: '2026-11-12T21:00:00.000Z',
    });
    expect(row?.title).toBe('Perfil profesional aprobado');
    for (const key of APP_NOTIFICATION_FORBIDDEN_KEYS) {
      expect(row).not.toHaveProperty(key);
      expect(JSON.stringify(row)).not.toMatch(new RegExp(key, 'i'));
    }
  });

  it('el catálogo declara qué entra al inbox y deja afuera chat, tablero y PIN', () => {
    const inbox = APP_NOTIFICATION_CATALOG.filter((item) => item.inInbox).map((item) => item.type);
    expect(inbox.sort()).toEqual([...APP_NOTIFICATION_INBOX_TYPES].sort());
    const excluded = APP_NOTIFICATION_CATALOG.filter((item) => !item.inInbox).map((item) => item.type);
    expect(excluded).toEqual(
      expect.arrayContaining([
        'chat_message',
        'quote_or_review',
        'store_board',
        'payment_or_pin',
      ]),
    );
    expect(excluded).not.toEqual(expect.arrayContaining(['store_trial_notice_10', 'store_trial_notice_20']));
  });

  it('la pantalla de la campanita es de solo lectura: no navega ni ejecuta acciones al tocar', () => {
    const src = readFileSync(
      join(__dirname, '../screens/notifications/AppNotificationsScreen.tsx'),
      'utf8',
    );
    expect(src).toContain('markAllRead');
    expect(src).not.toContain('routeForAppNotification');
    expect(src).not.toContain('navigationRef');
    expect(src).not.toContain('openNotificationTarget');
    expect(src).not.toMatch(/onPress\s*=/);
    expect(src).not.toContain('WorkerABM');
  });
});
