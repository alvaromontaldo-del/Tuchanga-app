import { useCallback } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, shadows, spacing, typography } from '../../constants/theme';
import { useAppNotifications } from '../../context/AppNotificationsContext';
import { formatConversationTime } from '../../utils/formatDate';
import type { AppNotificationRow } from '../../utils/appNotifications';

function NotificationCard({ item }: { item: AppNotificationRow }) {
  const unread = !item.readAt;
  return (
    <View
      style={[styles.card, unread ? styles.cardUnread : null]}
      accessibilityRole="text"
      accessibilityLabel={`${item.title}. ${item.body}`}
    >
      <View style={styles.cardTop}>
        <View style={styles.titleRow}>
          {unread ? <View style={styles.dot} /> : null}
          <Text style={[styles.title, unread ? styles.titleUnread : null]} numberOfLines={2}>
            {item.title}
          </Text>
        </View>
        <Text style={styles.time}>{formatConversationTime(item.createdAt)}</Text>
      </View>
      <Text style={styles.body}>{item.body}</Text>
    </View>
  );
}

export function AppNotificationsScreen() {
  const { items, loading, refresh, markAllRead } = useAppNotifications();

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void (async () => {
        await refresh();
        if (!cancelled) await markAllRead();
      })();
      return () => {
        cancelled = true;
      };
    }, [refresh, markAllRead]),
  );

  return (
    <View style={styles.safe}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.list, items.length === 0 ? styles.listEmpty : null]}
        refreshControl={
          <RefreshControl
            refreshing={loading && items.length > 0}
            onRefresh={() => {
              void refresh();
            }}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
          ) : (
            <View style={styles.empty}>
              <Ionicons name="notifications-outline" size={36} color={colors.textSecondary} />
              <Text style={styles.emptyTitle}>Todavía no hay avisos</Text>
              <Text style={styles.emptyBody}>
                Acá vas a ver los avisos del equipo de YaChanga sobre tu cuenta. Las
                conversaciones siguen en Mensajes.
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => <NotificationCard item={item} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  list: { padding: spacing.md, paddingBottom: spacing.xxl, gap: spacing.sm },
  listEmpty: { flexGrow: 1 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: spacing.md,
    ...shadows.card,
  },
  cardUnread: {
    borderWidth: 1,
    borderColor: 'rgba(198, 40, 40, 0.12)',
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  titleRow: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 8, minWidth: 0 },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
    marginTop: 6,
  },
  title: { ...typography.subtitle, flex: 1, fontWeight: '600' },
  titleUnread: { fontWeight: '800' },
  time: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', marginTop: 2 },
  body: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xxl,
    gap: spacing.sm,
  },
  emptyTitle: { ...typography.title, textAlign: 'center', marginTop: spacing.sm },
  emptyBody: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
});
