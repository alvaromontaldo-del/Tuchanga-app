import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { availableSessionRoles } from './sessionRoleSwitch';
import { commerceEntryState, COMMERCE_REGISTER_ROW_COPY } from './commerceEntry';

const read = (p: string) => readFileSync(`src/${p.replace(/^\.\.\//, '')}`, 'utf8');

describe('#188 cliente → registrar comercio desde el Perfil', () => {
  it('solo cliente (sin locales) puede registrar un comercio', () => {
    expect(commerceEntryState([])).toBe('register');
  });

  it('con alta pendiente muestra el estado y no abre un alta nueva', () => {
    expect(commerceEntryState([{ status: 'pending_approval' }])).toBe('pending');
  });

  it('con alta rechazada puede reenviarla', () => {
    expect(commerceEntryState([{ status: 'rejected' }])).toBe('resubmit');
    expect(commerceEntryState([{ status: 'rejected' }, { status: 'rejected' }])).toBe('resubmit');
  });

  it('con comercio habilitado entra al módulo, nunca a registrar otro', () => {
    for (const status of ['trial', 'active', 'unpaid', 'paused']) {
      expect(commerceEntryState([{ status }])).toBe('enabled');
    }
    expect(commerceEntryState([{ status: 'rejected' }, { status: 'trial' }])).toBe('enabled');
  });

  it('los estados habilitados coinciden con los del shell comercio', () => {
    const ctx = read('../context/CommerceShellContext.tsx');
    const block = ctx.match(/COMMERCE_SHELL_STATUSES = new Set\(\[([\s\S]*?)\]\)/)?.[1] ?? '';
    const statuses = [...block.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(statuses.length).toBeGreaterThan(0);
    for (const status of statuses) {
      expect(commerceEntryState([{ status }])).toBe('enabled');
    }
  });

  it('registrar no cambia los roles disponibles hasta que el admin aprueba', () => {
    // pending_approval no habilita comercio en el selector de roles.
    const enabled = commerceEntryState([{ status: 'pending_approval' }]) === 'enabled';
    expect(availableSessionRoles({ hasEnabledCommerce: enabled, isProfessional: false })).toEqual([
      'client',
    ]);
  });

  it('textos: sin mostrar números de días que el admin puede cambiar', () => {
    expect(COMMERCE_REGISTER_ROW_COPY.register.title).toMatch(/comercio/i);
    expect(COMMERCE_REGISTER_ROW_COPY.resubmit.title).toMatch(/comercio/i);
  });

  it('el Perfil ofrece Profesional y Comercio para un cliente, cada uno con su camino de siempre', () => {
    const src = read('../screens/account/MyAccountScreen.tsx');
    expect(src).toContain("navigation.navigate('WorkerABM')");
    expect(src).toContain("navigation.navigate('RegisterStore')");
    expect(src).toContain('commerceEntryState(');
  });

  it('RegisterStore existe en el stack del Perfil y en el de Comercio con la misma pantalla', () => {
    expect(read('../navigation/AccountStack.tsx')).toMatch(
      /name="RegisterStore"[\s\S]*?component=\{RegisterStoreScreen\}/,
    );
    expect(read('../navigation/CommerceStack.tsx')).toMatch(
      /name="RegisterStore"[\s\S]*?component=\{RegisterStoreScreen\}/,
    );
  });

  it('el alta sigue en pending_approval sin fecha de prueba (la fija el admin al aprobar)', () => {
    const src = read('../services/storeRegistrationSupabase.ts');
    expect(src).toContain("status: 'pending_approval'");
    expect(src).toContain('trial_ends_at: null');
  });
});
