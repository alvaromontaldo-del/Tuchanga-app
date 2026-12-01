import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation, useRoute, useFocusEffect, type RouteProp } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ExpandableText } from '../../components/common/ExpandableText';
import { RecotizacionCard } from '../../components/jobs/RecotizacionCard';
import { ReportarProblemaModal } from '../../components/jobs/ReportarProblemaModal';
import { QuoteMoneySummary } from '../../components/jobs/QuoteMoneySummary';
import {
  CONFORMIDAD_AUTOMATICA_AVISO_CLIENTE,
  CONFORMIDAD_AUTOMATICA_AVISO_TRABAJADOR,
  CONFORMIDAD_NEGATIVA,
  CONFORMIDAD_POSITIVA,
  CONFORMIDAD_PREGUNTA,
  CONFORMIDAD_PROBLEMA,
  CONFORMIDAD_SI,
  DISPUTA_PASO_TRABAJADOR,
  esConformidadTrasReparo,
  textoMotivoDisputa,
  TRABAJO_REPARADO,
  TRABAJO_REPARADO_ESPERA,
  TRABAJO_REPARADO_PREGUNTA,
  SALDO_PAGADO_AL_PROFESIONAL,
  textoVisibleSinSena,
} from '../../constants/serviceCostCopy';
import { colors, radii, spacing, typography } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import { useAppToast } from '../../components/toast/toast';
import { isSupabaseConfigured } from '../../config/supabase';
import { fetchChatLockContext } from '../../services/chatSupabase';
import { isChatWriteLocked } from '../../utils/chatWriteLock';
import { mapChatSendError } from '../../utils/chatErrors';
import { useLeaveRemovedConversation } from '../../hooks/useLeaveRemovedConversation';
import {
  aceptarDisponibilidadOpcion,
  aceptarPrecioCotizado,
  aceptarRecotizacion,
  aplicarSeñaConCredito,
  clienteNotificarPagoOffline,
  clienteResponderConformidad,
  fetchContratacionById,
  fetchDisponibilidadOpciones,
  fetchRecotizaciones,
  fetchWorkerAgendaBusySlots,
  obtenerDireccionCliente,
  obtenerPinCliente,
  proponerDisponibilidadOpciones,
  rechazarDisponibilidad,
  rechazarPrecioCotizado,
  rechazarRecotizacion,
  subscribeContratacionById,
  trabajadorConfirmarRecepcionOffline,
  trabajadorMarcarTrabajoReparado,
  verificarPin,
  type RecotizacionHistorial,
} from '../../services/contratacionesSupabase';
import {
  computeSaldoPendiente,
  type Contratacion,
  type DisponibilidadOpcion,
} from '../../types/contrataciones';
import {
  formatContratacionEstado,
  formatContratacionEstadoPago,
  puedeNotificarSaldoOffline,
} from '../../utils/contratacionStatus';
import { openClientInMaps } from '../../utils/openClientMaps';
import { shouldShowReviewInviteMessage } from '../../utils/reviewInviteVisibility';
import { fetchReviewForJob } from '../../services/quotesSupabase';
import {
  mensajePinBloqueado,
  parsePinBloqueadoHasta,
  resultadoVerificacionPin,
} from '../../utils/pinBloqueo';
import { formatArs, formatMoneyCeilAr } from '../../utils/formatMoney';
import {
  formatWarrantyRevisitConfirmed,
  jobUsesWarrantyRevisitAgenda,
  warrantyRevisitPhase,
} from '../../utils/claimChatActions';
import { recotizacionStatusForRow } from '../../utils/recotizarUi';
import {
  AGENDA_DEFAULT_DURATION_MINUTES,
  agendaPickerFieldForOverlap,
  findAgendaSlotOverlap,
  SlotOverlapError,
  type AgendaOverlapHit,
  type BusyAgendaSlot,
} from '../../utils/agendaSlotOverlap';

const DEFAULT_SLOT_MS = AGENDA_DEFAULT_DURATION_MINUTES * 60 * 1000;

export type DetalleServicioParams = {
  contratacionId: string;
  conversationId?: string;
};

type DetalleRoute = RouteProp<{ DetalleServicio: DetalleServicioParams }, 'DetalleServicio'>;

function toTimeString(d: Date): string {
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}:00`;
}

function toDateIso(d: Date): string {
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${mo}-${day}`;
}

type SlotDraft = {
  id: string;
  fecha: Date;
  horaInicio: Date;
  horaFin: Date;
};

function newSlotDraft(): SlotDraft {
  const now = new Date();
  const fin = new Date(now.getTime() + DEFAULT_SLOT_MS);
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fecha: now,
    horaInicio: now,
    horaFin: fin,
  };
}

function parseTimeParts(time: string): { hours: number; minutes: number } {
  const [h, m] = time.split(':');
  return { hours: Number(h), minutes: Number(m) };
}

