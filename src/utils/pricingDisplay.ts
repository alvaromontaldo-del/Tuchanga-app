import type { AppliedDiscount, PricingBreakdown, PricingKind } from '../types/pricing';
import { formatMoneyCeilAr } from './formatMoney';

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function parseDiscount(raw: unknown): AppliedDiscount | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const amount = num(d.amount);
  if (amount <= 0) return null;
  const badge = typeof d.badge_text === 'string' ? d.badge_text.trim() : '';
  return {
    percentage: num(d.percentage),
    amount,
    badgeText: badge || `${Math.round(num(d.percentage))}% OFF`,
  };
}

/**
 * Lee la respuesta de `get_quote_pricing`, `get_material_checkout_pricing` o
 * `get_my_fee_preview` (snake_case del servidor) y la deja en camelCase.
 */
export function parsePricingBreakdown(raw: unknown): PricingBreakdown | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const finalFee = num(r.final_service_fee);
  const baseFee = num(r.base_service_fee) || finalFee;
  const provider = r.provider_amount != null ? num(r.provider_amount) : num(r.amount);
  const discount = parseDiscount(r.discount ?? r.applied_discount);
  const originalTotal = num(r.original_total) || provider + baseFee;
  const discountedTotal = num(r.discounted_total) || provider + finalFee;
  if (provider <= 0 && finalFee <= 0) return null;
  return {
    providerAmount: provider,
    baseServiceFee: baseFee,
    finalServiceFee: finalFee,
    originalTotal,
    discountedTotal,
    discount: discount && baseFee > finalFee ? discount : null,
  };
}

/**
 * Desglose sin descuento a partir de los montos guardados (precio final y lo del profesional).
 * Se usa mientras carga el desglose del servidor o si el RPC falla: nunca inventa un descuento.
 */
export function pricingFromStoredAmounts(finalTotal: number, providerAmount: number): PricingBreakdown {
  const total = Math.max(0, num(finalTotal));
  const provider = Math.max(0, num(providerAmount));
  const fee = Math.max(0, total - provider);
  return {
    providerAmount: provider,
    baseServiceFee: fee,
    finalServiceFee: fee,
    originalTotal: total,
    discountedTotal: total,
    discount: null,
  };
}

export const PRICE_CARD_COPY = {
  total: 'Precio total',
  payNow: 'Pagás ahora por la app',
  payNowHint: '(confirmación y servicio)',
  payLaterService: 'Pagás al profesional al finalizar',
  payLaterMaterials: 'Pagás al comercio al retirar',
  infoTitle: 'Qué pagás por la app',
  infoBody:
    'Es el costo de servicio YaChanga. Confirma tu turno, te da el PIN de verificación y cubre el soporte y la garantía de la plataforma. El resto se lo pagás directamente al profesional al terminar el trabajo.',
  infoBodyMaterials:
    'Es el costo de servicio YaChanga. Confirma tu pedido, te da el PIN para retirar y cubre el soporte de la plataforma. Los materiales se los pagás directamente al comercio.',
} as const;

export type PriceCardModel = {
  totalLabel: string;
  total: string;
  /** Total tachado; null si no hay descuento. */
  totalStruck: string | null;
  badge: string | null;
  payNowLabel: string;
  payNowHint: string;
  payNow: string;
  payNowStruck: string | null;
  payLaterLabel: string;
  payLater: string;
  infoBody: string;
  accessibilityLabel: string;
};

export function buildPriceCardModel(p: PricingBreakdown, kind: PricingKind = 'SERVICE'): PriceCardModel {
  const hasDiscount = Boolean(p.discount) && p.baseServiceFee > p.finalServiceFee;
  const total = formatMoneyCeilAr(p.discountedTotal);
  const payNow = formatMoneyCeilAr(p.finalServiceFee);
  const payLater = formatMoneyCeilAr(p.providerAmount);
  const payLaterLabel = kind === 'MATERIALS' ? PRICE_CARD_COPY.payLaterMaterials : PRICE_CARD_COPY.payLaterService;
  const totalStruck = hasDiscount ? formatMoneyCeilAr(p.originalTotal) : null;
  const payNowStruck = hasDiscount ? formatMoneyCeilAr(p.baseServiceFee) : null;
  const badge = hasDiscount ? p.discount!.badgeText : null;
  const a11y = [
    `${PRICE_CARD_COPY.total} ${total}${totalStruck ? `, antes ${totalStruck}` : ''}.`,
    badge ? `${badge}.` : '',
    `${PRICE_CARD_COPY.payNow} ${payNow}${payNowStruck ? `, antes ${payNowStruck}` : ''}.`,
    `${payLaterLabel} ${payLater}.`,
  ]
    .filter(Boolean)
    .join(' ');
  return {
    totalLabel: PRICE_CARD_COPY.total,
    total,
    totalStruck,
    badge,
    payNowLabel: PRICE_CARD_COPY.payNow,
    payNowHint: PRICE_CARD_COPY.payNowHint,
    payNow,
    payNowStruck,
    payLaterLabel,
    payLater,
    infoBody: kind === 'MATERIALS' ? PRICE_CARD_COPY.infoBodyMaterials : PRICE_CARD_COPY.infoBody,
    accessibilityLabel: a11y,
  };
}
