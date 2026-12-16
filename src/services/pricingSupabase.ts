import { isSupabaseConfigured } from '../config/supabase';
import { getSupabaseClient } from '../lib/supabase';
import type { PricingBreakdown, PricingKind } from '../types/pricing';
import { parsePricingBreakdown } from '../utils/pricingDisplay';

/**
 * Desglose del presupuesto para el CLIENTE (`get_quote_pricing`).
 * El servidor responde «forbidden» a cualquiera que no sea el cliente: el profesional nunca lo ve.
 */
export async function getQuotePricing(contratacionId: string): Promise<PricingBreakdown | null> {
  const id = contratacionId.trim();
  if (!id || !isSupabaseConfigured()) return null;
  const { data, error } = await getSupabaseClient().rpc('get_quote_pricing', { p_contratacion_id: id });
  if (error) return null;
  return parsePricingBreakdown(data);
}

/** Desglose del costo de servicio de materiales ya creado (checkout de la orden). */
export async function getMaterialCheckoutPricing(orderId: string): Promise<PricingBreakdown | null> {
  const id = orderId.trim();
  if (!id || !isSupabaseConfigured()) return null;
  const { data, error } = await getSupabaseClient().rpc('get_material_checkout_pricing', { p_order_id: id });
  if (error) return null;
  return parsePricingBreakdown(data);
}

/**
 * Preview del costo de servicio con el descuento que le toca al usuario logueado.
 * El cobro real lo fija el servidor al crear el checkout o la cotización.
 */
export async function getMyFeePreview(amount: number, kind: PricingKind): Promise<PricingBreakdown | null> {
  if (!Number.isFinite(amount) || amount <= 0 || !isSupabaseConfigured()) return null;
  const { data, error } = await getSupabaseClient().rpc('get_my_fee_preview', {
    p_amount: Math.ceil(amount),
    p_type: kind,
  });
  if (error) return null;
  return parsePricingBreakdown(data);
}

export const PRECIO_ACTUALIZADO_MSG =
  'El descuento de lanzamiento ya se usó en otro pedido. Actualizamos el costo de servicio: revisalo antes de pagar.';

/**
 * Antes de pagar (Mercado Pago o crédito): si el descuento de una sola vez ya se usó en otra
 * transacción, el servidor actualiza el monto y devuelve `changed: true`.
 * Si el RPC falla, no frena el pago: la edge function vuelve a revisar.
 */
export async function revalidarPrecioAntesDePagar(args: {
  contratacionId?: string;
  orderId?: string;
}): Promise<{ changed: boolean }> {
  if (!isSupabaseConfigured()) return { changed: false };
  const { data, error } = await getSupabaseClient().rpc('revalidar_precio_antes_de_pagar', {
    p_contratacion_id: args.contratacionId ?? null,
    p_order_id: args.orderId ?? null,
  });
  if (error) return { changed: false };
  return { changed: Boolean((data as { changed?: boolean } | null)?.changed) };
}
