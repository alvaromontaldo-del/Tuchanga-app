import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  join(__dirname, '../../supabase/20261201_card_218_campanita_solo_admin.sql'),
  'utf8',
);

describe('SQL campanita solo admin (#218)', () => {
  it('reconstruye emit, listado, triggers de matrícula, antecedentes y perfil', () => {
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.emit_app_notification');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.list_my_app_notifications');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.count_unread_app_notifications');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.mark_all_app_notifications_read');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.trg_app_notifications_from_store_push');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.trg_app_notifications_professional_status');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.trg_app_notifications_matricula');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.trg_app_notifications_matricula_foto');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.trg_app_notifications_antecedentes');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.matricula_rechazo_inbox_body');
  });

  it('incluye acciones del admin y la prueba de 20/10 días, y deja afuera el chat', () => {
    for (const typ of [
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
    ]) {
      expect(sql).toContain(`'${typ}'`);
    }
    expect(sql).toContain('Chat, cotizaciones y tablero no entran');
    expect(sql).not.toContain("'chat_message'");
    expect(sql).not.toContain("'quote_or_review'");
  });

  it('usa los textos de rechazo de #77 (el siguiente motivo)', () => {
    expect(sql).toContain(
      'Algunas fotos de la verificación de la matrícula fueron rechazadas por el siguiente motivo: ',
    );
    expect(sql).toContain('Tu matricula fue rechazada por el siguiente motivo: ');
    expect(sql).toContain('antecedentes_rechazo_push_body');
  });

  it('no da EXECUTE a anon y no reescribe las funciones de push', () => {
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.emit_app_notification');
    expect(sql).toContain('FROM anon');
    expect(sql).toContain('No se debe dar EXECUTE a anon/PUBLIC');
    expect(sql).not.toMatch(/CREATE OR REPLACE FUNCTION public\.notify_/);
    expect(sql).not.toContain('invoke_vault_edge_webhook');
    expect(sql).not.toContain('find_or_create_conversation');
  });
});
