import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '../../constants/theme';
import { PRICE_CARD_COPY } from '../../utils/pricingDisplay';

type Props = { visible: boolean; body: string; onClose: () => void };

/** Hoja del ⓘ: qué se paga por la app. */
export function ServiceFeeInfoSheet({ visible, body, onClose }: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Cerrar">
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <View style={styles.grabber} />
          <Text style={styles.title}>{PRICE_CARD_COPY.infoTitle}</Text>
          <Text style={styles.body}>{body}</Text>
          <Pressable
            onPress={onClose}
            style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
            accessibilityLabel="Entendido"
          >
            <Text style={styles.btnText}>Entendido</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  title: { fontSize: 18, fontWeight: '800', color: colors.text },
  body: { marginTop: spacing.sm, fontSize: 15, lineHeight: 22, color: colors.textSecondary },
  btn: {
    marginTop: spacing.lg,
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: 999,
    backgroundColor: colors.text,
  },
  btnText: { color: colors.surface, fontWeight: '800', fontSize: 15 },
});
