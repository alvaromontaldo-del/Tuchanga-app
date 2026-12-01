import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * #221: con el chat bloqueado a la espera de reseña, el trabajador no tiene
 * ningún botón de acción y el cliente solo «Dejar reseña».
 * Guardas de código: si alguien saca un candado, falla acá.
 */

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');
const chat = read('src/screens/chat/ChatScreen.tsx');
const detalle = read('src/screens/servicios/DetalleServicioScreen.tsx');
const sql = read('supabase/20261126_card_221_chat_bloqueado_botones.sql');

describe('#221 ChatScreen con chat bloqueado', () => {
  it('Aceptar/Rechazar presupuesto del cliente no se muestran bloqueado', () => {
    expect(chat).toContain("participants?.myRole === 'cliente' && q.status === 'pending' && !chatWriteLocked");
  });

  it('Editar y Recotizar del trabajador siguen bloqueados', () => {
    expect(chat).toContain("participants?.myRole === 'trabajador' && q.status === 'pending' && !chatWriteLocked");
    expect(chat).toMatch(/latestQuoteAny\?\.id === q\.id &&\s*!chatWriteLocked/);
  });

  it('Ver servicio y Ver cotizaciones de materiales se ocultan bloqueado', () => {
    expect(chat).toContain("q.status !== 'rejected' && !chatWriteLocked");
    expect(chat).toContain('requestId && !chatWriteLocked');
  });

  it('las barras de acción (pagar, agenda, conformidad, saldo, finalizar) no se montan bloqueado', () => {
    const bars = chat.slice(chat.indexOf('const chatActionBars = useMemo'));
    const lockedGate = bars.indexOf('{chatWriteLocked ? null : (');
    const review = bars.indexOf('showReviewForm && job');
    expect(lockedGate).toBeGreaterThan(0);
    expect(review).toBeGreaterThan(lockedGate);
    for (const flag of [
      'showPay && job',
      'showClientAgendaBar && job',
      'showClientSaldoPagadoBar && job',
      'showWorkerSaldoRecibidoBar && job',
      'showWorkerJobBar && job',
      'showClientConformidadBar && job',
      'showWorkerDisputaBar && job',
    ]) {
      const at = bars.indexOf(flag);
      expect(at, flag).toBeGreaterThan(lockedGate);
      expect(at, flag).toBeLessThan(review);
    }
  });

  it('«Dejar reseña» del cliente NO queda dentro del bloqueo', () => {
    const bars = chat.slice(chat.indexOf('const chatActionBars = useMemo'));
    const review = bars.indexOf("showReviewForm && job && participants?.myRole === 'cliente'");
    const closeFragment = bars.indexOf('</>\n        )}');
    expect(closeFragment).toBeGreaterThan(0);
    expect(review).toBeGreaterThan(closeFragment);
  });

  it('cotizar/materiales del encabezado, adjuntar, enviar y borrar chat siguen bloqueados', () => {
    expect(chat).toContain("participants?.myRole === 'trabajador' && !chatBlocked && !chatWriteLocked");
    expect(chat).toContain('const composerDisabled = chatBlocked || chatWriteLocked || blockStatusLoading;');
    expect(chat).toContain('{chatWriteLocked ? null : (\n              <Pressable\n                onPress={() => setConfirmDelete(true)}');
    expect(chat).toContain("participants?.myRole === 'cliente' && !chatWriteLocked ? (\n          <JobAddressBanner");
  });

  it('DetalleServicio: agenda del trabajador y precio del cliente bloqueados', () => {
    expect(detalle).toContain("myRole === 'trabajador' && showAgendaForm && !chatWriteLocked");
    expect(detalle).toContain("row.estado_trabajo === 'precio_cotizado' && !chatWriteLocked");
  });
});

describe('#221 SQL del servidor', () => {
  const guarded = [
    'aceptar_precio_cotizado',
    'rechazar_precio_cotizado',
    'aceptar_recotizacion',
    'rechazar_recotizacion',
    'aceptar_disponibilidad',
    'rechazar_disponibilidad',
    'rechazar_reagendar_visita',
    'aplicar_seña_con_credito',
    'aceptar_disponibilidad_opcion',
    'aceptar_reagendar_visita',
    'accept_material_quote',
    'reject_material_quote',
    'create_material_checkout',
  ];

  it('agrega el guard a cada RPC del cliente', () => {
    for (const fn of guarded) expect(sql, fn).toContain(`'${fn}'`);
  });

  it('los helpers no son ejecutables por anon ni authenticated', () => {
    for (const h of ['for_job', 'for_option', 'for_quote']) {
      const sig = `public.assert_chat_not_write_locked_${h}(uuid)`;
      expect(sql).toContain(`REVOKE EXECUTE ON FUNCTION ${sig} FROM anon;`);
      expect(sql).toContain(`REVOKE EXECUTE ON FUNCTION ${sig} FROM authenticated;`);
    }
  });

  it('nunca da EXECUTE a anon', () => {
    expect(sql).not.toMatch(/GRANT\s+EXECUTE[^;]*TO\s+anon/i);
    expect(sql).not.toMatch(/GRANT\s+ALL[^;]*TO\s+anon/i);
  });

  it('no toca lo que cierra o reabre el chat', () => {
    for (const fn of [
      'trabajador_finalizar_trabajo',
      'cliente_responder_conformidad',
      'iniciar_reclamo_garantia',
      'trabajador_marcar_trabajo_reparado',
    ]) {
      expect(sql).not.toContain(`('${fn}'`);
    }
  });
});
