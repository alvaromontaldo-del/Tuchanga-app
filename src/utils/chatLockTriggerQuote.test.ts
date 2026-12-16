import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mapMaterialRequestSendError } from './chatErrors';

const sql = readFileSync(
  resolve(process.cwd(), 'supabase/20261216_fix_chat_lock_trigger_cotizar_materiales.sql'),
  'utf8',
);

describe('trigger de bloqueo del chat: cotizar y lista de materiales', () => {
  it('solo lee NEW.type cuando la fila es de messages', () => {
    // contrataciones y material_requests no tienen columna "type":
    // leer NEW.type ahí daba «record "new" has no field "type"» y no se podía cotizar.
    const code = sql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    expect(code).not.toMatch(/TG_TABLE_NAME = 'messages' AND/);
    const nested = code.indexOf("IF TG_TABLE_NAME = 'messages' THEN");
    expect(nested).toBeGreaterThan(-1);
    expect(code.indexOf("coalesce(NEW.type, 'text') = 'system'")).toBeGreaterThan(nested);
  });

  it('mantiene el bloqueo del chat y los avisos de sistema', () => {
    expect(sql).toContain("RAISE EXCEPTION 'chat_bloqueado'");
    expect(sql).toContain('public.conversation_should_write_lock(NEW.conversation_id)');
    expect(sql).toContain('SECURITY DEFINER');
    expect(sql).toContain("SET search_path TO 'public'");
  });

  it('anon y authenticated no reciben EXECUTE', () => {
    expect(sql).toContain(
      'REVOKE ALL ON FUNCTION public.reject_write_if_chat_locked() FROM PUBLIC, anon, authenticated;',
    );
    expect(sql).not.toMatch(/GRANT EXECUTE[^;]*\b(anon|authenticated)\b/);
  });
});

describe('mensaje de error al enviar la lista de materiales', () => {
  it('muestra el motivo de un error de Supabase (objeto plano)', () => {
    expect(mapMaterialRequestSendError({ message: 'record "new" has no field "type"' })).toBe(
      'record "new" has no field "type"',
    );
  });

  it('traduce chat bloqueado y usa el genérico si no hay mensaje', () => {
    expect(mapMaterialRequestSendError({ message: 'chat_bloqueado' })).toContain('bloqueado');
    expect(mapMaterialRequestSendError({})).toBe('No se pudo enviar la solicitud.');
  });
});
