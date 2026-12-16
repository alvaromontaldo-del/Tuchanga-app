import { StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing } from '../../constants/theme';
import { useQuotePricing } from '../../hooks/useQuotePricing';
import type { PricingBreakdown, PricingKind } from '../../types/pricing';
import { ClientPriceCard } from '../pricing/ClientPriceCard';

type ClientProps = {
  variant: 'client';
  /** Contratación (= id del presupuesto). Con id, el desglose con descuento sale del servidor. */
  contratacionId?: string | null;
  /** Precio final guardado (ya con descuento si lo hubo). */
  finalTotal: number;
  /** Lo que cobra el profesional o el comercio. */
  providerAmount: number;
  /** Desglose ya cargado (materiales); si viene, no se pide al servidor. */
  pricing?: PricingBreakdown | null;
  kind?: PricingKind;
  /** Cambia cuando el presupuesto se edita, para volver a pedir el desglose. */
  refreshKey?: unknown;
};

type WorkerProps = {
  variant: 'worker';
  amount: string;
};

type Props = ClientProps | WorkerProps;

/**
 * Montos del presupuesto.
 * El profesional solo ve lo que cobra. El cliente ve la tarjeta de precio
 * (total, lo que paga por la app y lo que paga al profesional) con el descuento si lo tiene.
 */
export function QuoteMoneySummary(props: Props) {
  if (props.variant === 'worker') {
    return (
      <View style={styles.panel} accessibilityRole="summary">
        <Text style={styles.primaryLabel}>Monto a cobrar</Text>
        <Text style={styles.primaryAmount}>{props.amount}</Text>
      </View>
    );
  }
  return <ClientMoney {...props} />;
}

function ClientMoney(props: ClientProps) {
  const { pricing: remote } = useQuotePricing(
    props.contratacionId,
    { finalTotal: props.finalTotal, providerAmount: props.providerAmount },
    !props.pricing,
    props.refreshKey ?? props.finalTotal,
  );
  return <ClientPriceCard pricing={props.pricing ?? remote} kind={props.kind ?? 'SERVICE'} />;
}

const styles = StyleSheet.create({
  panel: {
    marginTop: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.input,
    backgroundColor: colors.background,
  },
  primaryLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  primaryAmount: {
    marginTop: 2,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800',
    color: colors.text,
  },
});
