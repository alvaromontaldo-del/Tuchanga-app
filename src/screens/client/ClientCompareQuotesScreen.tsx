import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  LayoutAnimation,
  Platform,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  UIManager,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { AppButton } from '../../components/common/AppButton';
import { useAppToast } from '../../components/toast/toast';
import { colors, radii, spacing } from '../../constants/theme';
import { listKey } from '../../utils/safeAsync';
import {
  useAcceptClientQuote,
  useClientCompareQuotes,
} from '../../hooks/useClientQuotes';
import { openPagoCheckout } from '../../navigation/openPagoCheckout';
import { formatMoneyAr } from '../../services/clientQuotesSupabase';
import {
  confirmarCostoServicioMaterialesMp,
  crearPreferenciaCostoServicioMateriales,
} from '../../services/pagosMercadoPago';
import {
  clientCoordinatesDelivery,
  FREIGHT_COORDINATION_AFTER_PAY,
  FREIGHT_COORDINATION_BEFORE_PAY,
  quoteFreightDisplay,
  shownIncludeFreight,
} from '../../utils/quoteFreightTotal';
import { formatOrderCodeDisplay } from '../../utils/orderCode';
import { normalizeDisplayAddress } from '../../utils/formatAddress';
import { describePaymentStartFailure } from '../../utils/paymentStartError';
import {
  defaultIncludeFreight,
  defaultSelectedItemIds,
  duplicateSelectedMaterials,
  groupQuoteItemsByRequest,
  initialSelectedItemIdsByQuote,
  isClientSelectableQuote,
  clientQuoteGroupIsSingleLine,
  clientQuoteRowLabel,
  isClientSelectableQuoteItem,
  materialGroupHeader,
  partitionQuoteDetail,
  selectedMaterialsAmount,
  pendingFeePayLabel,
  pendingServiceFeeGroups,
  pickBestQuoteId,
  variantSelectionControl,
} from '../../utils/pickBestQuote';
import { visibleMaterialQuotes } from '../../utils/materialQuoteVisibility';
import type { ClientQuoteCard } from '../../types/materials';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type LegacyClientQuotesParamList = {
  ClientMaterialQuotesList: undefined;
  ClientCompareQuotes: { requestId: string; readOnly?: boolean };
  MaterialOrderSummary: {
    requestId: string;
    selections: {
      quoteId: string;
      storeLabel: string;
      itemIds: string[];
      quoteItemIds?: string[];
      items: { id: string; quoteItemId?: string; description: string; lineTotal: number }[];
      includeFreight: boolean;
      freightCost: number;
      freightType?: 'pickup' | 'free' | 'cost';
      coordinateDelivery?: boolean;
      materialsSubtotal: number;
    }[];
  };
  MaterialOrderDetail: { orderId: string };
};

type Props = NativeStackScreenProps<LegacyClientQuotesParamList, 'ClientCompareQuotes'>;

type Section = {
  title: string;
  rubroId: string;
  data: ClientQuoteCard[];
};

/**
 * Comparación de presupuestos por rubro — "Cotizaciones para mi Obra".
 */
