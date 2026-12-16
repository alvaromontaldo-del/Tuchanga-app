import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildPriceCardModel,
  parsePricingBreakdown,
  pricingFromStoredAmounts,
  PRICE_CARD_COPY,
} from './pricingDisplay';

/** Respuesta real de get_quote_pricing para el caso de la captura (11.111 con 70% OFF). */
const capturaConDescuento = {
  amount: 11111,
  provider_amount: 11111,
  base_service_fee: 5000,
  final_service_fee: 1500,
  original_total: 16111,
  discounted_total: 12611,
  applied_discount: { badge_text: '70% OFF lanzamiento', percentage: 70, amount: 3500 },
};

describe('pricingDisplay (Tarifas y Descuentos)', () => {
  it('parsea el desglose del servidor con descuento', () => {
    const p = parsePricingBreakdown(capturaConDescuento)!;
    expect(p.providerAmount).toBe(11111);
    expect(p.baseServiceFee).toBe(5000);
    expect(p.finalServiceFee).toBe(1500);
    expect(p.originalTotal).toBe(16111);
    expect(p.discountedTotal).toBe(12611);
    expect(p.discount).toEqual({ percentage: 70, amount: 3500, badgeText: '70% OFF lanzamiento' });
  });

  it('la tarjeta muestra total y costo tachados y el badge verde', () => {
    const m = buildPriceCardModel(parsePricingBreakdown(capturaConDescuento)!);
    expect(m.totalLabel).toBe('Precio total');
    expect(m.total).toBe('$12.611');
    expect(m.totalStruck).toBe('$16.111');
    expect(m.payNow).toBe('$1.500');
    expect(m.payNowStruck).toBe('$5.000');
    expect(m.payLater).toBe('$11.111');
    expect(m.payLaterLabel).toBe('Pagás al profesional al finalizar');
    expect(m.badge).toBe('70% OFF lanzamiento');
    expect(m.accessibilityLabel).toContain('antes $16.111');
  });

  it('sin descuento no hay tachados ni badge', () => {
    const p = parsePricingBreakdown({ ...capturaConDescuento, final_service_fee: 5000, discounted_total: 16111, applied_discount: null })!;
    const m = buildPriceCardModel(p);
    expect(p.discount).toBeNull();
    expect(m.total).toBe('$16.111');
    expect(m.totalStruck).toBeNull();
    expect(m.payNowStruck).toBeNull();
    expect(m.badge).toBeNull();
  });

  it('un descuento que no baja el costo se ignora', () => {
    const p = parsePricingBreakdown({ ...capturaConDescuento, final_service_fee: 5000 })!;
    expect(p.discount).toBeNull();
  });

  it('materiales: se paga al comercio al retirar y el texto del ⓘ es de materiales', () => {
    const m = buildPriceCardModel(parsePricingBreakdown(capturaConDescuento)!, 'MATERIALS');
    expect(m.payLaterLabel).toBe('Pagás al comercio al retirar');
    expect(m.infoBody).toBe(PRICE_CARD_COPY.infoBodyMaterials);
  });

  it('respuesta vacía o inválida → null', () => {
    expect(parsePricingBreakdown(null)).toBeNull();
    expect(parsePricingBreakdown('x')).toBeNull();
    expect(parsePricingBreakdown({})).toBeNull();
  });

  it('montos guardados: nunca inventa descuento', () => {
    const p = pricingFromStoredAmounts(12611, 11111);
    expect(p.finalServiceFee).toBe(1500);
    expect(p.discount).toBeNull();
  });

  it('la app ya no tiene tramos, pisos ni topes', () => {
    const files = [
      'src/utils/pricingDisplay.ts',
      'src/services/pricingSupabase.ts',
      'src/services/contratacionesSupabase.ts',
      'src/services/quotesSupabase.ts',
      'src/screens/client/MaterialOrderSummaryScreen.tsx',
      'src/components/pricing/ClientPriceCard.tsx',
    ];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/23_?000|rateNumerator|0\.10\b|floorArs|capArs/);
    }
  });

  it('el profesional no ve la tarjeta del cliente', () => {
    const money = readFileSync('src/components/jobs/QuoteMoneySummary.tsx', 'utf8');
    const i = money.indexOf("props.variant === 'worker'");
    expect(i).toBeGreaterThan(-1);
    const worker = money.slice(i, money.indexOf('\n  }\n', i));
    expect(worker).toContain('Monto a cobrar');
    expect(worker).not.toContain('ClientPriceCard');
    expect(worker).not.toContain('Precio total');
  });

  it('el botón del cliente dice Confirmar turno y existe Ver servicio', () => {
    const chat = readFileSync('src/screens/chat/ChatScreen.tsx', 'utf8');
    expect(chat).toContain("'Confirmar turno'");
    expect(chat).toContain('>Ver servicio<');
  });
});
