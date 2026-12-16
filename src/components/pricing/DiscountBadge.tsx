import { StyleSheet, Text, View } from 'react-native';

export const DISCOUNT_GREEN = '#1E7A4C';
export const DISCOUNT_GREEN_SOFT = '#E5F3EB';

/** Badge verde del descuento (p. ej. «70% OFF lanzamiento»). */
export function DiscountBadge({ text }: { text: string }) {
  return (
    <View style={styles.badge} accessibilityRole="text" accessibilityLabel={text}>
      <View style={styles.dot} />
      <Text style={styles.text} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingVertical: 5,
    paddingHorizontal: 11,
    borderRadius: 999,
    backgroundColor: DISCOUNT_GREEN_SOFT,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(30,122,76,0.28)',
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: DISCOUNT_GREEN },
  text: { fontSize: 12, fontWeight: '800', letterSpacing: 0.2, color: DISCOUNT_GREEN },
});
