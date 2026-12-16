import { useCallback, useEffect, useState } from 'react';
import { getQuotePricing } from '../services/pricingSupabase';
import type { PricingBreakdown } from '../types/pricing';
import { pricingFromStoredAmounts } from '../utils/pricingDisplay';

/**
 * Desglose del presupuesto para el cliente. Mientras carga (o si falla) muestra los montos
 * guardados sin descuento; nunca calcula el costo en el teléfono.
 * `enabled` tiene que ser false para el profesional: no pide nada.
 */
export function useQuotePricing(
  contratacionId: string | null | undefined,
  fallback: { finalTotal: number; providerAmount: number },
  enabled: boolean,
  refreshKey?: unknown,
): { pricing: PricingBreakdown; reload: () => void } {
  const [remote, setRemote] = useState<PricingBreakdown | null>(null);
  const [tick, setTick] = useState(0);
  const id = (contratacionId ?? '').trim();

  useEffect(() => {
    let alive = true;
    if (!enabled || !id) {
      setRemote(null);
      return;
    }
    void getQuotePricing(id).then((p) => {
      if (alive) setRemote(p);
    });
    return () => {
      alive = false;
    };
  }, [id, enabled, tick, refreshKey]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return {
    pricing: remote ?? pricingFromStoredAmounts(fallback.finalTotal, fallback.providerAmount),
    reload,
  };
}
