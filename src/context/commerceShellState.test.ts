import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  canFetchMyStores,
  isCommerceShell,
  shouldDemotePendingCommerceRole,
} from './commerceShellState';

const authed = {
  isAuthed: true,
  roleHydrated: true,
  sessionRole: 'commerce' as const,
  commerceIntent: true,
  hasApprovedStore: false,
  hasPendingStore: false,
};

describe('isCommerceShell', () => {
  it('es false si solo hay comercios pendientes aunque el rol sea commerce', () => {
    expect(
      isCommerceShell({
        ...authed,
        hasPendingStore: true,
      }),
    ).toBe(false);
  });

  it('es true si hay un comercio aprobado y el rol es commerce', () => {
    expect(
      isCommerceShell({
        ...authed,
        hasApprovedStore: true,
      }),
    ).toBe(true);
  });

  it('sigue en el módulo si hay un comercio aprobado junto con otro pendiente', () => {
    expect(
      isCommerceShell({
        ...authed,
        hasApprovedStore: true,
        hasPendingStore: true,
      }),
    ).toBe(true);
  });

  it('permite el alta cuando el rol es commerce y todavía no hay comercios', () => {
    expect(isCommerceShell(authed)).toBe(true);
  });

  it('es false con rol profesional aunque el comercio esté aprobado', () => {
    expect(
      isCommerceShell({
        ...authed,
        sessionRole: 'professional',
        hasApprovedStore: true,
      }),
    ).toBe(false);
  });

  it('es false con rol cliente aunque el comercio esté aprobado', () => {
    expect(
      isCommerceShell({
        ...authed,
        sessionRole: 'client',
        hasApprovedStore: true,
      }),
    ).toBe(false);
  });

  it('no entra al módulo por intent si el único comercio está pendiente', () => {
    expect(
      isCommerceShell({
        ...authed,
        sessionRole: null,
        commerceIntent: true,
        hasPendingStore: true,
      }),
    ).toBe(false);
  });
});

describe('shouldDemotePendingCommerceRole', () => {
  it('pide pasar a cliente cuando el rol guardado es commerce y solo hay pendientes', () => {
    expect(
      shouldDemotePendingCommerceRole({
        sessionRole: 'commerce',
        hasApprovedStore: false,
        hasPendingStore: true,
      }),
    ).toBe(true);
  });

  it('no toca el rol si hay un comercio aprobado', () => {
    expect(
      shouldDemotePendingCommerceRole({
        sessionRole: 'commerce',
        hasApprovedStore: true,
        hasPendingStore: false,
      }),
    ).toBe(false);
  });
});

describe('lectura de comercios justo después de ingresar (#186)', () => {
  it('con el render viejo (sin sesión) y sin id nuevo no se puede leer', () => {
    expect(
      canFetchMyStores({ isAuthed: false, userId: undefined, supabaseConfigured: true }),
    ).toBe(false);
  });

  it('con el id del usuario recién ingresado se lee aunque el render sea el viejo', () => {
    expect(
      canFetchMyStores({
        isAuthed: false,
        userId: undefined,
        forUserId: 'u1',
        supabaseConfigured: true,
      }),
    ).toBe(true);
  });

  it('con sesión activa se lee sin id extra, y sin Supabase nunca', () => {
    expect(canFetchMyStores({ isAuthed: true, userId: 'u1', supabaseConfigured: true })).toBe(true);
    expect(
      canFetchMyStores({ isAuthed: true, userId: 'u1', forUserId: 'u1', supabaseConfigured: false }),
    ).toBe(false);
  });

  it('el login pide los comercios con el id nuevo y el contexto no usa una lista vieja', () => {
    const login = readFileSync('src/screens/auth/LoginScreen.tsx', 'utf8');
    expect(login).toContain('refreshCommerce(user.id)');
    const ctx = readFileSync('src/context/CommerceShellContext.tsx', 'utf8');
    expect(ctx).toContain('storesRef.current');
    expect(ctx).toContain('canFetchMyStores');
  });
});
