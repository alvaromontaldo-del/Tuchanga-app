import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  resolve(__dirname, '../../supabase/20261201_card_aviso_datos_personales.sql'),
  'utf8',
);

describe('aviso al admin por cambio de datos personales (SQL)', () => {
  it('crea la tabla de avisos con RLS y sin acceso directo para anon/authenticated', () => {
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.profile_change_alerts/);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(
      /REVOKE ALL ON TABLE public\.profile_change_alerts FROM PUBLIC, anon, authenticated/,
    );
    expect(sql).not.toMatch(/GRANT[^;]*ON TABLE public\.profile_change_alerts[^;]*TO[^;]*(anon|authenticated)/i);
  });

  it('el trigger vigila nombre, apellido y teléfono y solo avisa si cambia el propio usuario', () => {
    expect(sql).toMatch(/AFTER UPDATE OF nombre, apellido, telefono ON public\.profiles/);
    expect(sql).toMatch(/auth\.uid\(\) IS DISTINCT FROM NEW\.id/);
    expect(sql).toMatch(/v_old <> ''/);
  });

  it('un fallo del aviso nunca impide guardar el perfil', () => {
    expect(sql).toMatch(/EXCEPTION WHEN OTHERS THEN[\s\S]*RETURN NEW;/);
  });

  it('las funciones de admin exigen rol admin y anon nunca recibe EXECUTE', () => {
    expect(sql.match(/PERFORM public\._admin_require\(\)|:= public\._admin_require\(\)/g)?.length).toBe(2);
    expect(sql).not.toMatch(/GRANT EXECUTE[^;]*TO[^;]*\banon\b/i);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.trg_profiles_alert_personal_data\(\) FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.admin_list_profile_change_alerts\(boolean, integer, integer\) FROM PUBLIC, anon/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.admin_mark_profile_change_alerts_reviewed\(uuid\) FROM PUBLIC, anon/);
  });

  it('no recrea funciones existentes de perfil ni de búsqueda (solo objetos nuevos)', () => {
    const created = [...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)/g)].map((m) => m[1]);
    expect(created.sort()).toEqual([
      'admin_list_profile_change_alerts',
      'admin_mark_profile_change_alerts_reviewed',
      'trg_profiles_alert_personal_data',
    ]);
  });
});