function opcionesToSlotDrafts(opciones: DisponibilidadOpcion[]): SlotDraft[] {
  const drafts: SlotDraft[] = [];
  for (const op of opciones ?? []) {
    const fechaRaw = String(op?.fecha_trabajo ?? '');
    const parts = fechaRaw.split('-').map(Number);
    if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) continue;
    if (!op?.hora_inicio || !op?.hora_fin) continue;
    const [y, mo, d] = parts;
    const fecha = new Date(y, mo - 1, d);
    if (Number.isNaN(fecha.getTime())) continue;
    const ini = parseTimeParts(op.hora_inicio);
    const fin = parseTimeParts(op.hora_fin);
    if (!Number.isFinite(ini.hours) || !Number.isFinite(fin.hours)) continue;
    const horaInicio = new Date(fecha);
    horaInicio.setHours(ini.hours, ini.minutes, 0, 0);
    const horaFin = new Date(fecha);
    horaFin.setHours(fin.hours, fin.minutes, 0, 0);
    drafts.push({
      id: op.id || `${y}-${mo}-${d}-${ini.hours}`,
      fecha,
      horaInicio,
      horaFin,
    });
  }
  return drafts;
}

function formatDateDisplay(d: Date): string {
  return d.toLocaleDateString('es-AR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatTimeDisplay(d: Date): string {
  return d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function timeToMinutes(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

function validateSlots(slots: SlotDraft[]): string | null {
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (timeToMinutes(slot.horaFin) <= timeToMinutes(slot.horaInicio)) {
      return `Opción ${i + 1}: la hora de fin debe ser posterior a la de inicio.`;
    }
  }
  return null;
}

type PickerField = 'fecha' | 'horaInicio' | 'horaFin';

function pickerFieldTitle(field: PickerField): string {
  if (field === 'fecha') return 'Elegir fecha';
  if (field === 'horaInicio') return 'Hora de inicio';
  return 'Hora de fin';
}

type DireccionCliente = {
  direccion_texto: string;
  direccion_completa: string | null;
  detalles_ubicacion: string | null;
  lat: number | null;
  lng: number | null;
};

export function DetalleServicioScreen() {
  const navigation = useNavigation();
  const route = useRoute<DetalleRoute>();
  const { contratacionId, conversationId } = route.params;
  const { user } = useAuth();
  const toast = useAppToast();
  const [row, setRow] = useState<Contratacion | null>(null);
  const { recheckRemovedConversation } = useLeaveRemovedConversation(
    conversationId ?? row?.conversation_id ?? null,
    { onlyAfterSeenVisible: true },
  );
  const [recotizaciones, setRecotizaciones] = useState<RecotizacionHistorial[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pinVisible, setPinVisible] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [direccionData, setDireccionData] = useState<DireccionCliente | null>(null);
  const [direccionLista, setDireccionLista] = useState(false);
  const [slots, setSlots] = useState<SlotDraft[]>(() => [newSlotDraft()]);
  const [opcionesAgenda, setOpcionesAgenda] = useState<DisponibilidadOpcion[]>([]);
  const [agendaTodas, setAgendaTodas] = useState<DisponibilidadOpcion[]>([]);
  const [reagendarAbierto, setReagendarAbierto] = useState(false);
  const [picker, setPicker] = useState<{
    slotId: string;
    field: PickerField;
    draft: Date;
  } | null>(null);
  const [problemaOpen, setProblemaOpen] = useState(false);
  const [conformidadAviso, setConformidadAviso] = useState<typeof CONFORMIDAD_POSITIVA | null>(
    null,
  );
  const [clientReviewed, setClientReviewed] = useState(false);
  const [busySlots, setBusySlots] = useState<BusyAgendaSlot[]>([]);
  const [chatWriteLocked, setChatWriteLocked] = useState(false);
  const [agendaFocusSlotId, setAgendaFocusSlotId] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const contentRef = useRef<View>(null);
  const slotRefs = useRef<Record<string, View | null>>({});
  const preserveSlotsRef = useRef(false);

  const openPicker = useCallback(
    (slotId: string, field: PickerField) => {
      const slot = slots.find((s) => s.id === slotId);
      if (!slot) return;
      const value = field === 'fecha' ? slot.fecha : slot[field];
      setPicker({ slotId, field, draft: new Date(value) });
    },
    [slots],
  );

  const applyPicker = useCallback(
    (date: Date) => {
      if (!picker) return;
      setSlots((prev) =>
        prev.map((s) => {
          if (s.id !== picker.slotId) return s;
          const next = { ...s, [picker.field]: date };
          if (picker.field === 'horaInicio') {
            next.horaFin = new Date(date.getTime() + DEFAULT_SLOT_MS);
          }
          return next;
        }),
      );
      setPicker(null);
      setAgendaFocusSlotId(null);
    },
    [picker],
  );

  const focusAgendaSlot = useCallback(
    (slotId: string, field: PickerField) => {
      setAgendaFocusSlotId(slotId);
      const node = slotRefs.current[slotId];
      const content = contentRef.current;
      if (node && content) {
        node.measureLayout(
          content,
          (_x, y) => {
            scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
          },
          () => {},
        );
      }
      openPicker(slotId, field);
    },
    [openPicker],
  );

  const presentAgendaOverlap = useCallback(
    (hit: AgendaOverlapHit) => {
      const slot = slots[hit.proposalIndex];
      preserveSlotsRef.current = true;
      toast.error(hit.message, 'Agenda');
      if (!slot) return;
      focusAgendaSlot(slot.id, agendaPickerFieldForOverlap(toDateIso(slot.fecha), hit.conflict.fecha));
    },
    [focusAgendaSlot, slots, toast],
  );

  const myRole = useMemo(() => {
    if (!row || !user?.id) return null;
    if (row.client_id === user.id) return 'cliente' as const;
    if (row.worker_id === user.id) return 'trabajador' as const;
    return null;
  }, [row, user?.id]);

  const lockConversationId = conversationId ?? row?.conversation_id ?? null;
  useEffect(() => {
    if (!lockConversationId || !isSupabaseConfigured()) {
      setChatWriteLocked(false);
      return;
    }
    let cancelled = false;
    void fetchChatLockContext(lockConversationId)
      .then((ctx) => {
        if (cancelled) return;
        setChatWriteLocked(
          isChatWriteLocked({
            jobsLoaded: ctx != null,
            conversationId: lockConversationId,
            claimContratacionId: ctx?.claimContratacionId ?? null,
            jobs: ctx?.jobs ?? [],
          }),
        );
      })
      .catch(() => {
        if (!cancelled) setChatWriteLocked(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    lockConversationId,
    row?.estado_trabajo,
    row?.estado_pago,
    row?.updated_at,
    row?.conformidad_aceptada,
    row?.is_claim_open,
    row?.claim_status,
    row?.completed_by_worker_at,
  ]);

  const warrantyRevisitAgenda = Boolean(
    row &&
      jobUsesWarrantyRevisitAgenda({
        estadoTrabajo: row.estado_trabajo,
        isClaimOpen: row.is_claim_open,
        claimStatus: row.claim_status,
      }),
  );
  const revisitPhase = useMemo(
    () =>
      warrantyRevisitPhase({
        estadoTrabajo: row?.estado_trabajo,
        isClaimOpen: row?.is_claim_open,
        claimStatus: row?.claim_status,
        claimOpenedAt: row?.claim_opened_at,
        fechaTrabajo: row?.fecha_trabajo,
        horaInicio: row?.hora_inicio,
        horaFin: row?.hora_fin,
        opciones: agendaTodas.map((option) => ({
          id: option.id,
          estado: option.estado,
          fechaTrabajo: option.fecha_trabajo,
          horaInicio: option.hora_inicio,
          horaFin: option.hora_fin,
          createdAt: option.created_at,
        })),
      }),
    [agendaTodas, row],
  );
  const revisitConfirmada = warrantyRevisitAgenda && revisitPhase.phase === 'confirmada';
  const showAgendaForm =
    row?.estado_trabajo === 'precio_aceptado' ||
    (warrantyRevisitAgenda && (!revisitConfirmada || reagendarAbierto));

  const showNotificarPagoOffline = useMemo(() => {
    if (!row || myRole !== 'cliente') return false;
    return puedeNotificarSaldoOffline(row);
  }, [myRole, row]);

  const reload = useCallback(async () => {
    try {
      const data = await fetchContratacionById(contratacionId);
      setRow(data);
      try {
        setRecotizaciones(await fetchRecotizaciones(contratacionId));
      } catch {
        /* se mantiene el historial ya cargado */
      }
      const revisitAgenda = jobUsesWarrantyRevisitAgenda({
        estadoTrabajo: data?.estado_trabajo,
        isClaimOpen: data?.is_claim_open,
        claimStatus: data?.claim_status,
      });
      if (data && (data.estado_trabajo === 'precio_aceptado' || revisitAgenda)) {
        const ops = await fetchDisponibilidadOpciones(contratacionId, !revisitAgenda);
        const propuestas = revisitAgenda ? ops.filter((option) => option.estado === 'propuesta') : ops;
        setAgendaTodas(revisitAgenda ? ops : []);
        setOpcionesAgenda(propuestas);
        if (data.worker_id === user?.id && !preserveSlotsRef.current) {
          setSlots(propuestas.length > 0 ? opcionesToSlotDrafts(propuestas) : [newSlotDraft()]);
        }
      } else {
        setOpcionesAgenda([]);
        setAgendaTodas([]);
      }
      if (data?.worker_id && data.worker_id === user?.id) {
        try {
          setBusySlots(await fetchWorkerAgendaBusySlots(data.worker_id));
        } catch {
          setBusySlots([]);
        }
      } else {
        setBusySlots([]);
      }
    } catch {
      /* red o fila incompleta: se mantiene lo ya cargado */
    }
  }, [contratacionId, user?.id]);

  const canShowDireccionTrabajador = Boolean(
    myRole === 'trabajador' &&
      row &&
      row.estado_pago !== 'pendiente_seña' &&
      row.fecha_trabajo &&
      ['aceptado', 'en_curso', 'pendiente_conformidad'].includes(row.estado_trabajo),
  );

  useEffect(() => {
    if (!canShowDireccionTrabajador || !row?.id) {
      setDireccionData(null);
      setDireccionLista(false);
      return;
    }
    let cancelled = false;
    setDireccionLista(false);
    void obtenerDireccionCliente(row.id)
      .then((d) => {
        if (!cancelled) setDireccionData(d);
      })
      .catch(() => {
        if (!cancelled) setDireccionData(null);
      })
      .finally(() => {
        if (!cancelled) setDireccionLista(true);
      });
    return () => {
      cancelled = true;
    };
  }, [canShowDireccionTrabajador, row?.id]);

  useEffect(() => {
    if (
      myRole !== 'cliente' ||
      row?.estado_pago !== 'seña_pagada' ||
      row.estado_trabajo === 'en_curso'
    ) {
      return;
    }
    let cancelled = false;
    void obtenerPinCliente(row.id)
      .then((pin) => {
        if (!cancelled) setPinVisible(pin);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [myRole, row?.id, row?.estado_pago, row?.estado_trabajo]);

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        await reload();
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    const unsub = subscribeContratacionById(contratacionId, (c) => setRow(c));
    return () => {
      cancelled = true;
      unsub();
    };
  }, [contratacionId, reload]);

  useFocusEffect(
    useCallback(() => {
      if (!isSupabaseConfigured()) return;
      void reload();
      let cancelled = false;
      void fetchReviewForJob(contratacionId)
        .then((review) => {
          if (!cancelled) setClientReviewed(Boolean(review));
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
        preserveSlotsRef.current = false;
      };
    }, [contratacionId, reload]),
  );

  const pinLockUntil = useMemo(
    () => parsePinBloqueadoHasta(row?.pin_bloqueado_hasta),
    [row?.pin_bloqueado_hasta],
  );
  const [pinClock, setPinClock] = useState(0);
  useEffect(() => {
    if (!pinLockUntil) return;
    const wait = pinLockUntil.getTime() - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(() => setPinClock((n) => n + 1), wait + 250);
    return () => clearTimeout(timer);
  }, [pinLockUntil]);
  const pinLocked = useMemo(() => {
    if (!pinLockUntil) return false;
    return pinLockUntil.getTime() > Date.now();
  }, [pinLockUntil, pinClock]);

  const runAction = async (fn: () => Promise<void>, okMsg?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      await reload();
      if (okMsg) toast.success(okMsg, 'Servicio');
    } catch (e) {
      toast.error(
        textoVisibleSinSena(e instanceof Error ? e.message : 'No se pudo completar'),
        'Servicio',
      );
    } finally {
      setBusy(false);
    }
  };

  const onVerificarPin = () => {
    if (busy || pinLocked || !row) return;
    setBusy(true);
    void (async () => {
      let ok: boolean | null = null;
      let error: unknown;
      try {
        ok = await verificarPin(row.id, pinInput);
      } catch (e) {
        error = e;
      }
      try {
        if (ok === true) {
          setPinInput('');
          await reload();
          toast.success('Trabajo en curso', 'Servicio');
          return;
        }
        const fresh = await fetchContratacionById(row.id);
        if (fresh) setRow(fresh);
        const result = resultadoVerificacionPin({
          ok,
          error,
          pinIntentosFallidos: fresh?.pin_intentos_fallidos,
          pinBloqueadoHasta: fresh?.pin_bloqueado_hasta,
        });
        if (result.type === 'ok') return;
        if (result.type === 'bloqueado' && result.hasta && !fresh?.pin_bloqueado_hasta) {
          setRow((prev) =>
            prev
              ? {
                  ...prev,
                  pin_bloqueado_hasta: result.hasta!.toISOString(),
                  pin_intentos_fallidos: Math.max(prev.pin_intentos_fallidos, 5),
                }
              : prev,
          );
        }
        toast.error(textoVisibleSinSena(result.message), 'Servicio');
      } catch (e) {
        toast.error(
          textoVisibleSinSena(e instanceof Error ? e.message : 'No se pudo completar'),
          'Servicio',
        );
      } finally {
        setBusy(false);
      }
    })();
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <ActivityIndicator size="large" color={colors.primary} style={styles.loader} />
      </SafeAreaView>
    );
  }

  if (!row || !myRole) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <View style={styles.center}>
          <Text style={styles.empty}>No se pudo cargar el servicio.</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView ref={scrollRef} contentContainerStyle={styles.content}>
        <View ref={contentRef} collapsable={false}>
        <View style={styles.badgeRow}>
          <Text style={styles.badge}>{formatContratacionEstado(row.estado_trabajo)}</Text>
          <Text style={styles.pagoBadge}>
            {row.estado_pago === 'totalmente_pagado'
              ? 'Pagado'
              : formatContratacionEstadoPago(row.estado_pago)}
          </Text>
        </View>

        {row.service_detail?.trim() ? (
          <ExpandableText
            text={row.service_detail.trim()}
            numberOfLinesCollapsed={3}
            textStyle={styles.detail}
          />
        ) : null}

        {myRole === 'trabajador' ? (
          <QuoteMoneySummary variant="worker" amount={formatArs(row.precio_trabajador)} />
        ) : (
          <QuoteMoneySummary
            variant="client"
            finalAmount={formatMoneyCeilAr(row.precio_final)}
            serviceFee={formatMoneyCeilAr(row.comision_app)}
            balance={formatMoneyCeilAr(
              computeSaldoPendiente(row.precio_final, row.comision_app),
            )}
          />
        )}

        {row.fecha_trabajo ? (
          <Text style={styles.agendaLine}>
            Agenda: {row.fecha_trabajo.split('-').reverse().join('/')}
            {row.hora_inicio && row.hora_fin
              ? ` · ${String(row.hora_inicio).slice(0, 5)} – ${String(row.hora_fin).slice(0, 5)}`
              : ''}
          </Text>
        ) : null}

        {myRole === 'cliente' && row.estado_trabajo === 'precio_cotizado' && !chatWriteLocked ? (
          <View style={styles.actions}>
            <Pressable
              style={[styles.btnGhost, busy && styles.btnDisabled]}
              disabled={busy}
              onPress={() => void runAction(() => rechazarPrecioCotizado(row.id), 'Precio rechazado')}
            >
              <Text style={styles.btnGhostText}>Rechazar precio</Text>
            </Pressable>
            <Pressable
              style={[styles.btnPrimary, busy && styles.btnDisabled]}
              disabled={busy}
              onPress={() => void runAction(() => aceptarPrecioCotizado(row.id), 'Precio aceptado')}
            >
              <Text style={styles.btnPrimaryText}>Aceptar precio</Text>
            </Pressable>
          </View>
        ) : null}

        {revisitConfirmada && revisitPhase.phase === 'confirmada' ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{formatWarrantyRevisitConfirmed(revisitPhase.slot)}</Text>
            {myRole === 'trabajador' && !reagendarAbierto && !chatWriteLocked ? (
              <Pressable
                style={[styles.btnGhost, { marginTop: spacing.sm }]}
                onPress={() => setReagendarAbierto(true)}
                accessibilityRole="button"
                accessibilityLabel="Cambiar horario"
              >
                <Text style={styles.btnGhostText}>Cambiar horario</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {myRole === 'trabajador' && showAgendaForm && !chatWriteLocked ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              {warrantyRevisitAgenda
                ? opcionesAgenda.length > 0
                  ? 'Horarios enviados para la revisión'
                  : 'Proponer horarios para la revisión (hasta 5)'
                : opcionesAgenda.length > 0
                  ? 'Opciones enviadas al cliente'
                  : 'Proponer disponibilidad (hasta 5)'}
            </Text>
            <Text style={styles.hint}>
              {opcionesAgenda.length > 0
                ? 'Podés agregar, quitar o modificar horarios y volver a enviar.'
                : warrantyRevisitAgenda
                  ? 'El cliente elegirá un horario para la revisión de la garantía.'
                  : 'El cliente elegirá una opción o rechazará todas.'}
            </Text>
            {slots.map((slot, index) => (
              <View
                key={slot.id}
                collapsable={false}
                ref={(node) => {
                  slotRefs.current[slot.id] = node;
                }}
                style={[styles.slotCard, agendaFocusSlotId === slot.id && styles.slotCardFocus]}
              >
                <Text style={styles.slotTitle}>Opción {index + 1}</Text>
                <Pressable
                  style={({ pressed }) => [styles.pickerField, pressed && styles.pressed]}
                  onPress={() => openPicker(slot.id, 'fecha')}
                  accessibilityRole="button"
                  accessibilityLabel={`Fecha opción ${index + 1}`}
                >
                  <View style={styles.pickerFieldIcon}>
                    <Ionicons name="calendar-outline" size={20} color={colors.primary} />
                  </View>
                  <View style={styles.pickerFieldBody}>
                    <Text style={styles.pickerFieldLabel}>Fecha</Text>
                    <Text style={styles.pickerFieldValue}>{formatDateDisplay(slot.fecha)}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.pickerField, pressed && styles.pressed]}
                  onPress={() => openPicker(slot.id, 'horaInicio')}
                  accessibilityRole="button"
                  accessibilityLabel={`Hora de inicio opción ${index + 1}`}
                >
                  <View style={styles.pickerFieldIcon}>
                    <Ionicons name="time-outline" size={20} color={colors.primary} />
                  </View>
                  <View style={styles.pickerFieldBody}>
                    <Text style={styles.pickerFieldLabel}>Desde</Text>
                    <Text style={styles.pickerFieldValue}>{formatTimeDisplay(slot.horaInicio)}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.pickerField, pressed && styles.pressed]}
                  onPress={() => openPicker(slot.id, 'horaFin')}
                  accessibilityRole="button"
                  accessibilityLabel={`Hora de fin opción ${index + 1}`}
                >
                  <View style={styles.pickerFieldIcon}>
                    <Ionicons name="time-outline" size={20} color={colors.primary} />
                  </View>
                  <View style={styles.pickerFieldBody}>
                    <Text style={styles.pickerFieldLabel}>Hasta</Text>
                    <Text style={styles.pickerFieldValue}>{formatTimeDisplay(slot.horaFin)}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
                </Pressable>
                {slots.length > 1 ? (
                  <Pressable
                    style={styles.slotRemove}
                    onPress={() => setSlots((prev) => prev.filter((s) => s.id !== slot.id))}
                  >
                    <Text style={styles.slotRemoveText}>Quitar opción</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
            {slots.length < 5 ? (
              <Pressable
                style={[styles.btnGhost, busy && styles.btnDisabled]}
                disabled={busy}
                onPress={() => setSlots((prev) => [...prev, newSlotDraft()])}
              >
                <Text style={styles.btnGhostText}>+ Agregar otra opción</Text>
              </Pressable>
            ) : null}
            <Pressable
              style={[styles.btnPrimary, { marginTop: spacing.sm }, busy && styles.btnDisabled]}
              disabled={busy}
              onPress={() => {
                const validationError = validateSlots(slots);
                if (validationError) {
                  toast.error(validationError, 'Agenda');
                  return;
                }
                const proposals = slots.map((s) => ({
                  fecha: toDateIso(s.fecha),
                  horaInicio: toTimeString(s.horaInicio),
                  horaFin: toTimeString(s.horaFin),
                }));
                const overlap = findAgendaSlotOverlap({
                  proposals,
                  busy: busySlots,
                  excludeContratacionId: row.id,
                });
                if (overlap) {
                  presentAgendaOverlap(overlap);
                  return;
                }
                if (busy) return;
                setBusy(true);
                void (async () => {
                  try {
                    await proponerDisponibilidadOpciones(
                      row.id,
                      proposals.map((s) => ({
                        fechaTrabajo: s.fecha,
                        horaInicio: s.horaInicio,
                        horaFin: s.horaFin,
                      })),
                    );
                    preserveSlotsRef.current = false;
                    setAgendaFocusSlotId(null);
                    toast.success(
                      opcionesAgenda.length > 0 ? 'Disponibilidad actualizada' : 'Disponibilidad enviada',
                      'Agenda',
                    );
                    await reload();
                    if (conversationId) {
                      navigation.goBack();
                    }
                  } catch (e) {
                    if (e instanceof SlotOverlapError) {
                      const slot = slots[e.proposalIndex];
                      preserveSlotsRef.current = true;
                      toast.error(e.message, 'Agenda');
                      if (slot) {
                        focusAgendaSlot(
                          slot.id,
                          agendaPickerFieldForOverlap(toDateIso(slot.fecha), e.conflictFecha),
                        );
                      }
                      return;
                    }
                    toast.error(mapChatSendError(e), 'Agenda');
                  } finally {
                    setBusy(false);
                  }
                })();
              }}
            >
              <Text style={styles.btnPrimaryText}>
                {opcionesAgenda.length > 0 ? 'Reenviar opciones al cliente' : 'Enviar opciones al cliente'}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {myRole === 'cliente' && showAgendaForm && opcionesAgenda.length === 0 ? (
          <Text style={styles.hint}>
            {warrantyRevisitAgenda
              ? 'Los horarios de la revisión aparecen en el chat cuando el profesional los envíe.'
              : 'Las opciones de horario aparecen en el chat cuando el profesional las envíe.'}
          </Text>
        ) : null}

        {myRole === 'trabajador' &&
        row.estado_trabajo === 'aceptado' &&
        row.estado_pago === 'seña_pagada' ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Iniciar trabajo (PIN)</Text>
            {pinLocked && pinLockUntil ? (
              <Text style={styles.pinLock}>{mensajePinBloqueado(pinLockUntil)}</Text>
            ) : null}
            <TextInput
              value={pinInput}
              onChangeText={(t) => setPinInput(t.replace(/\D/g, '').slice(0, 4))}
              keyboardType="number-pad"
              placeholder="0000"
              maxLength={4}
              editable={!pinLocked && !busy}
              style={[styles.pinInput, pinLocked && styles.btnDisabled]}
            />
            <Pressable
              style={[styles.btnPrimary, (busy || pinLocked) && styles.btnDisabled]}
              disabled={busy || pinLocked || pinInput.length < 4}
              onPress={onVerificarPin}
            >
              <Text style={styles.btnPrimaryText}>Verificar PIN</Text>
            </Pressable>
          </View>
        ) : null}

        {canShowDireccionTrabajador ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Dirección del cliente</Text>
            {direccionData ? (
              <>
                <ExpandableText
                  text={[
                    direccionData.direccion_texto,
                    direccionData.detalles_ubicacion
                      ? `Referencias: ${direccionData.detalles_ubicacion}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join('\n')}
                  numberOfLinesCollapsed={3}
                  textStyle={styles.hint}
                />
                <View style={styles.mapRow}>
                  <Pressable
                    style={[styles.btnGhost, styles.mapBtn, busy && styles.btnDisabled]}
                    disabled={busy}
                    onPress={() =>
                      void openClientInMaps({
                        lat: direccionData.lat,
                        lng: direccionData.lng,
                        direccionTexto: direccionData.direccion_texto,
                        direccionCompleta: direccionData.direccion_completa,
                      })
                    }
                  >
                    <Ionicons name="map-outline" size={18} color={colors.primary} />
                    <Text style={styles.btnGhostText}>Abrir en Google Maps</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <Text style={styles.hint}>
                {direccionLista ? 'La dirección no está disponible.' : 'Cargando dirección…'}
              </Text>
            )}
          </View>
        ) : null}

        {myRole && recotizaciones.length > 0
          ? recotizaciones.map((item) => {
              const status = recotizacionStatusForRow({
                rowEstado: item.estado,
                rowId: item.id,
                jobEstado: row.estado_trabajo,
                jobRecotizacionId: row.recotizacion_id,
              });
              return (
                <View key={item.id} style={styles.section}>
                  <RecotizacionCard
                    fill
                    role={myRole}
                    status={status}
                    precioTrabajador={item.precioTrabajadorNuevo}
                    precioTrabajadorAnterior={item.precioTrabajadorAnterior}
                    fundamentos={item.fundamentos}
                    busy={busy}
                    onAccept={() =>
                      void runAction(() => aceptarRecotizacion(row.id), 'Recotización aceptada')
                    }
                    onReject={() =>
                      void runAction(() => rechazarRecotizacion(row.id), 'Recotización rechazada')
                    }
                  />
                </View>
              );
            })
          : myRole &&
              row.estado_trabajo === 'pendiente_pago_diferencia' &&
              row.recotizacion_precio_trabajador != null ? (
            <View style={styles.section}>
              <RecotizacionCard
                fill
                role={myRole}
                status="pendiente"
                precioTrabajador={row.recotizacion_precio_trabajador}
                fundamentos={row.recotizacion_fundamentos ?? ''}
                busy={busy}
                onAccept={() =>
                  void runAction(() => aceptarRecotizacion(row.id), 'Recotización aceptada')
                }
                onReject={() =>
                  void runAction(() => rechazarRecotizacion(row.id), 'Recotización rechazada')
                }
              />
            </View>
          ) : null}

        {row.offline_pago_notificado_at && myRole === 'trabajador' && row.estado_pago !== 'totalmente_pagado' ? (
          <Pressable
            style={[styles.btnPrimary, { marginTop: spacing.md }, busy && styles.btnDisabled]}
            disabled={busy}
            onPress={() => {
              const confirm = () =>
                void runAction(async () => {
                  await trabajadorConfirmarRecepcionOffline(row.id);
                  recheckRemovedConversation('action');
                }, 'Pago offline confirmado');
              if (row.estado_trabajo !== 'finalizado') {
                Alert.alert(
                  '¿Confirmar pago recibido?',
                  'El trabajo aún no está marcado como finalizado. ¿Confirmás que recibiste el pago del saldo?',
                  [
                    { text: 'Cancelar', style: 'cancel' },
                    { text: 'Sí, confirmar', onPress: confirm },
                  ],
                );
                return;
              }
              confirm();
            }}
          >
            <Text style={styles.btnPrimaryText}>Confirmar pago recibido</Text>
          </Pressable>
        ) : null}

        {myRole === 'cliente' && row.estado_trabajo === 'pendiente_conformidad' ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              {esConformidadTrasReparo(row.disputa_motivo)
                ? TRABAJO_REPARADO_PREGUNTA
                : CONFORMIDAD_PREGUNTA}
            </Text>
            <Text style={styles.hint}>{CONFORMIDAD_AUTOMATICA_AVISO_CLIENTE}</Text>
            <View style={styles.actions}>
              <Pressable
                style={[styles.btnGhost, busy && styles.btnDisabled]}
                disabled={busy}
                onPress={() => setProblemaOpen(true)}
              >
                <Text style={styles.btnGhostText}>{CONFORMIDAD_PROBLEMA}</Text>
              </Pressable>
              <Pressable
                style={[styles.btnPrimary, busy && styles.btnDisabled]}
                disabled={busy}
                onPress={() =>
                  void runAction(async () => {
                    await clienteResponderConformidad({ contratacionId: row.id, conforme: true });
                    setConformidadAviso(CONFORMIDAD_POSITIVA);
                    recheckRemovedConversation('action');
                  }, 'Conformidad')
                }
              >
                <Text style={styles.btnPrimaryText}>{CONFORMIDAD_SI}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {conformidadAviso &&
        shouldShowReviewInviteMessage({
          hasReview: clientReviewed,
          text: conformidadAviso.paso,
        }) ? (
          <Text style={styles.hint}>
            Estado: {conformidadAviso.estado}. Próximo paso: {conformidadAviso.paso}
          </Text>
        ) : null}

        {myRole === 'cliente' && row.estado_trabajo === 'disputa' ? (
          <Text style={styles.hint}>
            Estado: {CONFORMIDAD_NEGATIVA.estado}. Próximo paso: {CONFORMIDAD_NEGATIVA.paso}
          </Text>
        ) : null}

        {myRole === 'trabajador' && row.estado_trabajo === 'disputa' ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Estado: {CONFORMIDAD_NEGATIVA.estado}</Text>
            <Text style={styles.hint}>Motivo: {textoMotivoDisputa(row.disputa_motivo)}</Text>
            <Text style={styles.hint}>{DISPUTA_PASO_TRABAJADOR}</Text>
            <Pressable
              style={[styles.btnPrimary, { marginTop: spacing.md }, busy && styles.btnDisabled]}
              disabled={busy}
              onPress={() => {
                Alert.alert(
                  '¿Trabajo reparado?',
                  'El cliente va a confirmar otra vez si el trabajo quedó bien.',
                  [
                    { text: 'Cancelar', style: 'cancel' },
                    {
                      text: TRABAJO_REPARADO,
                      onPress: () =>
                        void runAction(
                          () => trabajadorMarcarTrabajoReparado(row.id),
                          'Le pedimos la conformidad al cliente',
                        ),
                    },
                  ],
                );
              }}
              accessibilityRole="button"
              accessibilityLabel={TRABAJO_REPARADO}
            >
              <Text style={styles.btnPrimaryText}>{TRABAJO_REPARADO}</Text>
            </Pressable>
          </View>
        ) : null}

        {myRole === 'trabajador' && row.estado_trabajo === 'pendiente_conformidad' ? (
          <Text style={styles.hint}>
            {esConformidadTrasReparo(row.disputa_motivo)
              ? TRABAJO_REPARADO_ESPERA
              : 'Marcaste el trabajo como realizado. Esperamos que el cliente confirme si quedó conforme.'}{' '}
            {CONFORMIDAD_AUTOMATICA_AVISO_TRABAJADOR}
          </Text>
        ) : null}

        {showNotificarPagoOffline ? (
          <Pressable
            style={[styles.btnGhost, { marginTop: spacing.md }, busy && styles.btnDisabled]}
            disabled={busy}
            onPress={() =>
              void runAction(() => clienteNotificarPagoOffline(row.id), 'Pago offline notificado')
            }
          >
            <Text style={styles.btnGhostText}>{SALDO_PAGADO_AL_PROFESIONAL}</Text>
          </Pressable>
        ) : null}
        </View>
      </ScrollView>

      <ReportarProblemaModal
        visible={problemaOpen}
        contratacionId={row.id}
        onClose={() => setProblemaOpen(false)}
        onDone={() => void reload()}
      />

      {picker && Platform.OS === 'android' ? (
        <DateTimePicker
          value={picker.draft}
          mode={picker.field === 'fecha' ? 'date' : 'time'}
          display="default"
          minimumDate={picker.field === 'fecha' ? new Date() : undefined}
          is24Hour
          onChange={(e: DateTimePickerEvent, selected?: Date) => {
            // Cerrar primero: si no, Android vuelve a abrir el diálogo (doble Aceptar).
            const field = picker?.field;
            const slotId = picker?.slotId;
            setPicker(null);
            if (e.type === 'dismissed') return;
            if (!selected || !field || !slotId) return;
            setSlots((prev) =>
              prev.map((s) => {
                if (s.id !== slotId) return s;
                const next = { ...s, [field]: selected };
                if (field === 'horaInicio') {
                  next.horaFin = new Date(selected.getTime() + DEFAULT_SLOT_MS);
                  return next;
                }
                return next;
              }),
            );
          }}
        />
      ) : null}

      {picker && Platform.OS === 'ios' ? (
        <Modal
          visible
          transparent
          animationType="fade"
          onRequestClose={() => setPicker(null)}
        >
          <View style={styles.pickerBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setPicker(null)} />
            <View style={styles.pickerCard}>
              <View style={styles.pickerHeader}>
                <Pressable
                  onPress={() => setPicker(null)}
                  style={({ pressed }) => [styles.pickerHeaderBtn, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancelar"
                >
                  <Text style={styles.pickerHeaderBtnText}>Cancelar</Text>
                </Pressable>
                <Text style={styles.pickerTitle}>{pickerFieldTitle(picker.field)}</Text>
                <Pressable
                  onPress={() => applyPicker(picker.draft)}
                  style={({ pressed }) => [styles.pickerHeaderBtn, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Confirmar"
                >
                  <Text style={styles.pickerHeaderBtnText}>Listo</Text>
                </Pressable>
              </View>
              <View style={styles.pickerBodyIos}>
                <DateTimePicker
                  value={picker.draft}
                  mode={picker.field === 'fecha' ? 'date' : 'time'}
                  display="spinner"
                  locale="es-AR"
                  minimumDate={picker.field === 'fecha' ? new Date() : undefined}
                  onChange={(_e, selected) => {
                    if (!selected) return;
                    setPicker((prev) => (prev ? { ...prev, draft: selected } : prev));
                  }}
                />
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
  loader: { marginTop: spacing.xxl },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { ...typography.body, color: colors.textSecondary },
  badgeRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  badge: {
    backgroundColor: '#FEE2E2',
    color: colors.primary,
    fontWeight: '800',
    fontSize: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.input,
  },
  pagoBadge: {
    backgroundColor: '#E5E7EB',
    color: colors.text,
    fontWeight: '700',
    fontSize: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.input,
  },
  detail: { ...typography.body, marginBottom: spacing.md },
  priceLine: { ...typography.body, marginBottom: spacing.xs },
  strong: { fontWeight: '800' },
  agendaLine: { ...typography.body, color: colors.textSecondary, marginVertical: spacing.sm },
  section: { marginTop: spacing.lg },
  sectionTitle: { ...typography.subtitle, marginBottom: spacing.sm },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  btnPrimary: {
    flex: 1,
    backgroundColor: colors.primary,
    borderRadius: radii.button,
    paddingVertical: 14,
    alignItems: 'center',
  },
  btnPrimaryText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  btnGhost: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: radii.button,
    paddingVertical: 14,
    alignItems: 'center',
  },
  btnGhostText: { color: colors.text, fontWeight: '700', fontSize: 15 },
  btnDisabled: { opacity: 0.55 },
  pressed: { opacity: 0.88 },
  pickerField: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
    borderRadius: radii.input,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  pickerFieldIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerFieldBody: { flex: 1 },
  pickerFieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 2,
  },
  pickerFieldValue: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  pickerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  pickerCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.card,
    borderTopRightRadius: radii.card,
    paddingBottom: spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  pickerHeaderBtn: {
    paddingVertical: 8,
    paddingHorizontal: 4,
    minWidth: 72,
  },
  pickerHeaderBtnText: { fontSize: 16, fontWeight: '800', color: colors.primary },
  pickerTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  pickerBodyIos: {
    height: 220,
    justifyContent: 'center',
  },
  pinInput: {
    backgroundColor: colors.surface,
    borderRadius: radii.input,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 8,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  pinLock: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.error,
    marginBottom: spacing.sm,
  },
  hint: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.xs },
  mapRow: { flexDirection: 'row', marginTop: spacing.sm },
  mapBtn: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  slotCard: {
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    padding: spacing.md,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  slotCardFocus: {
    borderColor: colors.primary,
    borderWidth: 2,
  },
  slotTitle: { fontWeight: '800', marginBottom: spacing.sm, color: colors.text },
  slotRemove: { alignSelf: 'flex-start', paddingVertical: 4 },
  slotRemoveText: { color: colors.primary, fontWeight: '700', fontSize: 13 },
});