export function ClientCompareQuotesScreen({ navigation, route }: Props) {
  const { requestId } = route.params;
  const readOnly = Boolean(route.params.readOnly);
  const toast = useAppToast();
  const { requestTitle, requestStatus, groups, loading, error, refresh } =
    useClientCompareQuotes(requestId);
  const { reject, accepting } = useAcceptClientQuote();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  /** Ítems seleccionados por quoteId */
  const [selectedItems, setSelectedItems] = useState<Record<string, Set<string>>>({});
  /** Flete opcional por quoteId (solo si freight_cost > 0) */
  const [includeFreight, setIncludeFreight] = useState<Record<string, boolean>>({});
  const [payingGroupId, setPayingGroupId] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const sections: Section[] = useMemo(
    () =>
      groups
        .map((g) => ({
          title: g.rubroName,
          rubroId: g.rubroId,
          data: visibleMaterialQuotes(g.quotes),
        }))
        .filter((section) => section.data.length > 0),
    [groups],
  );

  /** quoteId de la mejor propuesta por rubro (más barata; empate → más cerca). */
  const bestQuoteIdByRubro = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) {
      const bestId = pickBestQuoteId(g.quotes);
      if (bestId) map.set(g.rubroId, bestId);
    }
    return map;
  }, [groups]);

  const selectionInitRef = useRef<string | null>(null);

  useEffect(() => {
    selectionInitRef.current = null;
    setSelectedItems({});
    setIncludeFreight({});
  }, [requestId]);

  useEffect(() => {
    if (readOnly || groups.length === 0) return;
    const signature = groups
      .map((g) =>
        g.quotes
          .filter((q) => isClientSelectableQuote(q))
          .map((q) => q.quoteId)
          .sort()
          .join(','),
      )
      .join('|');
    const initKey = `${requestId}:${signature}`;
    if (selectionInitRef.current === initKey) return;
    selectionInitRef.current = initKey;

    const defaults = initialSelectedItemIdsByQuote(groups.flatMap((g) => g.quotes));
    setSelectedItems((prev) => {
      const next = { ...prev };
      for (const [quoteId, ids] of Object.entries(defaults)) {
        if (next[quoteId]) continue;
        next[quoteId] = ids;
      }
      return next;
    });
    setIncludeFreight((prev) => {
      const next = { ...prev };
      for (const g of groups) {
        for (const card of g.quotes) {
          if (!isClientSelectableQuote(card) || next[card.quoteId] != null) continue;
          const isBest = bestQuoteIdByRubro.get(g.rubroId) === card.quoteId;
          next[card.quoteId] =
            card.orderIncludeFreight != null
              ? card.orderIncludeFreight
              : isBest
                ? defaultIncludeFreight(card)
                : false;
        }
      }
      return next;
    });
  }, [bestQuoteIdByRubro, groups, readOnly, requestId]);

  /** quoteId del más cercano por sección (solo uno por rubro). */
  const closestQuoteIdByRubro = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) {
      let bestId: string | null = null;
      let bestKm = Number.POSITIVE_INFINITY;
      for (const q of g.quotes) {
        if (q.distanceKm == null || !Number.isFinite(q.distanceKm)) continue;
        if (q.distanceKm < bestKm) {
          bestKm = q.distanceKm;
          bestId = q.quoteId;
        }
      }
      if (bestId) map.set(g.rubroId, bestId);
    }
    return map;
  }, [groups]);

  const requestCompleted = requestStatus === 'completed';
  const isClientView = !readOnly;
  const hasAnyFeePaid = useMemo(
    () =>
      groups.some((g) =>
        g.quotes.some(
          (q) =>
            q.status === 'accepted' ||
            q.contactRevealed ||
            q.orderStatus === 'deposit_paid' ||
            q.orderStatus === 'completed',
        ),
      ),
    [groups],
  );
  const pendingFeeGroups = useMemo(
    () => pendingServiceFeeGroups(groups.flatMap((g) => g.quotes)),
    [groups],
  );
  const hasAnyPendingFee = pendingFeeGroups.length > 0;

  const toggleExpand = useCallback((quoteId: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedId((prev) => (prev === quoteId ? null : quoteId));
  }, []);

  const selectableQuotes = useMemo(
    () => groups.flatMap((g) => g.quotes.filter((q) => isClientSelectableQuote(q))),
    [groups],
  );

  const effectiveSelected = useMemo(() => {
    if (readOnly) return selectedItems;
    const defaults = initialSelectedItemIdsByQuote(selectableQuotes);
    const out: Record<string, Set<string>> = { ...defaults };
    for (const [quoteId, ids] of Object.entries(selectedItems)) {
      out[quoteId] = ids;
    }
    return out;
  }, [readOnly, selectableQuotes, selectedItems]);

  const duplicateSelection = useMemo(
    () => duplicateSelectedMaterials(selectableQuotes, effectiveSelected),
    [effectiveSelected, selectableQuotes],
  );

  const toggleItem = useCallback(
    (quoteId: string, quoteItemId: string, requestItemId: string) => {
      setSelectedItems((prev) => {
        const card = selectableQuotes.find((q) => q.quoteId === quoteId);
        const isBest = card != null && bestQuoteIdByRubro.get(card.groupRubroId) === quoteId;
        const current = new Set(
          prev[quoteId] ?? (isBest && card ? defaultSelectedItemIds(card) : []),
        );
        if (current.has(quoteItemId)) {
          current.delete(quoteItemId);
        } else {
          // Una sola variante por material dentro de la tarjeta.
          if (card) {
            for (const it of card.items) {
              if (it.requestItemId === requestItemId) current.delete(it.quoteItemId);
            }
          }
          current.add(quoteItemId);
        }
        return { ...prev, [quoteId]: current };
      });
    },
    [bestQuoteIdByRubro, selectableQuotes],
  );

  const ensureDefaults = useCallback(
    (card: ClientQuoteCard, rubroId: string) => {
      const isBest = bestQuoteIdByRubro.get(rubroId) === card.quoteId;
      setSelectedItems((prev) => {
        if (prev[card.quoteId] || !isClientSelectableQuote(card)) return prev;
        return {
          ...prev,
          [card.quoteId]: isBest ? defaultSelectedItemIds(card) : new Set<string>(),
        };
      });
      setIncludeFreight((prev) => {
        if (prev[card.quoteId] != null) return prev;
        return {
          ...prev,
          [card.quoteId]:
            card.orderIncludeFreight != null
              ? card.orderIncludeFreight
              : isBest
                ? defaultIncludeFreight(card)
                : false,
        };
      });
    },
    [bestQuoteIdByRubro],
  );

  const cartPreview = useMemo(() => {
    let materials = 0;
    let stores = 0;
    for (const card of selectableQuotes) {
      const ids = effectiveSelected[card.quoteId];
      if (!ids || ids.size === 0) continue;
      const lines = card.items.filter(
        (it) => ids.has(it.quoteItemId) && isClientSelectableQuoteItem(it),
      );
      if (lines.length === 0) continue;
      stores += 1;
      materials += lines.reduce((a, it) => a + it.lineTotal, 0);
      const freightOn =
        shownIncludeFreight(
          card,
          includeFreight[card.quoteId],
          bestQuoteIdByRubro.get(card.groupRubroId) === card.quoteId,
        ) &&
        card.freightType === 'cost' &&
        card.freightCost > 0;
      if (freightOn) materials += card.freightCost;
    }
    return { materials, stores };
  }, [bestQuoteIdByRubro, effectiveSelected, selectableQuotes, includeFreight]);

  const goToSummary = useCallback(() => {
    if (readOnly || requestCompleted) return;
    const selections: LegacyClientQuotesParamList['MaterialOrderSummary']['selections'] = [];
    let freightOnlyAttempt = false;

    for (const card of selectableQuotes) {
      ensureDefaults(card, card.groupRubroId);
      const ids = Array.from(effectiveSelected[card.quoteId] ?? []);
      const hasFreight =
        card.freightType === 'cost' &&
        card.freightCost > 0 &&
        shownIncludeFreight(
          card,
          includeFreight[card.quoteId],
          bestQuoteIdByRubro.get(card.groupRubroId) === card.quoteId,
        );
      if (ids.length < 1) {
        if (hasFreight) freightOnlyAttempt = true;
        continue;
      }
      const items = card.items
        .filter((it) => ids.includes(it.quoteItemId) && isClientSelectableQuoteItem(it))
        .map((it) => ({
          id: it.requestItemId,
          quoteItemId: it.quoteItemId,
          description: it.variantLabel
            ? `${it.description} (${it.variantLabel})`
            : it.description,
          lineTotal: it.lineTotal,
        }));
      if (items.length < 1) continue;
      const materialsSubtotal = items.reduce((a, it) => a + it.lineTotal, 0);
      const freightQuoted = card.freightType === 'cost' && card.freightCost > 0;
      const isBest = bestQuoteIdByRubro.get(card.groupRubroId) === card.quoteId;
      const freightOn = shownIncludeFreight(card, includeFreight[card.quoteId], isBest);
      selections.push({
        quoteId: card.quoteId,
        storeLabel: card.contactRevealed
          ? card.storeName
          : `${card.groupRubroName || 'Comercio'} · oferta`,
        itemIds: items.map((it) => it.id),
        quoteItemIds: items.map((it) => it.quoteItemId),
        items,
        includeFreight: freightQuoted && freightOn,
        freightCost: freightQuoted ? card.freightCost : 0,
        freightType: card.freightType,
        coordinateDelivery: clientCoordinatesDelivery({
          freightType: card.freightType,
          freightCost: card.freightCost,
          includeFreight: freightOn,
          hasSelectedItems: true,
        }),
        materialsSubtotal,
      });
    }

    if (selections.length < 1) {
      toast.warning(
        freightOnlyAttempt
          ? 'No podés confirmar solo el flete. Seleccioná al menos un material.'
          : 'Seleccioná al menos un ítem de material.',
        'Ítems',
      );
      return;
    }

    (navigation as any).navigate('MaterialOrderSummary', {
      requestId,
      selections,
    });
  }, [
    bestQuoteIdByRubro,
    effectiveSelected,
    ensureDefaults,
    includeFreight,
    navigation,
    readOnly,
    requestCompleted,
    requestId,
    selectableQuotes,
    toast,
  ]);

  const payPendingGroup = useCallback(
    async (group: (typeof pendingFeeGroups)[number]) => {
      if (payingGroupId) return;
      const orderId = group.primaryOrderId;
      setPayingGroupId(group.groupKey);
      try {
        const synced = await confirmarCostoServicioMaterialesMp(orderId);
        if (synced.ok || synced.already_paid) {
          toast.success('Costo de servicio acreditado.', 'Pago');
          refresh();
          return;
        }
        const result = await crearPreferenciaCostoServicioMateriales(orderId);
        if (!result.ok && result.code === 'precio_actualizado') refresh();
        if (!result.ok) {
          throw new Error(
            result.code === 'mp_not_configured'
              ? 'Mercado Pago no está configurado. No se puede acreditar sin pago.'
              : result.message,
          );
        }
        openPagoCheckout({
          materialOrderId: orderId,
          checkoutUrl: result.data.checkout_url,
          sandbox: Boolean(result.data.sandbox),
        });
        toast.success(`Costo de servicio: ${formatMoneyAr(group.serviceFee)}`, 'Ir a pagar');
      } catch (e) {
        const failure = describePaymentStartFailure(e);
        console.error('[ClientCompareQuotes] iniciar pago', failure.cause, e);
        toast.error(failure.userMessage, 'Error');
      } finally {
        setPayingGroupId(null);
      }
    },
    [payingGroupId, refresh, toast],
  );

  const handleReject = useCallback(
    (card: ClientQuoteCard) => {
      if (readOnly) return;
      if (card.status !== 'sent') return;
      Alert.alert('Rechazar cotización', `¿Rechazás el presupuesto de ${card.storeName}?`, [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Rechazar',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setAcceptingId(card.quoteId);
              try {
                await reject(card.quoteId);
                toast.success('Cotización rechazada.', 'Listo');
                refresh();
              } catch (e) {
                toast.error(e instanceof Error ? e.message : 'No se pudo rechazar.', 'Error');
              } finally {
                setAcceptingId(null);
              }
            })();
          },
        },
      ]);
    },
    [readOnly, reject, refresh, toast],
  );

  if (loading && sections.length === 0) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.muted}>Cargando cotizaciones…</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.centered}>
        <Text style={styles.warn}>{error}</Text>
        <AppButton title="Reintentar" onPress={refresh} variant="secondary" />
        <AppButton title="Volver" onPress={() => navigation.goBack()} />
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <SectionList
        sections={sections}
        keyExtractor={(item, index) => listKey(item?.quoteId, index, 'cotizacion')}
        stickySectionHeadersEnabled
        contentContainerStyle={[
          styles.list,
          !readOnly && cartPreview.stores > 0
            ? { paddingBottom: duplicateSelection.labels.length > 0 ? 156 : 120 }
            : null,
        ]}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.obraTitle} numberOfLines={2}>
              {requestTitle || 'Mi obra'}
            </Text>
            <Text style={styles.lead}>
              {readOnly
                ? 'Vista de las cotizaciones. Los datos del comercio se revelan al cliente cuando paga el costo de servicio YaChanga.'
                : 'Elegí ítems de uno o varios comercios (y el flete si aplica). Vas a un resumen con un solo pago del costo de servicio YaChanga.'}
            </Text>
            {isClientView && hasAnyPendingFee ? (
              <View style={styles.pendingFeeBox}>
                <Text style={styles.acceptedBanner}>
                  Tenés órdenes con costo de servicio pendiente. Pagalo para confirmar la
                  cotización y ver los datos del comercio.
                </Text>
                {/* Una preferencia de MP cobra una orden y acredita solo su payment_group.
                    Un checkout con varios comercios es un botón. Otro checkout pendiente
                    es otro botón: no entra en la misma preferencia. */}
                {pendingFeeGroups.map((group) => {
                  const label = pendingFeePayLabel(
                    formatMoneyAr(group.serviceFee),
                    group.storeCount,
                    pendingFeeGroups.length,
                  );
                  const busy = payingGroupId === group.groupKey;
                  return (
                    <Pressable
                      key={group.groupKey}
                      onPress={() => void payPendingGroup(group)}
                      disabled={payingGroupId != null}
                      style={({ pressed }) => [
                        styles.pendingPayBtn,
                        payingGroupId != null && styles.acceptBtnDisabled,
                        pressed && payingGroupId == null && styles.acceptBtnPressed,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={label}
                    >
                      {busy ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <Text style={styles.acceptBtnText}>{label}</Text>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            {isClientView && hasAnyFeePaid ? (
              <Text style={styles.acceptedBanner}>
                Ya confirmaste al menos una cotización (fee pagado). Podés seguir con otros
                comercios.
              </Text>
            ) : null}
            {requestCompleted ? (
              <Text style={styles.acceptedBanner}>Este pedido está cerrado.</Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="receipt-outline" size={40} color={colors.textSecondary} />
            <Text style={styles.emptyTitle}>Sin presupuestos todavía</Text>
            <Text style={styles.muted}>
              Cuando los comercios respondan, vas a poder compararlos acá.
            </Text>
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <Text style={styles.sectionCount}>
              {section.data.length} oferta{section.data.length === 1 ? '' : 's'}
            </Text>
          </View>
        )}
        renderItem={({ item, index, section }) => (
          <QuoteCard
            card={item}
            readOnly={readOnly}
            isBest={bestQuoteIdByRubro.get(section.rubroId) === item.quoteId}
            isClosest={closestQuoteIdByRubro.get(section.rubroId) === item.quoteId}
            expanded={expandedId === item.quoteId}
            onToggleDetail={() => {
              ensureDefaults(item, section.rubroId);
              toggleExpand(item.quoteId);
            }}
            selectedItemIds={effectiveSelected[item.quoteId] ?? new Set<string>()}
            duplicatedRequestItemIds={duplicateSelection.requestItemIds}
            includeFreight={shownIncludeFreight(
              item,
              includeFreight[item.quoteId],
              bestQuoteIdByRubro.get(section.rubroId) === item.quoteId,
            )}
            onToggleFreight={() => {
              if (readOnly) return;
              const isBest = bestQuoteIdByRubro.get(section.rubroId) === item.quoteId;
              setIncludeFreight((prev) => {
                const visible = shownIncludeFreight(item, prev[item.quoteId], isBest);
                return { ...prev, [item.quoteId]: !visible };
              });
            }}
            onToggleItem={(quoteItemId, requestItemId) => {
              if (readOnly) return;
              ensureDefaults(item, section.rubroId);
              toggleItem(item.quoteId, quoteItemId, requestItemId);
            }}
            onOpenOrder={() => {
              if (item.orderId) {
                (navigation as any).navigate('MaterialOrderDetail', { orderId: item.orderId });
              }
            }}
            onReject={() => handleReject(item)}
            accepting={accepting && acceptingId === item.quoteId}
            disabledActions={
              readOnly ||
              requestCompleted ||
              item.status === 'rejected' ||
              item.status === 'accepted' ||
              item.contactRevealed ||
              accepting
            }
          />
        )}
      />
      {!readOnly && !requestCompleted && cartPreview.stores > 0 ? (
        <View style={styles.cartBar}>
          <Text style={styles.cartMeta}>
            {cartPreview.stores} comercio{cartPreview.stores === 1 ? '' : 's'} · Total materiales{' '}
            {formatMoneyAr(cartPreview.materials)}
          </Text>
          {duplicateSelection.labels.length > 0 ? (
            <Text style={styles.cartHint}>
              {duplicateSelection.labels.join(' · ')}: seleccionado en más de un comercio
            </Text>
          ) : null}
          <Pressable
            onPress={goToSummary}
            style={({ pressed }) => [styles.cartBtn, pressed && styles.acceptBtnPressed]}
            accessibilityRole="button"
            accessibilityLabel="Ir al resumen de pedido"
          >
            <Text style={styles.acceptBtnText}>Continuar al resumen</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const QuoteCard = memo(function QuoteCard({
  card,
  readOnly,
  isBest,
  isClosest,
  expanded,
  onToggleDetail,
  onOpenOrder,
  onReject,
  accepting,
  disabledActions,
  selectedItemIds,
  duplicatedRequestItemIds,
  onToggleItem,
  includeFreight,
  onToggleFreight,
}: {
  card: ClientQuoteCard;
  readOnly: boolean;
  isBest: boolean;
  isClosest: boolean;
  expanded: boolean;
  onToggleDetail: () => void;
  onOpenOrder: () => void;
  onReject: () => void;
  accepting: boolean;
  disabledActions: boolean;
  selectedItemIds: Set<string>;
  duplicatedRequestItemIds: Set<string>;
  onToggleItem: (quoteItemId: string, requestItemId: string) => void;
  includeFreight: boolean;
  onToggleFreight: () => void;
}) {
  const distanceText =
    card.contactRevealed && card.distanceKm != null
      ? `A ${card.distanceKm.toLocaleString('es-AR', {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })} km de tu casa`
      : null;

  const rubroLine =
    card.rubroNames.length > 0 ? card.rubroNames.join(' · ') : card.groupRubroName;

  const isFeePaid =
    card.status === 'accepted' ||
    card.contactRevealed ||
    card.orderStatus === 'deposit_paid' ||
    card.orderStatus === 'completed';
  const isRejected = card.status === 'rejected';
  const awaitsFeePayment =
    !isFeePaid &&
    !isRejected &&
    Boolean(card.orderId) &&
    (card.orderStatus === 'pending_deposit' || card.orderStatus === 'pending');
  const canSelectItems = !readOnly && card.status === 'sent' && !awaitsFeePayment && !isFeePaid;
  const showFreightToggle =
    canSelectItems && card.freightType === 'cost' && card.freightCost > 0;

  const allItemsInStock =
    card.items.length > 0 &&
    card.items.every((it) => it.inStock && Number.isFinite(it.unitPrice) && it.unitPrice >= 0);
  const hasFreight =
    card.freightType === 'free' || (card.freightType === 'cost' && card.freightCost > 0);
  const hasItemDecisions = card.items.some(
    (it) => it.clientDecision === 'accepted' || it.clientDecision === 'rejected',
  );
  const selectionLocked =
    !canSelectItems &&
    (hasItemDecisions ||
      card.orderId != null ||
      card.orderIncludeFreight != null ||
      card.contactRevealed);
  const materialsShown = canSelectItems
    ? selectedMaterialsAmount(card.items, selectedItemIds)
    : card.materialsSubtotal;
  const freightDisplay = quoteFreightDisplay({
    materialsSubtotal: materialsShown,
    freightType: card.freightType,
    quotedFreightCost: card.freightCost,
    orderIncludeFreight: canSelectItems ? null : card.orderIncludeFreight,
    uiIncludeFreight: includeFreight,
    canChooseFreight: showFreightToggle,
    selectionLocked: canSelectItems ? false : selectionLocked,
    acceptedTotal: canSelectItems ? null : card.orderAcceptedTotal,
  });

  return (
    <View style={[styles.card, isBest && styles.cardBest, isFeePaid && styles.cardAccepted]}>
      {isBest ? (
        <Text style={styles.bestBadge}>Menor total en este rubro</Text>
      ) : null}
      {isFeePaid ? (
        <Text style={styles.acceptedBadge}>Costo de servicio YaChanga pagado</Text>
      ) : null}
      {isRejected ? <Text style={styles.rejectedBadge}>Rechazada</Text> : null}

      <View style={styles.featureBadges}>
        {allItemsInStock ? (
          <Text style={styles.featureBadge}>Todos los items en stock</Text>
        ) : null}
        {hasFreight ? <Text style={styles.featureBadge}>Con flete</Text> : null}
        {isClosest ? <Text style={styles.featureBadge}>El más cerca</Text> : null}
      </View>

      {!card.contactRevealed ? (
        <>
          <Text style={styles.storeName} numberOfLines={2}>
            {card.storeName}
          </Text>
          <Text style={styles.rubroLine} numberOfLines={1}>
            {rubroLine}
          </Text>
          {!readOnly ? (
            <Text style={styles.hiddenHint}>
              {awaitsFeePayment
                ? 'Selección guardada. Pagá el costo de servicio YaChanga para confirmar y ver el comercio.'
                : 'Identidad del comercio oculta hasta pagar el costo de servicio'}
            </Text>
          ) : (
            <Text style={styles.rubroLine}>
              Los datos del comercio, el código y el PIN se revelan al pagar el costo de servicio.
            </Text>
          )}
        </>
      ) : (
        <View style={styles.contactBlock}>
          <Text style={styles.revealedLabel}>Comercio revelado</Text>
          <Text style={styles.storeName} numberOfLines={2}>
            {(card.storeName ?? '').trim() || 'Comercio'}
          </Text>
          <Text style={styles.rubroLine} numberOfLines={1}>
            {rubroLine}
          </Text>
          <Text style={styles.addressLine} numberOfLines={4}>
            Dir:{' '}
            {card.storeAddress.trim()
              ? normalizeDisplayAddress(card.storeAddress.trim())
              : 'No informada — contactá al comercio'}
          </Text>
          {card.storePhone?.trim() ? (
            <Text style={styles.addressLine}>Tel: {card.storePhone.trim()}</Text>
          ) : null}
          {freightDisplay.freightIncluded ? (
            <Text style={styles.coordNotice}>{FREIGHT_COORDINATION_AFTER_PAY}</Text>
          ) : null}
          {card.orderCode || card.verificationPin ? (
            <View style={styles.pinBox}>
              {card.orderCode ? (
                <Text style={styles.pinLine}>
                  Código de orden:{' '}
                  <Text style={styles.pinValue}>{formatOrderCodeDisplay(card.orderCode)}</Text>
                </Text>
              ) : null}
              {card.verificationPin ? (
                <Text style={styles.pinLine}>
                  PIN (dáselo al comercio):{' '}
                  <Text style={styles.pinValue}>{card.verificationPin.padStart(4, '0')}</Text>
                </Text>
              ) : null}
            </View>
          ) : null}
          {card.orderId && (!readOnly || card.orderCode || card.verificationPin) ? (
            <Pressable
              onPress={onOpenOrder}
              accessibilityRole="button"
              accessibilityLabel="Ver código y PIN"
              style={({ pressed }) => [
                readOnly ? styles.workerOrderBtn : styles.orderLink,
                pressed && readOnly && styles.acceptBtnPressed,
              ]}
            >
              <Text style={readOnly ? styles.workerOrderBtnText : styles.orderLinkText}>
                Ver código y PIN
              </Text>
            </Pressable>
          ) : null}
        </View>
      )}

      {distanceText ? (
        <View style={styles.distanceRow}>
          <Text style={styles.distancePin}>📍</Text>
          <Text style={styles.distanceText}>{distanceText}</Text>
        </View>
      ) : null}
      <View style={styles.hoursRow}>
        <Text style={styles.distancePin}>🕐</Text>
        <Text style={styles.hoursText}>
          {card.openingHoursLabel ? `Horario: ${card.openingHoursLabel}` : 'Horario no informado'}
        </Text>
      </View>

      <View style={styles.totalsBox}>
        {canSelectItems ? (
          <Text style={styles.totalsHint}>Se actualiza con los ítems que marques</Text>
        ) : null}
        <RowLine label="Materiales" value={formatMoneyAr(materialsShown)} />
        <RowLine
          label={freightDisplay.freightRowLabel}
          value={formatMoneyAr(freightDisplay.freightAmount)}
        />
        <View style={styles.totalDivider} />
        <RowLine label="TOTAL" value={formatMoneyAr(freightDisplay.total)} strong />
      </View>

      {showFreightToggle ? (
        <Pressable
          onPress={onToggleFreight}
          style={styles.freightToggle}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: includeFreight }}
        >
          <Ionicons
            name={includeFreight ? 'checkbox' : 'square-outline'}
            size={22}
            color={includeFreight ? colors.primary : colors.textSecondary}
          />
          <Text style={styles.freightToggleText}>
            Incluir flete (si no, retiro en local)
          </Text>
        </Pressable>
      ) : null}

      {!card.contactRevealed &&
      clientCoordinatesDelivery({
        freightType: card.freightType,
        freightCost: card.freightCost,
        includeFreight,
        hasSelectedItems:
          card.freightType === 'free' ? (canSelectItems ? selectedItemIds.size > 0 : true) : true,
      }) ? (
        <Text style={styles.coordNotice}>{FREIGHT_COORDINATION_BEFORE_PAY}</Text>
      ) : null}

      <Pressable
        onPress={onToggleDetail}
        style={({ pressed }) => [styles.detailBtn, pressed && { opacity: 0.75 }]}
        accessibilityRole="button"
        accessibilityLabel="Ver detalle de ítems"
      >
        <Text style={styles.detailBtnText}>
          {expanded
            ? 'Ocultar detalle de ítems'
            : readOnly
              ? 'Ver detalle de ítems'
              : 'Ver Detalle / elegir ítems'}
        </Text>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={colors.primary}
        />
      </Pressable>

      {expanded ? (
        <View style={styles.detailPanel}>
          {groupQuoteItemsByRequest(card.items).map((group) => {
            const variants = group.variants;
            const control = variantSelectionControl(variants.length);
            const selectedHere = variants.some((it) => selectedItemIds.has(it.quoteItemId));
            const header = materialGroupHeader(group);
            const singleLine = clientQuoteGroupIsSingleLine(group);
            const parts = partitionQuoteDetail(variants);
            const detailLines = singleLine
              ? variants
              : [...parts.extraBases, ...parts.brands, ...parts.unavailable];
            return (
              <View key={group.requestItemId} style={styles.detailGroup}>
                {singleLine ? null : (
                  <Pressable
                    onPress={() => {
                      const base = parts.headerBase;
                      if (!base) return;
                      const itemSelectable = canSelectItems && isClientSelectableQuoteItem(base);
                      if (itemSelectable) onToggleItem(base.quoteItemId, base.requestItemId);
                    }}
                    disabled={
                      !parts.headerBase ||
                      !(canSelectItems && isClientSelectableQuoteItem(parts.headerBase))
                    }
                    style={styles.detailItemHead}
                    accessibilityRole="button"
                    accessibilityLabel={
                      parts.headerBase
                        ? clientQuoteRowLabel(parts.headerBase, header)
                        : header
                    }
                  >
                    {canSelectItems && parts.headerBase ? (
                      <Ionicons
                        name={
                          !isClientSelectableQuoteItem(parts.headerBase)
                            ? 'close-circle-outline'
                            : control === 'radio'
                              ? selectedItemIds.has(parts.headerBase.quoteItemId)
                                ? 'radio-button-on'
                                : 'radio-button-off'
                              : selectedItemIds.has(parts.headerBase.quoteItemId)
                                ? 'checkbox'
                                : 'square-outline'
                        }
                        size={22}
                        color={
                          selectedItemIds.has(parts.headerBase.quoteItemId)
                            ? colors.primary
                            : colors.textSecondary
                        }
                      />
                    ) : null}
                    <View style={styles.detailItemTitleCol}>
                      <Text style={styles.detailItemTitle} numberOfLines={3}>
                        {header}
                      </Text>
                      {parts.headerBase?.itemNote ? (
                        <Text style={styles.detailItemNote} numberOfLines={2}>
                          {parts.headerBase.itemNote}
                        </Text>
                      ) : null}
                      {variants.every((it) => !it.inStock) ? (
                        <Text style={styles.stockPill}>Sin stock</Text>
                      ) : null}
                    </View>
                    {parts.headerBase ? (
                      <Text style={styles.detailItemPrice}>
                        {formatMoneyAr(parts.headerBase.lineTotal)}
                      </Text>
                    ) : null}
                  </Pressable>
                )}
                {!singleLine && selectedHere && duplicatedRequestItemIds.has(group.requestItemId) ? (
                  <Text style={styles.duplicateHint}>También seleccionado en otro comercio</Text>
                ) : null}
                {detailLines.map((it) => {
                  const selected = selectedItemIds.has(it.quoteItemId);
                  const decided =
                    it.clientDecision === 'accepted' || it.clientDecision === 'rejected';
                  const itemSelectable = canSelectItems && isClientSelectableQuoteItem(it);
                  const label = clientQuoteRowLabel(it, header);
                  const isBrand = parts.brands.some((brand) => brand.quoteItemId === it.quoteItemId);
                  const compactRow =
                    singleLine &&
                    !it.itemNote &&
                    it.clientDecision !== 'accepted' &&
                    it.clientDecision !== 'rejected';
                  return (
                    <Pressable
                      key={it.quoteItemId}
                      onPress={() => {
                        if (itemSelectable) onToggleItem(it.quoteItemId, it.requestItemId);
                      }}
                      style={[
                        styles.detailRow,
                        isBrand && styles.detailBrandRow,
                        compactRow && styles.detailRowSingle,
                        canSelectItems && !itemSelectable && styles.detailRowDisabled,
                      ]}
                      disabled={!itemSelectable}
                    >
                      {canSelectItems ? (
                        <Ionicons
                          name={
                            !itemSelectable
                              ? 'close-circle-outline'
                              : control === 'radio'
                                ? selected
                                  ? 'radio-button-on'
                                  : 'radio-button-off'
                                : selected
                                  ? 'checkbox'
                                  : 'square-outline'
                          }
                          size={22}
                          color={
                            !itemSelectable
                              ? colors.textSecondary
                              : selected
                                ? colors.primary
                                : colors.textSecondary
                          }
                          style={{ marginRight: 8 }}
                        />
                      ) : decided ? (
                        <Ionicons
                          name={
                            it.clientDecision === 'accepted'
                              ? 'checkmark-circle'
                              : 'close-circle'
                          }
                          size={22}
                          color={
                            it.clientDecision === 'accepted' ? '#2E7D32' : colors.error
                          }
                          style={{ marginRight: 8 }}
                        />
                      ) : null}
                      <View style={styles.detailLeft}>
                        {isBrand ? <Text style={styles.brandChip}>Marca</Text> : null}
                        <Text style={styles.detailDesc} numberOfLines={3}>
                          {label}
                        </Text>
                        {singleLine &&
                        selectedHere &&
                        duplicatedRequestItemIds.has(group.requestItemId) ? (
                          <Text style={styles.duplicateHint}>
                            También seleccionado en otro comercio
                          </Text>
                        ) : null}
                        {it.clientDecision === 'accepted' ? (
                          <Text style={[styles.detailAltBadge, styles.detailStockOk]}>
                            Aceptado
                          </Text>
                        ) : it.clientDecision === 'rejected' ? (
                          <Text style={styles.detailAltBadge}>Rechazado</Text>
                        ) : null}
                        {!it.inStock ? (
                          <Text style={styles.detailAltBadge}>
                            {isClientSelectableQuoteItem(it) ? 'Reemplazo sugerido' : 'Sin stock'}
                          </Text>
                        ) : null}
                        {!it.inStock &&
                        !it.alternativeDescription?.trim() &&
                        !it.variantLabel?.trim() ? (
                          <Text style={styles.detailAlt} numberOfLines={2}>
                            Sin alternativa — no se puede seleccionar
                          </Text>
                        ) : null}
                        {it.itemNote ? (
                          <Text style={styles.detailItemNote} numberOfLines={2}>
                            {it.itemNote}
                          </Text>
                        ) : null}
                      </View>
                      <Text style={styles.detailLineTotal}>
                        {formatMoneyAr(it.lineTotal)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            );
          })}
          {card.notes ? (
            <View style={styles.notesBox}>
              <Text style={styles.notesLabel}>Notas / Reemplazos</Text>
              <Text style={styles.notesBody}>{card.notes}</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {!readOnly && !isFeePaid && !isRejected ? (
        <View style={styles.actionsRow}>
          <Pressable
            onPress={onReject}
            disabled={disabledActions || accepting || awaitsFeePayment}
            style={({ pressed }) => [
              styles.rejectBtn,
              (disabledActions || accepting || awaitsFeePayment) && styles.acceptBtnDisabled,
              pressed && !disabledActions && !accepting && styles.acceptBtnPressed,
            ]}
          >
            <Text style={styles.rejectBtnText}>Rechazar toda</Text>
          </Pressable>
          {awaitsFeePayment ? null : (
            <View style={styles.acceptBtnHint}>
              <Text style={styles.acceptBtnHintText}>
                Marcá ítems y usá Continuar al resumen
              </Text>
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
});

function RowLine({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <View style={styles.rowLine}>
      <Text style={[styles.rowLabel, strong && styles.rowLabelStrong]}>{label}</Text>
      <Text style={[styles.rowValue, strong && styles.rowValueStrong]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  list: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
  header: { marginBottom: spacing.md, gap: 8 },
  obraTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text,
  },
  lead: {
    fontSize: 14,
    color: colors.textSecondary,
    lineHeight: 20,
  },
  acceptedBanner: {
    marginTop: 4,
    padding: spacing.sm,
    borderRadius: radii.input,
    backgroundColor: '#E8F5E9',
    color: '#1B5E20',
    fontSize: 13,
    fontWeight: '600',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    paddingHorizontal: 2,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
    backgroundColor: colors.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  sectionCount: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  cardBest: {
    borderColor: colors.primary,
    backgroundColor: '#FFF8F8',
  },
  cardAccepted: {
    borderColor: '#2E7D32',
    backgroundColor: '#F1F8F2',
  },
  bestBadge: {
    alignSelf: 'flex-start',
    marginBottom: 8,
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
    backgroundColor: '#FDECEA',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  acceptedBadge: {
    alignSelf: 'flex-start',
    marginBottom: 8,
    fontSize: 11,
    fontWeight: '800',
    color: '#1B5E20',
    backgroundColor: '#C8E6C9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  rejectedBadge: {
    alignSelf: 'flex-start',
    marginBottom: 8,
    fontSize: 11,
    fontWeight: '800',
    color: colors.error,
    backgroundColor: '#FDECEA',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  featureBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  featureBadge: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.text,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  storeName: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  rubroLine: {
    marginTop: 2,
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  hiddenHint: {
    marginTop: 8,
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    overflow: 'hidden',
  },
  addressLine: {
    marginTop: 8,
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  pinBox: {
    marginTop: 10,
    padding: spacing.sm,
    borderRadius: radii.input,
    backgroundColor: colors.background,
    gap: 6,
  },
  pinLine: {
    fontSize: 14,
    color: colors.text,
    fontWeight: '600',
  },
  pinValue: {
    fontWeight: '900',
    fontSize: 18,
    letterSpacing: 1,
  },
  orderLink: {
    marginTop: 8,
    alignSelf: 'flex-start',
  },
  orderLinkText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.primary,
  },
  workerOrderBtn: {
    marginTop: 12,
    alignSelf: 'stretch',
    minHeight: 48,
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
  },
  workerOrderBtnText: {
    color: '#fff',
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  contactBlock: {
    marginTop: 8,
    gap: 4,
    padding: spacing.sm,
    borderRadius: radii.input,
    backgroundColor: '#E8F5E9',
  },
  revealedLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1B5E20',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  distanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 10,
  },
  distancePin: { fontSize: 14 },
  distanceText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
  hoursRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
    marginTop: 6,
    marginBottom: 12,
  },
  hoursText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  duplicateHint: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
  },
  pendingFeeBox: {
    gap: 8,
  },
  pendingPayBtn: {
    backgroundColor: colors.primary,
    borderRadius: radii.button,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  cartHint: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
    textAlign: 'center',
  },
  totalsBox: {
    backgroundColor: colors.background,
    borderRadius: radii.input,
    padding: spacing.md,
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  totalsHint: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  rowLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  rowLabel: {
    flex: 1,
    fontSize: 13,
    color: colors.textSecondary,
  },
  rowLabelStrong: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  rowValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  rowValueStrong: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  totalDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: 4,
  },
  detailBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: spacing.md,
    paddingVertical: 10,
  },
  detailBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },
  detailPanel: {
    marginTop: 4,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    gap: 10,
  },
  detailGroup: {
    gap: 8,
    paddingBottom: 12,
    marginBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  detailItemHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailItemTitleCol: { flex: 1, gap: 4 },
  detailItemTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  detailItemPrice: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  stockPill: {
    alignSelf: 'flex-start',
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: '#FDECEC',
    color: colors.primary,
    fontSize: 11,
    fontWeight: '800',
  },
  brandChip: {
    alignSelf: 'flex-start',
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: '#F4F4F5',
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  detailBrandRow: {
    marginLeft: 16,
    paddingLeft: 10,
    borderLeftWidth: 2,
    borderLeftColor: '#E4E4E7',
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  detailRowSingle: {
    alignItems: 'center',
  },
  detailRowDisabled: {
    opacity: 0.55,
  },
  detailLeft: { flex: 1, gap: 2 },
  detailDesc: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  detailAltBadge: {
    marginTop: 2,
    alignSelf: 'flex-start',
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
  },
  detailStockOk: {
    color: '#2E7D32',
  },
  detailAlt: {
    marginTop: 2,
    fontSize: 13,
    color: colors.primary,
    fontWeight: '600',
  },
  detailItemNote: {
    marginTop: 2,
    fontSize: 12,
    color: colors.textSecondary,
    fontStyle: 'italic',
  },
  detailQty: {
    fontSize: 12,
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  detailLineTotal: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  notesBox: {
    marginTop: 4,
    padding: spacing.sm,
    borderRadius: radii.input,
    backgroundColor: '#FFF8E1',
  },
  notesLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 4,
  },
  notesBody: {
    fontSize: 13,
    color: colors.text,
    lineHeight: 18,
  },
  acceptBtn: {
    flex: 1,
    backgroundColor: colors.primary,
    borderRadius: radii.button,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  rejectBtn: {
    flex: 0.45,
    borderRadius: radii.button,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  rejectBtnText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
  },
  acceptBtnPressed: { opacity: 0.9 },
  acceptBtnDisabled: { opacity: 0.45 },
  acceptBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  acceptBtnHint: {
    flex: 1,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  acceptBtnHintText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    textAlign: 'center',
  },
  freightToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: spacing.sm,
    paddingVertical: 6,
  },
  freightToggleText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  coordNotice: {
    marginTop: spacing.sm,
    fontSize: 13,
    lineHeight: 18,
    color: colors.text,
    backgroundColor: '#FFF8E8',
    borderRadius: radii.input,
    padding: spacing.sm,
  },
  cartBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: spacing.md,
    gap: 8,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  cartMeta: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
    textAlign: 'center',
  },
  cartBtn: {
    backgroundColor: colors.primary,
    borderRadius: radii.button,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
    gap: spacing.md,
    backgroundColor: colors.background,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    gap: spacing.sm,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  muted: { fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
  warn: { textAlign: 'center', color: colors.textSecondary, fontSize: 15 },
});
