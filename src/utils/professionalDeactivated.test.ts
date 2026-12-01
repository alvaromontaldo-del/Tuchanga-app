import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AuthUser } from '../services/auth';
import { mergeAuthUserProfile } from './mergeAuthUserProfile';
import { canRestoreProfessionalProfile, isProfessionalDeactivated } from './professionalDeactivated';

const read = (rel: string) => readFileSync(resolve(__dirname, '../../', rel), 'utf8');

const worker = {
  coverageKm: 20,
  primaryTradeName: 'Plomero',
  trades: [{ id: 't1', name: 'Plomero', details: 'x', isPrimary: true }],
};

describe('baja profesional: estado', () => {
  it('solo deactivated es baja; la baja propia se restaura, la de admin no', () => {
    expect(isProfessionalDeactivated({ professionalStatus: 'deactivated' })).toBe(true);
    expect(isProfessionalDeactivated({ professionalStatus: 'accepted' })).toBe(false);
    expect(isProfessionalDeactivated({ professionalStatus: 'pending' })).toBe(false);
    expect(isProfessionalDeactivated({})).toBe(false);
    expect(isProfessionalDeactivated(null)).toBe(false);
    expect(
      canRestoreProfessionalProfile({ professionalStatus: 'deactivated', professionalRestoreAllowed: true }),
    ).toBe(true);
    expect(
      canRestoreProfessionalProfile({ professionalStatus: 'deactivated', professionalRestoreAllowed: false }),
    ).toBe(false);
    expect(canRestoreProfessionalProfile({ professionalStatus: 'accepted' })).toBe(false);
  });
});

describe('baja profesional: merge del usuario', () => {
  const ctx: AuthUser = {
    id: 'u1',
    email: 'a@b.c',
    professionalDescription: 'Hago de todo',
    worker,
    professionalStatus: 'accepted',
  };

  it('con baja confirmada por el servidor no arrastra worker ni descripción viejos', () => {
    const merged = mergeAuthUserProfile(ctx, {
      id: 'u1',
      email: 'a@b.c',
      professionalStatus: 'deactivated',
      professionalRestoreAllowed: true,
    });
    expect(merged?.worker).toBeUndefined();
    expect(merged?.professionalDescription).toBeUndefined();
    expect(merged?.professionalStatus).toBe('deactivated');
    expect(merged?.professionalRestoreAllowed).toBe(true);
  });

  it('si el RPC de estado falló (sin estado) no pisa lo que ya había', () => {
    const merged = mergeAuthUserProfile(ctx, { id: 'u1', email: 'a@b.c' });
    expect(merged?.worker).toEqual(worker);
    expect(merged?.professionalStatus).toBe('accepted');
  });

  it('al restaurar, el estado vuelve a none y sale de la baja', () => {
    const baja = mergeAuthUserProfile(ctx, {
      id: 'u1',
      email: 'a@b.c',
      professionalStatus: 'deactivated',
      professionalRestoreAllowed: true,
    })!;
    const restaurado = mergeAuthUserProfile(baja, {
      id: 'u1',
      email: 'a@b.c',
      professionalStatus: 'none',
      professionalRestoreAllowed: false,
    });
    expect(isProfessionalDeactivated(restaurado)).toBe(false);
    expect(restaurado?.worker).toBeUndefined();
    expect(restaurado?.professionalDescription).toBeUndefined();
  });
});

describe('baja profesional: la app muestra solo vista de cliente', () => {
  const userMode = read('src/context/UserModeContext.tsx');
  const workerCtx = read('src/context/WorkerProfileContext.tsx');
  const account = read('src/screens/account/MyAccountScreen.tsx');
  const abm = read('src/screens/account/WorkerABMScreen.tsx');
  const tabBar = read('src/navigation/MainTabBar.tsx');
  const supa = read('src/services/supabaseUser.ts');

  it('isWorker es false con baja: sin Publicar ni Agenda (MainTabBar usa isWorker)', () => {
    expect(userMode).toContain('if (isProfessionalDeactivated(user)) return false;');
    expect(tabBar).toContain("if (!isAuthed || !isWorker) return null;");
    expect(workerCtx).toContain('Boolean(workerProfile) && !professionalDeactivated');
  });

  it('Perfil: con baja no hay Mis publicaciones / Mis trabajos / Editar perfil, sí Restaurar', () => {
    const at = account.indexOf('professionalDeactivated ? (');
    expect(at).toBeGreaterThan(0);
    const restoreRow = account.slice(at, account.indexOf(') : !isWorkerRegisteredAnywhere'));
    expect(restoreRow).toContain('Restaurar perfil profesional');
    expect(restoreRow).not.toContain('Mis publicaciones');
    expect(restoreRow).not.toContain('MyWorkOrders');
    expect(restoreRow).not.toContain('Editar perfil profesional');
    expect(account).toContain('!professionalDeactivated && (isWorkerRegistered || Boolean(isWorker))');
    // El módulo comercio no depende del estado profesional.
    expect(account).toContain('hasCommerceStore || hasPendingCommerceStore');
  });

  it('WorkerABM: con baja muestra el panel de restaurar en lugar del formulario', () => {
    expect(abm).toContain('if (deactivated) {');
    expect(abm).toContain('<ProfessionalRestorePanel');
    expect(abm.indexOf('if (deactivated) {')).toBeLessThan(abm.indexOf("{workerProfile ? 'Perfil profesional' : 'Ofrecer mis servicios'}"));
    expect(abm).toContain('restoreProfessionalProfileInSupabase()');
  });

  it('el perfil restaurado pasa por jobs → pending, no queda aceptado', () => {
    expect(supa).toContain("sb.rpc('restore_professional_profile')");
    expect(supa).not.toMatch(/professional_status:\s*'accepted'/);
  });
});

describe('baja profesional: SQL', () => {
  const sql = read('supabase/20261201_card_baja_prof_vista_cliente.sql');

  it('restaurar es solo para baja propia y arranca de cero', () => {
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.restore_professional_profile()');
    expect(sql).toContain("IF v_status IS DISTINCT FROM 'deactivated' THEN");
    expect(sql).toContain("IF v_by = 'admin' OR v_origin = 'admin' THEN");
    expect(sql).toContain("professional_status = 'none'");
    expect(sql).toContain('professional_reviewed_at = NULL');
    expect(sql).toContain('professional_jobs_backup = NULL');
    expect(sql).not.toContain("professional_status = 'accepted'");
    expect(sql).not.toMatch(/(UPDATE|DELETE FROM|INSERT INTO)\s+public\.account_bajas/);
    expect(sql).not.toContain('DELETE FROM public.stores');
  });

  it('anon no recibe EXECUTE', () => {
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.get_my_professional_status() FROM PUBLIC, anon;');
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.restore_professional_profile() FROM PUBLIC, anon;');
    expect(sql).not.toMatch(/GRANT EXECUTE[^;]*\banon\b/i);
  });

  it('un profesional dado de baja no recibe consultas, sin romper worker_on_leave', () => {
    expect(sql).toContain("pd.professional_status = 'deactivated'");
    expect(sql).toContain("RAISE EXCEPTION 'worker_unavailable' USING ERRCODE = 'P0001';");
    expect(sql).toContain("RAISE EXCEPTION 'worker_on_leave' USING ERRCODE = 'P0001';");
    expect(sql).toContain("RAISE EXCEPTION 'user_blocked' USING ERRCODE = 'P0001';");
  });
});
