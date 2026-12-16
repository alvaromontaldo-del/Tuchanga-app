import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing } from '../../constants/theme';
import type { PricingBreakdown, PricingKind } from '../../types/pricing';
import { buildPriceCardModel } from '../../utils/pricingDisplay';
import { DISCOUNT_GREEN, DiscountBadge } from './DiscountBadge';
import { ServiceFeeInfoSheet } from './ServiceFeeInfoSheet';

type Props = {
  pricing: PricingBreakdown;
  /** SERVICE: «al profesional al finalizar». MATERIALS: «al comercio al retirar». */
  kind?: PricingKind;
  compact?: boolean;
};

/**
 * Tarjeta de precio del CLIENTE (servicios y materiales).
 * Precio total grande; si hay descuento, el total y el costo de servicio originales van tachados
 * y aparece el badge verde. El profesional nunca ve esta tarjeta.
 */
export function ClientPriceCard({ pricing, kind = 'SERVICE', compact = false }: Props) {
  const m = buildPriceCardModel(pricing, kind);
  const [info, setInfo] = useState(false);

  return (
    <View style={[styles.card, compact && styles.cardCompact]} accessible accessibilityLabel={m.accessibilityLabel}>
      <View style={styles.head}>
        <Text style={styles.totalLabel}>{m.totalLabel}</Text>
        {m.badge ? <DiscountBadge text={m.badge} /> : null}
      </View>
      <View style={styles.totalRow}>
        <Text style={[styles.total, m.badge ? styles.totalDiscounted : null]}>{m.total}</Text>
        {m.totalStruck ? <Text style={styles.totalStruck}>{m.totalStruck}</Text> : null}
      </View>

      <View style={styles.divider} />

      <View style={styles.line}>
        <View style={styles.lineLabelWrap}>
          <View style={styles.labelRow}>
            <Text style={styles.lineLabel}>{m.payNowLabel}</Text>
            <Pressable
              hitSlop={10}
              onPress={() => setInfo(true)}
              accessibilityRole="button"
              accessibilityLabel="Qué pagás por la app"
            >
              <Ionicons name="information-circle-outline" size={17} color={colors.textSecondary} />
            </Pressable>
          </View>
          <Text style={styles.lineHint}>{m.payNowHint}</Text>
        </View>
        <View style={styles.amounts}>
          {m.payNowStruck ? <Text style={styles.amountStruck}>{m.payNowStruck}</Text> : null}
          <Text style={[styles.amount, m.payNowStruck ? styles.amountDiscounted : null]}>{m.payNow}</Text>
        </View>
      </View>

      <View style={[styles.line, styles.lineLast]}>
        <View style={styles.lineLabelWrap}>
          <Text style={styles.lineLabel}>{m.payLaterLabel}</Text>
        </View>
        <View style={styles.amounts}>
          <Text style={styles.amount}>{m.payLater}</Text>
        </View>
      </View>

      <ServiceFeeInfoSheet visible={info} body={m.infoBody} onClose={() => setInfo(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: spacing.sm,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: 22,
    backgroundColor: '#FAF8F5',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(26,26,26,0.08)',
  },
  cardCompact: { paddingTop: spacing.sm, borderRadius: 18 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  totalLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  totalRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  total: { fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.5, color: colors.text },
  totalDiscounted: { color: DISCOUNT_GREEN },
  totalStruck: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.textSecondary,
    textDecorationLine: 'line-through',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(26,26,26,0.12)',
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(26,26,26,0.06)',
  },
  lineLast: { borderBottomWidth: 0 },
  lineLabelWrap: { flex: 1, minWidth: 0 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
  lineLabel: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: colors.text },
  lineHint: { marginTop: 1, fontSize: 12, lineHeight: 16, color: colors.textSecondary },
  amounts: { alignItems: 'flex-end' },
  amount: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.text },
  amountDiscounted: { color: DISCOUNT_GREEN },
  amountStruck: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: colors.textSecondary,
    textDecorationLine: 'line-through',
  },
});
