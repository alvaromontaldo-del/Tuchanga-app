/** Tipo de transacción del módulo «Tarifas y Descuentos». */
export type PricingKind = 'SERVICE' | 'MATERIALS';

export type AppliedDiscount = {
  /** Porcentaje sobre el costo de servicio (p. ej. 70). */
  percentage: number;
  /** Pesos descontados del costo de servicio. */
  amount: number;
  /** Texto del badge verde (p. ej. «70% OFF lanzamiento»). */
  badgeText: string;
};

/**
 * Desglose que ve SOLO el cliente. Sale del servidor (snapshot de la transacción
 * o preview de `calculate_service_fee`); la app no calcula costos.
 */
export type PricingBreakdown = {
  /** Lo que cobra el profesional o el comercio. No cambia con el descuento. */
  providerAmount: number;
  /** Costo de servicio YaChanga antes del descuento. */
  baseServiceFee: number;
  /** Costo de servicio que se paga por la app (lo que cobra Mercado Pago). */
  finalServiceFee: number;
  /** Total sin descuento. */
  originalTotal: number;
  /** Total con descuento (igual a originalTotal si no hay descuento). */
  discountedTotal: number;
  discount: AppliedDiscount | null;
};
