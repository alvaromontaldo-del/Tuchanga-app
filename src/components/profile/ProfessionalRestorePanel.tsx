import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing } from '../../constants/theme';
import { AppButton } from '../common/AppButton';

type Props = {
  /** La baja la hizo un admin: no se restaura desde la app. */
  blockedByAdmin: boolean;
  restoring: boolean;
  onRestore: () => void;
};

export const RESTORE_PROFESSIONAL_TITLE = 'Restaurar perfil profesional';

/**
 * Cuenta con el perfil profesional dado de baja: se ve como cliente y desde acá se puede
 * restaurar. Restaurar no devuelve lo anterior: se vuelve a cargar y a acreditar desde cero.
 */
export function ProfessionalRestorePanel({ blockedByAdmin, restoring, onRestore }: Props) {
  return (
    <View style={styles.card}>
      <View style={styles.iconWrap}>
        <Ionicons name="briefcase-outline" size={26} color={colors.primary} />
      </View>
      <Text style={styles.title}>Tu perfil profesional está dado de baja</Text>
      {blockedByAdmin ? (
        <Text style={styles.body}>
          La baja la hizo el equipo de YaChanga, así que no se puede restaurar desde la app.
          Escribinos y lo revisamos. Mientras tanto seguís usando YaChanga como cliente.
        </Text>
      ) : (
        <>
          <Text style={styles.body}>
            Seguís usando YaChanga como cliente. Si restaurás tu perfil profesional, vas a cargar
            de nuevo tus oficios y tu zona, y un administrador lo acredita otra vez desde cero. Hasta
            que lo aprueben no aparecés en las búsquedas ni recibís pedidos.
          </Text>
          <AppButton
            title={RESTORE_PROFESSIONAL_TITLE}
            onPress={onRestore}
            loading={restoring}
            style={styles.btn}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
    alignItems: 'flex-start',
  },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  title: { fontSize: 18, fontWeight: '800', color: colors.text },
  body: { fontSize: 15, lineHeight: 22, color: colors.textSecondary },
  btn: { alignSelf: 'stretch' },
});
