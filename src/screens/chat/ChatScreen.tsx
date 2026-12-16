import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useIsFocused, useNavigation } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ensureGalleryPermission, ensureCameraPermission } from '../../utils/mediaPermissions';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppKeyboardAvoidingView } from '../../components/common/AppKeyboardAvoidingView';
import { ConfirmLeaveModal } from '../../components/common/ConfirmLeaveModal';
import { ClickableAvatar } from '../../components/common/ClickableAvatar';
import { ExpandableText } from '../../components/common/ExpandableText';
import { useAppToast } from '../../components/toast/toast';
import { isSupabaseConfigured } from '../../config/supabase';
import { colors, radii, shadows, spacing } from '../../constants/theme';
import { approxDistanceCaption, showChatHeaderSubtitle } from '../../utils/approxDistanceLabel';
import { canShowQuoteStreet } from '../../utils/quoteCardStreet';
import { professionalDisplayNameForClient } from '../../utils/professionalDisplayName';
import { fetchPeerAvatarUrl } from '../../services/profileIdentitySupabase';
import { useAuth } from '../../context/AuthContext';
import { useFeed } from '../../context/FeedContext';
import { useSocket } from '../../context/SocketContext';
import { useUnreadMessages } from '../../context/UnreadMessagesContext';
import { fetchConversationReads } from '../../services/conversationReadsSupabase';
import {
  fetchApproxChatDistanceKm,
  fetchChatLockContext,
  sendMessageSupabase,
  subscribeConversationDistanceTick,
} from '../../services/chatSupabase';
import {
  CHAT_LOCK_NOTICE_CLIENT,
  CHAT_LOCK_NOTICE_WORKER,
  CHAT_LOCK_PLACEHOLDER,
  isChatWriteLocked,
  type ChatLockJob,
} from '../../utils/chatWriteLock';
import { JobAddressBanner } from '../../components/chat/JobAddressBanner';
import {
  IMAGE_BODY_PREVIEW,
  sendChatImageMessageSupabase,
} from '../../services/chatMediaSupabase';
import { ChatStoredImage } from '../../components/chat/ChatStoredImage';
import { OffplatformNotice } from '../../components/chat/OffplatformNotice';
import { ChatReportUserModal } from '../../components/chat/ChatReportUserModal';
import { ChatSafetyOptionsModal } from '../../components/chat/ChatSafetyOptionsModal';
import {
  blockUserInSupabase,
  fetchPeerBlockStatus,
  reportUserInSupabase,
  type ChatReportReasonCode,
  type PeerBlockStatus,
  unblockUserInSupabase,
} from '../../services/chatSecuritySupabase';
import { deleteConversation, loadMessages, subscribeChatMessages } from '../../services/messaging';
import { useLeaveRemovedConversation } from '../../hooks/useLeaveRemovedConversation';
import {
  createQuote,
  createReview,
  fetchConversationParticipants,
  fetchQuotesByConversation,
  fetchReviewForConversation,
  fetchReviewForJob,
  chatQuoteFromMessageMetadata,
  rechazarPrecioCotizado,
  subscribeQuotes,
  type ChatQuote,
  type QuoteStatus,
} from '../../services/quotesSupabase';
import { conversationAllowsMaterialsList } from '../../services/tradeMaterialsFlag';
import { postPinWorkerChatCopy } from '../../utils/postPinWorkUi';
import {
  quoteWarrantyLabel,
  WARRANTY_DAYS_MAX,
  WARRANTY_DAYS_MIN,
  warrantyDaysError,
} from '../../utils/warrantyDays';
import { listKey } from '../../utils/safeAsync';
import {
  completeJob,
  fetchLatestJobByConversation,
  subscribeJobsByConversation,
  type ServiceJob,
} from '../../services/serviceJobsSupabase';
import { AgendaOpcionesCliente } from '../../components/servicios/AgendaOpcionesCliente';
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
  COSTO_SERVICIO_LABEL,
  COSTO_SERVICIO_PAGADO,
  SALDO_PAGADO_AL_PROFESIONAL,
  textoVisibleSinSena,
} from '../../constants/serviceCostCopy';
import {
  aceptarDisponibilidadOpcion,
  aceptarPrecioCotizado,
  clienteNotificarPagoOffline,
  clienteResponderConformidad,
  trabajadorConfirmarRecepcionOffline,
  trabajadorMarcarTrabajoReparado,
  fetchContratacionesByConversation,
  fetchDisponibilidadOpciones,
  aceptarRecotizacion,
  fetchRecotizaciones,
  obtenerDireccionCliente,
  obtenerPinCliente,
  rechazarDisponibilidad,
  rechazarRecotizacion,
  recotizarEnCurso,
  editarCotizacion,
  type RecotizacionHistorial,
} from '../../services/contratacionesSupabase';
import type { DisponibilidadOpcion } from '../../types/contrataciones';
import { openPagoCheckout } from '../../navigation/openPagoCheckout';
import { crearPreferenciaSeña, sincronizarSeñaSiPendiente } from '../../services/pagosMercadoPago';
import { computeSaldoPendiente } from '../../types/contrataciones';
import { ESTADOS_PUEDEN_NOTIFICAR_SALDO } from '../../utils/contratacionStatus';
import {
  claimChatActions,
  formatWarrantyRevisitConfirmed,
  jobUsesWarrantyRevisitAgenda,
  warrantyRevisitPhase,
  type ClaimChatJob,
  type WarrantyRevisitSlot,
} from '../../utils/claimChatActions';
import {
  CHAT_CERRADO_POR_RECLAMO,
  CHAT_CERRADO_POR_RECLAMO_DETALLE,
} from '../../utils/claimChatVisibility';
import { getSystemEvent, shouldRenderSystemMessageInChat } from '../../utils/chatSystemMessages';
import {
  shouldShowReviewInvite,
  shouldShowReviewInviteMessage,
} from '../../utils/reviewInviteVisibility';
import {
  isRecotizacionProposalEvent,
  quoteChipForJob,
  readMetaNumber,
  readMetaString,
  recotizacionLiveStatus,
  recotizacionResponseById,
  recotizarAmountError,
  recotizarFundamentosError,
  resolvePrecioTrabajadorAnterior,
  serviceFeePayBarCopy,
} from '../../utils/recotizarUi';
import {
  dedupeMaterialServiceFeePaidMessages,
  isMaterialFeePaidLegend,
  materialFeeLegendVisibleToRole,
} from '../../utils/materialFeePaidChat';
import {
  EMPTY_SERVICE_QUOTE,
  recotizarDraftIsDirty,
  serviceQuoteIsDirty,
  type ServiceQuoteFields,
} from '../../utils/quoterLeaveGuard';
import { materialQuoteChatCard } from '../../utils/materialQuoteVisibility';
import { fetchMaterialQuoteStatuses } from '../../services/clientQuotesSupabase';
import { newRandomUserId } from '../../utils/stableUserId';
import { mapChatSendError } from '../../utils/chatErrors';
import { offplatformSubmitText } from '../../utils/offplatformContact';
import {
  CHAT_MESSAGE_LIST_MIN_HEIGHT,
  shouldMountChatMessageList,
  splitChatBodyHeight,
} from '../../utils/chatReviewLayout';
import { setActiveConversationForNotifications } from '../../services/chatFocus';
import {
  amountToArsInput,
  formatArs,
  formatMoneyCeilAr,
  maskArsInput,
  parseArsInput,
} from '../../utils/formatMoney';

export type ChatScreenParams = {
  conversationId: string;
  /** Nombre para mostrar del otro participante (cliente o profesional). */
  otherDisplayName: string;
  /** Línea secundaria del encabezado, ej. "Profesional · Plomería" o "Cliente". */
  headerSubtitle: string;
  /** Si el otro participante es un profesional, su userId/UUID para abrir su perfil. */
  workerId?: string;
  /** Foto de perfil del otro (cliente o profesional). Si falta, el chat la pide. */
  otherAvatarUrl?: string | null;
  /** Abierto desde Trabajos contratados: volver a esa pantalla, no a Mensajes. */
  backToContractedWork?: boolean;
};

type UiMessage = {
  id: string;
  conversation_id: string;
  sender_id: string;
  text: string;
  status: string;
  created_at: string;
  clientMessageId?: string | null;
  type?: 'text' | 'budget' | 'quotation' | 'system' | 'image';
  metadata?: Record<string, unknown>;
  optimistic?: boolean;
};

function formatTime(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function firstNameOnly(name: string): string {
  const s = (name ?? '').replace(/[\r\n\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return 'Usuario';
  const parts = s.split(' ').filter(Boolean);
  return parts[0] ?? 'Usuario';
}

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

function peerAvatarAccessibilityLabel(role: 'cliente' | 'trabajador' | null | undefined): string {
  if (role === 'trabajador') return 'Ver foto de perfil del cliente';
  if (role === 'cliente') return 'Ver foto de perfil del profesional';
  return 'Ver foto de perfil ampliada';
}

/** Lista invertida: mensajes más nuevos al inicio del array (índice 0 = abajo en pantalla). */
function mergeIncomingMessage(prev: UiMessage[], msg: UiMessage): UiMessage[] {
  if (prev.some((p) => p.id === msg.id)) return prev;
  const cmid = msg.clientMessageId;
  if (cmid) {
    const i = prev.findIndex((p) => p.clientMessageId === cmid || p.id === cmid);
    if (i >= 0) {
      const next = [...prev];
      next[i] = { ...msg, optimistic: false };
      return next;
    }
  }
  return [{ ...msg, optimistic: false }, ...prev];
}

function patchUpdatedMessage(prev: UiMessage[], msg: UiMessage): UiMessage[] {
  const i = prev.findIndex((p) => p.id === msg.id);
  if (i < 0) return mergeIncomingMessage(prev, msg);
  const next = [...prev];
  next[i] = {
    ...next[i],
    ...msg,
    text: msg.text ?? next[i].text,
    metadata: msg.metadata ?? next[i].metadata,
    optimistic: false,
  };
  return next;
}

function normalizeMessageMetadata(
  metadata: Record<string, unknown> | string | null | undefined,
): Record<string, unknown> {
  if (!metadata) return {};
  if (typeof metadata === 'string') {
    try {
      const parsed = JSON.parse(metadata) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
    return {};
  }
  return metadata;
}

function materialQuoteRequestKey(meta: Record<string, unknown>): string {
  return String(
    meta.request_id ?? meta.materialListId ?? meta.requestId ?? '',
  ).trim();
}

function isMaterialQuoteMessage(m: {
  type?: string;
  metadata?: Record<string, unknown> | string | null;
}): { meta: Record<string, unknown>; requestKey: string } | null {
  const meta = normalizeMessageMetadata(m.metadata);
  if (meta.hidden === true || meta.hidden === 'true') return null;
  const kind = String(meta.kind ?? '').trim();
  if (kind !== 'material_quote') return null;
  if (m.type && m.type !== 'quotation' && m.type !== 'budget') return null;
  return { meta, requestKey: materialQuoteRequestKey(meta) };
}

type Props = {
  conversationId: string;
  otherDisplayName: string;
  headerSubtitle: string;
  workerId?: string;
  otherAvatarUrl?: string | null;
  backToContractedWork?: boolean;
};

export function ChatScreen({
  conversationId,
  otherDisplayName,
  headerSubtitle,
  workerId,
  otherAvatarUrl,
  backToContractedWork,
}: Props) {
  const navigation = useNavigation<any>();
  const chatFocused = useIsFocused();
  const chatFocusedRef = useRef(chatFocused);
  chatFocusedRef.current = chatFocused;
  const leaveChat = useCallback(() => {
    if (backToContractedWork) {
      navigation.navigate('ContractedWorkOrders');
      return;
    }
    navigation.goBack();
  }, [backToContractedWork, navigation]);
  const { recheckRemovedConversation, suppressRemovedConversationNotice } =
    useLeaveRemovedConversation(conversationId);
  const recheckRemovedRef = useRef(recheckRemovedConversation);
  recheckRemovedRef.current = recheckRemovedConversation;
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { refresh: refreshFeed, updateWorkerRatings } = useFeed();

  /** KAV debajo del SafeArea top: no sumar insets.top otra vez (evita hueco sobre teclado). */
  const keyboardVerticalOffset = Platform.OS === 'ios' ? 48 : 0;
  const toast = useAppToast();
  const {
    markConversationRead,
    setActiveConversationId,
    reconcileInboxFromServer,
    ingestInboxMessage,
  } = useUnreadMessages();
  const { socket, connected } = useSocket();
  const listRef = useRef<FlatList<UiMessage>>(null);
  const footerScrollRef = useRef<ScrollView>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [attachingImage, setAttachingImage] = useState(false);
  const [previewImageMeta, setPreviewImageMeta] = useState<Record<string, unknown> | null>(null);
  const [peerReadAt, setPeerReadAt] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [participants, setParticipants] = useState<{
    clientId: string;
    workerId: string;
    myRole: 'cliente' | 'trabajador';
    primaryTrade: string | null;
  } | null>(null);
  const [materialsAllowed, setMaterialsAllowed] = useState(true);
  const [approxDistanceKm, setApproxDistanceKm] = useState<string | null>(null);
  const [peerAvatarUrl, setPeerAvatarUrl] = useState<string | null>(
    otherAvatarUrl?.trim() || null,
  );
  const [blockStatus, setBlockStatus] = useState<PeerBlockStatus>({
    iBlockedThem: false,
    theyBlockedMe: false,
  });
  const [blockStatusLoading, setBlockStatusLoading] = useState(false);
  const [safetyMenuOpen, setSafetyMenuOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [blockActionBusy, setBlockActionBusy] = useState(false);

  const myId = user?.id ?? '';
  const viewingProfessional = Boolean(workerId) || participants?.myRole === 'cliente';
  const displayName = useMemo(() => {
    if (viewingProfessional) return professionalDisplayNameForClient(otherDisplayName);
    return firstNameOnly(otherDisplayName);
  }, [otherDisplayName, viewingProfessional]);
  const distanceCaption = useMemo(() => {
    if (participants?.myRole !== 'trabajador') return null;
    return approxDistanceCaption(approxDistanceKm);
  }, [approxDistanceKm, participants?.myRole]);
  const headerSubtitleVisible = showChatHeaderSubtitle(headerSubtitle, distanceCaption);

  const otherUserId = useMemo(() => {
    if (!participants) return null;
    return participants.myRole === 'cliente' ? participants.workerId : participants.clientId;
  }, [participants]);

  const chatBlocked = blockStatus.iBlockedThem || blockStatus.theyBlockedMe;
  // El hilo sale de Mensajes cuando el servidor pone deleted_at. No se aplica acá la regla vieja de #55.
  const chatClosedByClaim = false;
  const claimLockLoading = false;

  const refreshBlockStatus = useCallback(async () => {
    if (!otherUserId || !isSupabaseConfigured()) {
      setBlockStatus({ iBlockedThem: false, theyBlockedMe: false });
      return;
    }
    setBlockStatusLoading(true);
    try {
      const status = await fetchPeerBlockStatus(otherUserId);
      setBlockStatus(status);
    } catch {
      setBlockStatus({ iBlockedThem: false, theyBlockedMe: false });
    } finally {
      setBlockStatusLoading(false);
    }
  }, [otherUserId]);

  useEffect(() => {
    void refreshBlockStatus();
  }, [refreshBlockStatus]);

  const handleBlockUser = useCallback(() => {
    if (!otherUserId) return;
    Alert.alert(
      'Bloquear usuario',
      'No vas a poder enviarle mensajes. Podés desbloquearlo cuando quieras desde este chat.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Bloquear',
          style: 'destructive',
          onPress: () => {
            setBlockActionBusy(true);
            void (async () => {
              try {
                await blockUserInSupabase(otherUserId);
                setBlockStatus({ iBlockedThem: true, theyBlockedMe: false });
                toast.success('Usuario bloqueado.', 'Listo');
              } catch (e) {
                toast.error(e instanceof Error ? e.message : 'No se pudo bloquear', 'Bloqueo');
              } finally {
                setBlockActionBusy(false);
              }
            })();
          },
        },
      ],
    );
  }, [otherUserId, toast]);

  const handleUnblockUser = useCallback(() => {
    if (!otherUserId) return;
    setBlockActionBusy(true);
    void (async () => {
      try {
        await unblockUserInSupabase(otherUserId);
        setBlockStatus({ iBlockedThem: false, theyBlockedMe: false });
        toast.success('Usuario desbloqueado.', 'Listo');
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'No se pudo desbloquear', 'Desbloqueo');
      } finally {
        setBlockActionBusy(false);
      }
    })();
  }, [otherUserId, toast]);

  const handleSubmitReport = useCallback(
    (reasonCode: ChatReportReasonCode) => {
      if (!otherUserId) return;
      setReportSubmitting(true);
      void (async () => {
        try {
          await reportUserInSupabase({
            reportedUserId: otherUserId,
            conversationId,
            reason: reasonCode,
          });
          setReportModalOpen(false);
          toast.success('Reporte enviado. Lo revisaremos.', 'Gracias');
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'No se pudo enviar el reporte', 'Reporte');
        } finally {
          setReportSubmitting(false);
        }
      })();
    },
    [conversationId, otherUserId, toast],
  );

  const profileWorkerId = useMemo(() => {
    if (workerId) return workerId;
    if (participants?.myRole === 'cliente') return participants.workerId;
    return null;
  }, [workerId, participants]);

  const openWorkerProfile = useCallback(() => {
    const id = profileWorkerId;
    if (!id) {
      toast.warning('No se pudo abrir el perfil del profesional.', 'Perfil');
      return;
    }
    navigation.navigate('WorkerProfile', { workerId: id, conversationId });
  }, [conversationId, navigation, profileWorkerId, toast]);

  const [quotes, setQuotes] = useState<ChatQuote[]>([]);
  const [quoteBusy, setQuoteBusy] = useState<QuoteStatus | 'none'>('none');
  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [quoteSubmitting, setQuoteSubmitting] = useState(false);
  // El toast queda detrás del Modal: el error del envío se muestra dentro del modal.
  const [quoteSubmitError, setQuoteSubmitError] = useState<string | null>(null);
  const [quoteNetAmount, setQuoteNetAmount] = useState(0);
  const [quoteNetText, setQuoteNetText] = useState('');
  const [quoteDetail, setQuoteDetail] = useState('');
  const [recotizarModalOpen, setRecotizarModalOpen] = useState(false);
  const [recotizarText, setRecotizarText] = useState('');
  const [recotizarAmount, setRecotizarAmount] = useState(0);
  const [recotizarFundamentos, setRecotizarFundamentos] = useState('');
  const [recotizarSubmitting, setRecotizarSubmitting] = useState(false);
  const [recotizarBusy, setRecotizarBusy] = useState(false);
  const [incluyeGarantia, setIncluyeGarantia] = useState(false);
  const [warrantyDaysText, setWarrantyDaysText] = useState('');
  const warrantyDaysNum = useMemo(() => {
    const digits = warrantyDaysText.replace(/\D/g, '');
    if (!digits) return null;
    const n = Number(digits);
    return Number.isInteger(n) ? n : null;
  }, [warrantyDaysText]);
  const warrantyError = useMemo(
    () => warrantyDaysError(incluyeGarantia, warrantyDaysNum),
    [incluyeGarantia, warrantyDaysNum],
  );
  const [replacesQuoteId, setReplacesQuoteId] = useState<string | null>(null);
  const [editingQuoteId, setEditingQuoteId] = useState<string | null>(null);
  const [quoterLeaveOpen, setQuoterLeaveOpen] = useState(false);
  const quoteBaselineRef = useRef<ServiceQuoteFields>(EMPTY_SERVICE_QUOTE);
  const quoteModalOpenRef = useRef(false);
  const recotizarModalOpenRef = useRef(false);
  const quoteSubmittingRef = useRef(false);
  const recotizarSubmittingRef = useRef(false);
  const allowQuoterLeaveRef = useRef(false);
  const pendingNavLeaveRef = useRef<unknown>(null);
  const quoterLeaveKindRef = useRef<'quote' | 'recotizar' | null>(null);
  const closeQuoteRef = useRef<() => void>(() => {});
  const closeRecotizarRef = useRef<() => void>(() => {});
  const quoteDirtyRef = useRef<() => boolean>(() => false);
  const recotizarDirtyRef = useRef<() => boolean>(() => false);
  quoteModalOpenRef.current = quoteModalOpen;
  recotizarModalOpenRef.current = recotizarModalOpen;
  quoteSubmittingRef.current = quoteSubmitting;
  recotizarSubmittingRef.current = recotizarSubmitting;

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!chatFocusedRef.current) return false;
      if (!quoteModalOpenRef.current && !recotizarModalOpenRef.current) return false;
      if (quoteModalOpenRef.current) closeQuoteRef.current();
      else closeRecotizarRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    return navigation.addListener('beforeRemove', (e: { preventDefault: () => void; data?: { action?: unknown } }) => {
      if (allowQuoterLeaveRef.current) return;
      if (quoteSubmittingRef.current || recotizarSubmittingRef.current) return;
      const dirty =
        (quoteModalOpenRef.current && quoteDirtyRef.current()) ||
        (recotizarModalOpenRef.current && recotizarDirtyRef.current());
      if (!dirty) return;
      e.preventDefault();
      pendingNavLeaveRef.current = e?.data?.action ?? null;
      quoterLeaveKindRef.current = null;
      setQuoterLeaveOpen(true);
    });
  }, [navigation]);
  const [materialQuotesByRequest, setMaterialQuotesByRequest] = useState<Map<
    string,
    { status: string; storeId: string }[]
  > | null>(null);
  const [materialQuoteTick, setMaterialQuoteTick] = useState(0);
  const [job, setJob] = useState<ServiceJob | null>(null);
  const [conversationJobs, setConversationJobs] = useState<ClaimChatJob[]>([]);
  const [conversationJobsReady, setConversationJobsReady] = useState(false);
  const [lockJobs, setLockJobs] = useState<ChatLockJob[]>([]);
  const [lockJobsReady, setLockJobsReady] = useState(false);
  const [claimThreadId, setClaimThreadId] = useState<string | null>(null);
  const [quoteStreet, setQuoteStreet] = useState<string | null>(null);
  const [recotizaciones, setRecotizaciones] = useState<RecotizacionHistorial[]>([]);
  const [clientPin, setClientPin] = useState<string | null>(null);
  const [review, setReview] = useState<Awaited<ReturnType<typeof fetchReviewForJob>>>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewSending, setReviewSending] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  /** Foco del comentario de reseña: no desmonta el historial; solo compacta el pie. */
  const [reviewInputFocused, setReviewInputFocused] = useState(false);
  const [chatBodyHeight, setChatBodyHeight] = useState(0);
  const [footerContentHeight, setFooterContentHeight] = useState(0);
  const [agendaOpciones, setAgendaOpciones] = useState<DisponibilidadOpcion[]>([]);
  const [revisitConfirmada, setRevisitConfirmada] = useState<WarrantyRevisitSlot | null>(null);
  const [agendaBusy, setAgendaBusy] = useState(false);
  const [saldoBusy, setSaldoBusy] = useState(false);
  const [problemaOpen, setProblemaOpen] = useState(false);
  const [conformidadBusy, setConformidadBusy] = useState(false);
  const [reparadoBusy, setReparadoBusy] = useState(false);
  const [conformidadAviso, setConformidadAviso] = useState<typeof CONFORMIDAD_POSITIVA | null>(
    null,
  );
  const jobRef = useRef(job);
  const participantsRef = useRef(participants);
  jobRef.current = job;
  participantsRef.current = participants;

  const quoteNetNum = useMemo(() => Math.max(0, Math.floor(quoteNetAmount)), [quoteNetAmount]);

  const quoteById = useMemo(() => {
    const m = new Map<string, ChatQuote>();
    for (const q of quotes) m.set(q.id, q);
    return m;
  }, [quotes]);

  const canPaySeña = Boolean(
    job &&
      participants?.myRole === 'cliente' &&
      job.payment_status === 'PENDING' &&
      job.estado_trabajo === 'aceptado',
  );
  const showPay = canPaySeña;
  const showClientPinBar = Boolean(
    job &&
      participants?.myRole === 'cliente' &&
      job.payment_status === 'PAID' &&
      job.estado_trabajo === 'aceptado',
  );
  const claimDecision = useMemo(() => {
    const focusSeed: ClaimChatJob[] = job
      ? [
          {
            id: job.id,
            estadoTrabajo: job.estado_trabajo,
            isClaimOpen: job.is_claim_open,
            claimStatus: job.claim_status,
          },
        ]
      : [];
    // Hasta leer el resto del hilo no se ocultan Materiales ni Cotizar:
    // otro trabajo vivo del mismo chat tiene que conservarlas.
    const jobs = !conversationJobsReady
      ? focusSeed
      : conversationJobs.length
        ? conversationJobs
        : focusSeed;
    const decision = claimChatActions({ focusJobId: job?.id ?? null, jobs });
    if (!conversationJobsReady) {
      return { ...decision, blockOwnQuote: false };
    }
    return decision;
  }, [conversationJobs, conversationJobsReady, job]);
  const chatWriteLocked = isChatWriteLocked({
    jobsLoaded: lockJobsReady,
    conversationId,
    claimContratacionId: claimThreadId,
    jobs: lockJobs,
  });
  const claimLocksQuote = claimDecision.blockOwnQuote;
  const claimAgenda = claimDecision.showAgenda;
  const revisitConfirmadaVisible = Boolean(
    claimAgenda && revisitConfirmada && agendaOpciones.length === 0,
  );
  const showWorkerAvailabilityBar = Boolean(
    job &&
      participants?.myRole === 'trabajador' &&
      !revisitConfirmadaVisible &&
      (job.estado_trabajo === 'precio_aceptado' || claimAgenda) &&
      agendaOpciones.length === 0,
  );
  const showWorkerAgendaSentBar = Boolean(
    job &&
      participants?.myRole === 'trabajador' &&
      (job.estado_trabajo === 'precio_aceptado' || claimAgenda) &&
      agendaOpciones.length > 0,
  );
  const showClientWaitingAvailabilityBar = Boolean(
    job &&
      participants?.myRole === 'cliente' &&
      !revisitConfirmadaVisible &&
      (job.estado_trabajo === 'precio_aceptado' || claimAgenda) &&
      agendaOpciones.length === 0,
  );
  const showClientAgendaBar = Boolean(
    job &&
      participants?.myRole === 'cliente' &&
      (job.estado_trabajo === 'precio_aceptado' || claimAgenda) &&
      agendaOpciones.length > 0,
  );
  const showWorkerJobBar = Boolean(
    job &&
      participants?.myRole === 'trabajador' &&
      job.estado_trabajo === 'en_curso' &&
      job.payment_status === 'PAID' &&
      !showWorkerAvailabilityBar &&
      !showWorkerAgendaSentBar,
  );
  const showWorkerSeñaPagadaBar = Boolean(
    job &&
      participants?.myRole === 'trabajador' &&
      job.estado_trabajo === 'aceptado' &&
      job.payment_status === 'PAID' &&
      !showWorkerAvailabilityBar &&
      !showWorkerAgendaSentBar,
  );
  const workerJobPaid = Boolean(job?.payment_status === 'PAID');
  const saldoPendiente = job ? computeSaldoPendiente(job.amount, job.seña) : 0;
  const showClientSaldoPagadoBar = Boolean(
    job &&
      participants?.myRole === 'cliente' &&
      ESTADOS_PUEDEN_NOTIFICAR_SALDO.includes(job.estado_trabajo) &&
      job.estado_pago === 'seña_pagada' &&
      !job.offline_pago_notificado_at &&
      saldoPendiente > 0,
  );
  const showClientSaldoEsperandoBar = Boolean(
    job &&
      participants?.myRole === 'cliente' &&
      ESTADOS_PUEDEN_NOTIFICAR_SALDO.includes(job.estado_trabajo) &&
      job.offline_pago_notificado_at &&
      job.estado_pago === 'seña_pagada',
  );
  const showWorkerSaldoRecibidoBar = Boolean(
    job &&
      participants?.myRole === 'trabajador' &&
      ESTADOS_PUEDEN_NOTIFICAR_SALDO.includes(job.estado_trabajo) &&
      job.offline_pago_notificado_at &&
      job.estado_pago === 'seña_pagada',
  );
  const showReviewInvite = shouldShowReviewInvite({
    hasReview: Boolean(review),
    justSubmitted: reviewSubmitted,
  });
  const showReviewForm = Boolean(
    job &&
      participants?.myRole === 'cliente' &&
      job.estado_trabajo === 'finalizado' &&
      showReviewInvite,
  );
  const showClientConformidadBar = Boolean(
    job &&
      participants?.myRole === 'cliente' &&
      job.estado_trabajo === 'pendiente_conformidad' &&
      job.conformidad_aceptada !== true,
  );
  const showWorkerConformidadBar = Boolean(
    job &&
      participants?.myRole === 'trabajador' &&
      job.estado_trabajo === 'pendiente_conformidad',
  );
  const showClientDisputaBar = Boolean(
    job && participants?.myRole === 'cliente' && job.estado_trabajo === 'disputa',
  );
  const showWorkerDisputaBar = Boolean(
    job && participants?.myRole === 'trabajador' && job.estado_trabajo === 'disputa',
  );

  useEffect(() => {
    if (!isSupabaseConfigured() || !job?.id) {
      setRecotizaciones([]);
      return;
    }
    let cancelled = false;
    void fetchRecotizaciones(job.id)
      .then((rows) => {
        if (!cancelled) setRecotizaciones(rows);
      })
      .catch(() => {
        /* el metadata nuevo igual trae el monto anterior */
      });
    return () => {
      cancelled = true;
    };
  }, [job?.id, job?.recotizacion_id, job?.estado_trabajo, job?.precio_trabajador]);

  const recotizacionesById = useMemo(() => {
    const map = new Map<string, RecotizacionHistorial>();
    for (const row of recotizaciones) map.set(row.id, row);
    return map;
  }, [recotizaciones]);

  const recotizacionResponses = useMemo(
    () => recotizacionResponseById(messages),
    [messages],
  );

  const quoteStreetGate = canShowQuoteStreet({
    role: participants?.myRole,
    quoteId: job?.id,
    jobId: job?.id,
    estadoPago: job?.estado_pago,
    estadoTrabajo: job?.estado_trabajo,
    fechaTrabajo: job?.fecha_trabajo,
  });

  useEffect(() => {
    if (!quoteStreetGate || !job?.id) {
      setQuoteStreet(null);
      return;
    }
    let cancelled = false;
    void obtenerDireccionCliente(job.id)
      .then((direccion) => {
        if (!cancelled) setQuoteStreet(direccion.direccion_texto.trim() || null);
      })
      .catch(() => {
        if (!cancelled) setQuoteStreet(null);
      });
    return () => {
      cancelled = true;
    };
  }, [quoteStreetGate, job?.id]);

  useEffect(() => {
    if (!showClientPinBar || !job?.id) {
      setClientPin(null);
      return;
    }
    let cancelled = false;
    void obtenerPinCliente(job.id)
      .then((pin) => {
        if (!cancelled) setClientPin(pin);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showClientPinBar, job?.id, job?.payment_status]);

  // Revalidación puntual: si la cotización del job ya fue marcada como completada,
  // refetch del job para que el cliente reciba el work_status actualizado sin polling.
  useEffect(() => {
    if (!isSupabaseConfigured() || !conversationId) return;
    if (!job) return;
    if (job.work_status !== 'PENDING') return;
    const q = quoteById.get(job.quote_id);
    if (!q?.completed_at) return;
    void fetchLatestJobByConversation(conversationId)
      .then((j) => setJob(j))
      .catch(() => {});
  }, [conversationId, job?.id, job?.work_status, job?.quote_id, quoteById]);

  const hasActiveQuote = useMemo(() => quotes.some((q) => q.status === 'pending'), [quotes]);
  const hasActiveJob = useMemo(() => Boolean(job && job.work_status === 'PENDING'), [job]);
  const quoteChip = useMemo(() => {
    const chip = quoteChipForJob({
      role: participants?.myRole ?? null,
      estadoTrabajo: job?.estado_trabajo ?? null,
      hasActiveJob,
    });
    if (chatWriteLocked) return { ...chip, disabled: true };
    if (!claimLocksQuote) return chip;
    return { ...chip, disabled: true };
  }, [chatWriteLocked, claimLocksQuote, hasActiveJob, job?.estado_trabajo, participants?.myRole]);
  const latestRejected = useMemo(() => {
    const rejected = quotes.filter((q) => q.status === 'rejected');
    return rejected.length ? rejected[rejected.length - 1] : null;
  }, [quotes]);

  const latestQuoteAny = useMemo(() => (quotes.length ? quotes[quotes.length - 1] : null), [quotes]);
  // "Cotizar" debe permanecer activo; solo evitamos doble envío con `quoteSubmitting`.

  function onChangeQuoteNetText(text: string) {
    const masked = maskArsInput(text);
    setQuoteNetText(masked);
    const parsed = parseArsInput(masked);
    const next = parsed == null ? 0 : Math.min(parsed, 999_999_999);
    setQuoteNetAmount(Number.isFinite(next) ? next : 0);
  }

  function onChangeRecotizarText(text: string) {
    const masked = maskArsInput(text);
    setRecotizarText(masked);
    const parsed = parseArsInput(masked);
    const next = parsed == null ? 0 : Math.min(parsed, 999_999_999);
    setRecotizarAmount(Number.isFinite(next) ? next : 0);
  }

  function respondRecotizacion(action: 'accept' | 'reject') {
    if (!job || recotizarBusy) return;
    setRecotizarBusy(true);
    void (async () => {
      try {
        if (action === 'accept') await aceptarRecotizacion(job.id);
        else await rechazarRecotizacion(job.id);
        const next = await fetchLatestJobByConversation(conversationId);
        if (next) setJob(next);
        await refreshMessages();
        toast.success(
          action === 'accept' ? 'Recotización aceptada.' : 'Recotización rechazada.',
          'Recotización',
        );
      } catch (e) {
        toast.error(
          textoVisibleSinSena(e instanceof Error ? e.message : 'No se pudo responder'),
          'Recotización',
        );
      } finally {
        setRecotizarBusy(false);
      }
    })();
  }

  // Para evitar duplicidad visual: si estamos dentro del chat en foreground,
  // suprimimos el alert del push para esta conversación.
  // Al enfocar el chat siempre refrescamos el job (p. ej. saldo notificado offline).
  useFocusEffect(
    useCallback(() => {
      setActiveConversationForNotifications(conversationId);
      if (isSupabaseConfigured() && conversationId) {
        void fetchLatestJobByConversation(conversationId)
          .then((j) => {
            if (j) setJob(j);
          })
          .catch(() => {});
      }
      if (job?.id && job.payment_status === 'PENDING') {
        void sincronizarSeñaSiPendiente(job.id)
          .then((ok) => {
            if (!ok) return;
            return fetchLatestJobByConversation(conversationId).then((j) => {
              if (j) setJob(j);
            });
          })
          .catch(() => undefined);
      }
      return () => setActiveConversationForNotifications(null);
    }, [conversationId, job?.id, job?.payment_status]),
  );

  /** Con `inverted`, el último mensaje está en el índice 0 (offset 0). */
  const scrollToLatest = useCallback(() => {
    requestAnimationFrame(() => {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    });
  }, []);

  const refreshMessages = useCallback(async () => {
    if (!myId || !conversationId) return;
    try {
      const rows = await loadMessages(myId, conversationId);
      setMessages(rows.map((r) => ({ ...r, optimistic: false })));
    } catch {
      /* */
    }
  }, [conversationId, myId]);

  const refreshQuotes = useCallback(async () => {
    if (!conversationId) return;
    try {
      const rows = await fetchQuotesByConversation(conversationId);
      setQuotes(rows);
    } catch {
      /* */
    }
  }, [conversationId]);

  useEffect(() => {
    if (!myId || !conversationId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const rows = await loadMessages(myId, conversationId);
        if (cancelled) return;
        setMessages(rows.map((r) => ({ ...r, optimistic: false })));
      } catch {
        if (!cancelled) setMessages([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [myId, conversationId]);

  useEffect(() => {
    setPeerAvatarUrl(otherAvatarUrl?.trim() || null);
  }, [conversationId, otherAvatarUrl]);

  useEffect(() => {
    if (!isSupabaseConfigured() || !myId || !conversationId) return;
    let cancelled = false;
    void (async () => {
      try {
        const c = await fetchConversationParticipants(conversationId);
        if (cancelled) return;
        if (!c) {
          toast.warning('No tenés acceso a este chat.', 'Chat');
          leaveChat();
          return;
        }
        const myRole = c.cliente_id === myId ? 'cliente' : 'trabajador';
        setParticipants({
          clientId: c.cliente_id,
          workerId: c.trabajador_id,
          myRole,
          primaryTrade: c.primary_trade ?? null,
        });
        if (otherAvatarUrl?.trim()) return;
        const otherId = myRole === 'cliente' ? c.trabajador_id : c.cliente_id;
        const url = await fetchPeerAvatarUrl(otherId);
        if (!cancelled && url) setPeerAvatarUrl(url);
      } catch {
        if (!cancelled) {
          toast.warning('No se pudo abrir este chat.', 'Chat');
          leaveChat();
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [conversationId, leaveChat, myId, otherAvatarUrl, toast]);

  useEffect(() => {
    const current = participants;
    if (!isSupabaseConfigured() || !current || current.myRole !== 'trabajador') {
      setMaterialsAllowed(true);
      return;
    }
    let cancelled = false;
    void conversationAllowsMaterialsList({
      conversationId,
      workerId: current.workerId,
      primaryTrade: current.primaryTrade,
    }).then((allowed) => {
      if (!cancelled) setMaterialsAllowed(allowed);
    });
    return () => {
      cancelled = true;
    };
  }, [conversationId, participants]);

  useEffect(() => {
    if (!isSupabaseConfigured() || !conversationId || participants?.myRole !== 'trabajador') {
      setApproxDistanceKm(null);
      return;
    }
    let cancelled = false;
    const load = () => {
      void fetchApproxChatDistanceKm(conversationId).then((value) => {
        if (!cancelled) setApproxDistanceKm(value);
      });
    };
    load();
    const unsub = subscribeConversationDistanceTick(conversationId, load);
    return () => {
      cancelled = true;
      unsub();
    };
  }, [conversationId, participants?.myRole]);

  useEffect(() => {
    if (!isSupabaseConfigured() || !conversationId) return;
    let cancelled = false;
    void fetchQuotesByConversation(conversationId)
      .then((rows) => {
        if (!cancelled) setQuotes(rows);
      })
      .catch(() => {
        if (!cancelled) setQuotes([]);
      });
    const unsub = subscribeQuotes(conversationId, (q) => {
      setQuotes((prev) => {
        const i = prev.findIndex((x) => x.id === q.id);
        if (i >= 0) {
          const next = [...prev];
          next[i] = q;
          return next;
        }
        return [...prev, q].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      });
      void fetchLatestJobByConversation(conversationId)
        .then((j) => {
          if (j) setJob(j);
        })
        .catch(() => undefined);
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [conversationId]);

  useEffect(() => {
    if (!showPay || !job?.id || !conversationId) return;
    const contratacionId = job.id;
    const sync = () => {
      void sincronizarSeñaSiPendiente(contratacionId)
        .then((ok) => {
          if (!ok) return;
          return Promise.all([
            fetchLatestJobByConversation(conversationId).then((j) => {
              if (j) setJob(j);
            }),
            refreshMessages(),
          ]);
        })
        .catch(() => undefined);
    };
    sync();
    const timer = setInterval(sync, 3000);
    return () => clearInterval(timer);
  }, [showPay, job?.id, conversationId, refreshMessages]);

  useEffect(() => {
    if (!isSupabaseConfigured() || !conversationId) return;
    let cancelled = false;
    void fetchLatestJobByConversation(conversationId)
      .then((j) => {
        if (!cancelled) setJob(j);
      })
      .catch(() => {
        if (!cancelled) setJob(null);
      });
    const unsub = subscribeJobsByConversation(conversationId, (j) => {
      setJob((prev) => {
        if (!prev) return j;
        if (prev.id !== j.id) {
          const prevTs = new Date(prev.updated_at).getTime();
          const nextTs = new Date(j.updated_at).getTime();
          if (Number.isFinite(nextTs) && Number.isFinite(prevTs) && nextTs < prevTs) return prev;
          return j;
        }
        // Mismo job: preferir snapshot más nuevo; si updated_at es inválido, aceptar el upsert
        // (evita perder offline_pago_notificado_at por payload realtime incompleto).
        const prevTs = new Date(prev.updated_at).getTime();
        const nextTs = new Date(j.updated_at).getTime();
        if (!Number.isFinite(nextTs) || !Number.isFinite(prevTs) || nextTs >= prevTs) {
          return {
            ...prev,
            ...j,
            offline_pago_notificado_at:
              j.offline_pago_notificado_at ?? prev.offline_pago_notificado_at,
            offline_pago_confirmado_at:
              j.offline_pago_confirmado_at ?? prev.offline_pago_confirmado_at,
          };
        }
        return prev;
      });
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [conversationId]);

  useEffect(() => {
    setConversationJobs([]);
    setConversationJobsReady(false);
    setLockJobs([]);
    setLockJobsReady(false);
    setClaimThreadId(null);
  }, [conversationId]);

  useEffect(() => {
    if (!isSupabaseConfigured() || !conversationId) return;
    let cancelled = false;
    void fetchChatLockContext(conversationId)
      .then((ctx) => {
        if (cancelled) return;
        setClaimThreadId(ctx?.claimContratacionId ?? null);
        setLockJobs(ctx?.jobs ?? []);
        setLockJobsReady(ctx != null);
      })
      .catch(() => {
        if (!cancelled) setLockJobsReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    conversationId,
    job?.updated_at,
    job?.estado_trabajo,
    job?.estado_pago,
    job?.conformidad_aceptada,
    job?.is_claim_open,
    job?.claim_status,
    job?.completed_by_worker_at,
  ]);

  useEffect(() => {
    if (!isSupabaseConfigured() || !conversationId) return;
    let cancelled = false;
    void fetchContratacionesByConversation(conversationId)
      .then((rows) => {
        if (cancelled) return;
        setConversationJobs(
          rows.map((row) => ({
            id: row.id,
            estadoTrabajo: row.estado_trabajo,
            isClaimOpen: row.is_claim_open,
            claimStatus: row.claim_status,
          })),
        );
        setConversationJobsReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        const current = jobRef.current;
        setConversationJobs(
          current
            ? [
                {
                  id: current.id,
                  estadoTrabajo: current.estado_trabajo,
                  isClaimOpen: current.is_claim_open,
                  claimStatus: current.claim_status,
                },
              ]
            : [],
        );
        setConversationJobsReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId, job?.id, job?.updated_at, job?.estado_trabajo, job?.is_claim_open, job?.claim_status]);

  const materialRequestIds = useMemo(() => {
    const ids = new Set<string>();
    for (const message of messages) {
      const parsed = isMaterialQuoteMessage(message);
      const key = parsed?.requestKey ?? '';
      if (!key || key.startsWith('quote:') || key.startsWith('msg:')) continue;
      ids.add(key);
    }
    return [...ids].sort();
  }, [messages]);

  useFocusEffect(
    useCallback(() => {
      setMaterialQuoteTick((n) => n + 1);
    }, []),
  );

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setMaterialQuotesByRequest(null);
      return;
    }
    if (materialRequestIds.length === 0) {
      setMaterialQuotesByRequest(new Map());
      return;
    }
    let cancelled = false;
    void fetchMaterialQuoteStatuses(materialRequestIds)
      .then((rows) => {
        if (cancelled) return;
        const map = new Map<string, { status: string; storeId: string }[]>();
        for (const id of materialRequestIds) map.set(id, []);
        for (const row of rows) {
          if (!row.requestId) continue;
          const list = map.get(row.requestId) ?? [];
          list.push({ status: row.status, storeId: row.storeId });
          map.set(row.requestId, list);
        }
        setMaterialQuotesByRequest(map);
      })
      .catch(() => {
        if (!cancelled) setMaterialQuotesByRequest(null);
      });
    return () => {
      cancelled = true;
    };
  }, [materialQuoteTick, materialRequestIds]);

  const visibleMessages = useMemo(() => {
    const filtered = messages.filter((m) => {
      const meta = normalizeMessageMetadata(m.metadata);
      if (
        String(meta.kind ?? '') === 'material_quote' &&
        (meta.hidden === true || meta.hidden === 'true')
      ) {
        return false;
      }
      // Evita CTA suelto legado ("Ver cotizaciones") fuera de la tarjeta quotation.
      const body = String(m.text ?? '').trim().toLowerCase();
      if (
        (m.type === 'text' || !m.type) &&
        (body === 'ver cotizaciones' || body === 'lista de materiales')
      ) {
        return false;
      }
      if (
        isMaterialFeePaidLegend(String(m.text ?? '')) &&
        !materialFeeLegendVisibleToRole(participants?.myRole)
      ) {
        return false;
      }
      if (m.type !== 'system') return true;
      if (
        !shouldShowReviewInviteMessage({
          hasReview: Boolean(review),
          justSubmitted: reviewSubmitted,
          text: String(m.text ?? ''),
          event: getSystemEvent(meta),
        })
      ) {
        return false;
      }
      return shouldRenderSystemMessageInChat(meta, participants?.myRole ?? null);
    });

    // Varias cotizaciones del mismo pedido → UNA tarjeta.
    // Agrupa por request_id; si falta, por quote_id (legado) y enriquece conteos.
    type Bucket = {
      keep: (typeof filtered)[number];
      storeIds: Set<string>;
      quoteIds: Set<string>;
      quoteCountMeta: number;
      storeCountMeta: number;
    };
    const buckets = new Map<string, Bucket>();

    for (const m of filtered) {
      const parsed = isMaterialQuoteMessage(m);
      if (!parsed) continue;
      const { meta } = parsed;
      let key = parsed.requestKey;
      if (!key) {
        const qid = String(meta.quote_id ?? meta.quoteId ?? '').trim();
        key = qid ? `quote:${qid}` : `msg:${m.id}`;
      }
      const storeId = String(meta.store_id ?? meta.storeId ?? '').trim();
      const quoteId = String(meta.quote_id ?? meta.quoteId ?? '').trim();
      const quoteCountMeta = Number(meta.quoteCount ?? meta.quote_count) || 0;
      const storeCountMeta = Number(meta.storeCount ?? meta.store_count) || 0;

      const prev = buckets.get(key);
      if (!prev) {
        buckets.set(key, {
          keep: m,
          storeIds: new Set(storeId ? [storeId] : []),
          quoteIds: new Set(quoteId ? [quoteId] : []),
          quoteCountMeta,
          storeCountMeta,
        });
        continue;
      }
      if (storeId) prev.storeIds.add(storeId);
      if (quoteId) prev.quoteIds.add(quoteId);
      prev.quoteCountMeta = Math.max(prev.quoteCountMeta, quoteCountMeta);
      prev.storeCountMeta = Math.max(prev.storeCountMeta, storeCountMeta);
      const tNew = new Date(m.created_at).getTime();
      const tPrev = new Date(prev.keep.created_at).getTime();
      if (tNew > tPrev || (tNew === tPrev && m.id > prev.keep.id)) {
        prev.keep = m;
      }
    }

    // Segunda pasada: si hay buckets con request_id real y buckets quote:* ,
    // no podemos unirlos sin mapa quote→request; el upsert SQL evita nuevos dupes.
    // Si TODOS los material_quote del hilo carecen de request_id pero hay varios,
    // colapsarlos en uno solo (mismo chat = mismo pedido típico).
    const materialKeys = Array.from(buckets.keys());
    const allLackRequest = materialKeys.every(
      (k) => k.startsWith('quote:') || k.startsWith('msg:'),
    );
    if (allLackRequest && materialKeys.length > 1) {
      const merged: Bucket = {
        keep: buckets.get(materialKeys[0])!.keep,
        storeIds: new Set<string>(),
        quoteIds: new Set<string>(),
        quoteCountMeta: 0,
        storeCountMeta: 0,
      };
      for (const k of materialKeys) {
        const b = buckets.get(k)!;
        for (const s of b.storeIds) merged.storeIds.add(s);
        for (const q of b.quoteIds) merged.quoteIds.add(q);
        merged.quoteCountMeta = Math.max(merged.quoteCountMeta, b.quoteCountMeta);
        merged.storeCountMeta = Math.max(merged.storeCountMeta, b.storeCountMeta);
        const tNew = new Date(b.keep.created_at).getTime();
        const tPrev = new Date(merged.keep.created_at).getTime();
        if (tNew > tPrev || (tNew === tPrev && b.keep.id > merged.keep.id)) {
          merged.keep = b.keep;
        }
        buckets.delete(k);
      }
      buckets.set('collapsed:all', merged);
    }

    const enrichedById = new Map<string, UiMessage>();
    for (const bucket of buckets.values()) {
      const meta = {
        ...normalizeMessageMetadata(bucket.keep.metadata),
      };
      const storeCount = Math.max(
        bucket.storeCountMeta,
        bucket.storeIds.size,
        Number(meta.storeCount) || 0,
        1,
      );
      const quoteCount = Math.max(
        bucket.quoteCountMeta,
        bucket.quoteIds.size,
        Number(meta.quoteCount) || 0,
        storeCount,
      );
      meta.storeCount = storeCount;
      meta.quoteCount = quoteCount;
      delete meta.title;
      enrichedById.set(bucket.keep.id, {
        ...bucket.keep,
        metadata: meta,
      });
    }

    const keepIds = new Set(enrichedById.keys());

    const listed = dedupeMaterialServiceFeePaidMessages(
      filtered
        .filter((m) => {
          if (!isMaterialQuoteMessage(m)) return true;
          return keepIds.has(m.id);
        })
        .map((m) => enrichedById.get(m.id) ?? m),
    );
    if (!materialQuotesByRequest) return listed;
    return listed.filter((m) => {
      const parsed = isMaterialQuoteMessage(m);
      const key = parsed?.requestKey ?? '';
      if (!parsed || !key || !materialQuotesByRequest.has(key)) return true;
      return materialQuoteChatCard(materialQuotesByRequest.get(key) ?? [], {
        quoteCount: 1,
        storeCount: 1,
      }).show;
    });
  }, [materialQuotesByRequest, messages, participants?.myRole, review, reviewSubmitted]);

  const refreshAgendaOpciones = useCallback(async (snapshot: ServiceJob) => {
    const revisit = jobUsesWarrantyRevisitAgenda({
      estadoTrabajo: snapshot.estado_trabajo,
      isClaimOpen: snapshot.is_claim_open,
      claimStatus: snapshot.claim_status,
    });
    try {
      const ops = await fetchDisponibilidadOpciones(snapshot.id, !revisit);
      if (!revisit) {
        setAgendaOpciones(ops);
        setRevisitConfirmada(null);
        return;
      }
      const phase = warrantyRevisitPhase({
        estadoTrabajo: snapshot.estado_trabajo,
        isClaimOpen: snapshot.is_claim_open,
        claimStatus: snapshot.claim_status,
        claimOpenedAt: snapshot.claim_opened_at,
        fechaTrabajo: snapshot.fecha_trabajo,
        horaInicio: snapshot.hora_inicio,
        horaFin: snapshot.hora_fin,
        opciones: ops.map((option) => ({
          id: option.id,
          estado: option.estado,
          fechaTrabajo: option.fecha_trabajo,
          horaInicio: option.hora_inicio,
          horaFin: option.hora_fin,
          createdAt: option.created_at,
        })),
      });
      setAgendaOpciones(ops.filter((option) => option.estado === 'propuesta'));
      setRevisitConfirmada(phase.phase === 'confirmada' ? phase.slot : null);
    } catch {
      setAgendaOpciones([]);
      setRevisitConfirmada(null);
    }
  }, []);

  useEffect(() => {
    const role = participants?.myRole;
    const revisit = jobUsesWarrantyRevisitAgenda({
      estadoTrabajo: job?.estado_trabajo,
      isClaimOpen: job?.is_claim_open,
      claimStatus: job?.claim_status,
    });
    if (
      !job?.id ||
      (job.estado_trabajo !== 'precio_aceptado' && !revisit) ||
      (role !== 'cliente' && role !== 'trabajador')
    ) {
      setAgendaOpciones([]);
      setRevisitConfirmada(null);
      return;
    }
    void refreshAgendaOpciones(job);
  }, [
    job,
    participants?.myRole,
    refreshAgendaOpciones,
  ]);

  useFocusEffect(
    useCallback(() => {
      const current = jobRef.current;
      const role = participants?.myRole;
      const revisit = jobUsesWarrantyRevisitAgenda({
        estadoTrabajo: current?.estado_trabajo,
        isClaimOpen: current?.is_claim_open,
        claimStatus: current?.claim_status,
      });
      if (
        !current?.id ||
        (current.estado_trabajo !== 'precio_aceptado' && !revisit) ||
        (role !== 'cliente' && role !== 'trabajador')
      ) {
        return;
      }
      void refreshAgendaOpciones(current);
    }, [participants?.myRole, refreshAgendaOpciones]),
  );

  const handleConfirmAgenda = useCallback(
    (opcionId: string) => {
      if (agendaBusy) return;
      setAgendaBusy(true);
      void (async () => {
        try {
          await aceptarDisponibilidadOpcion(opcionId);
          const j = await fetchLatestJobByConversation(conversationId);
          if (j) {
            setJob(j);
            await refreshAgendaOpciones(j);
          }
          await refreshMessages();
          toast.success('Horario confirmado', 'Agenda');
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'No se pudo confirmar', 'Agenda');
        } finally {
          setAgendaBusy(false);
        }
      })();
    },
    [agendaBusy, conversationId, refreshAgendaOpciones, refreshMessages, toast],
  );

  const handleRejectAgenda = useCallback(() => {
    if (agendaBusy || !job?.id) return;
    setAgendaBusy(true);
    void (async () => {
      try {
        await rechazarDisponibilidad(job.id);
        setAgendaOpciones([]);
        await refreshMessages();
        toast.success('Le pedimos otras fechas al profesional', 'Agenda');
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'No se pudo enviar', 'Agenda');
      } finally {
        setAgendaBusy(false);
      }
    })();
  }, [agendaBusy, job?.id, refreshMessages, toast]);

  const handleSaldoPagadoCliente = useCallback(() => {
    if (saldoBusy || !job?.id) return;
    setSaldoBusy(true);
    void (async () => {
      try {
        await clienteNotificarPagoOffline(job.id);
        const j = await fetchLatestJobByConversation(conversationId);
        if (j) setJob(j);
        await refreshMessages();
        toast.success('Saldo marcado como pagado al profesional', 'Pago');
      } catch (e) {
        toast.error(
          textoVisibleSinSena(e instanceof Error ? e.message : 'No se pudo registrar el pago'),
          'Pago',
        );
      } finally {
        setSaldoBusy(false);
      }
    })();
  }, [conversationId, job?.id, refreshMessages, saldoBusy, toast]);

  const runConfirmarSaldoTrabajador = useCallback(() => {
    if (saldoBusy || !job?.id) return;
    setSaldoBusy(true);
    void (async () => {
      try {
        await trabajadorConfirmarRecepcionOffline(job.id);
        const j = await fetchLatestJobByConversation(conversationId);
        if (j) setJob(j);
        await refreshMessages();
        recheckRemovedConversation();
        toast.success('Confirmaste el saldo que te pagó el cliente', 'Pago');
      } catch (e) {
        toast.error(
          textoVisibleSinSena(e instanceof Error ? e.message : 'No se pudo confirmar'),
          'Pago',
        );
      } finally {
        setSaldoBusy(false);
      }
    })();
  }, [conversationId, job?.id, recheckRemovedConversation, refreshMessages, saldoBusy, toast]);

  const handleConfirmarSaldoTrabajador = useCallback(() => {
    if (saldoBusy || !job?.id) return;
    if (job.estado_trabajo !== 'finalizado') {
      Alert.alert(
        '¿Confirmar pago recibido?',
        'El trabajo aún no está marcado como finalizado. ¿Confirmás que recibiste el pago del saldo?',
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Sí, confirmar', onPress: runConfirmarSaldoTrabajador },
        ],
      );
      return;
    }
    runConfirmarSaldoTrabajador();
  }, [job?.estado_trabajo, job?.id, runConfirmarSaldoTrabajador, saldoBusy]);

  const runMarcarTrabajoFinalizado = useCallback(() => {
    if (!job?.id || quoteBusy !== 'none') return;
    setQuoteBusy('paid');
    void completeJob(job.id)
      .then(async () => {
        const j = await fetchLatestJobByConversation(conversationId);
        setJob(j);
        await refreshMessages();
        recheckRemovedConversation();
        toast.success('Le pedimos la conformidad al cliente', 'Servicio');
      })
      .catch((e) => {
        toast.error(
          textoVisibleSinSena(e instanceof Error ? e.message : 'No se pudo completar'),
          'Servicio',
        );
      })
      .finally(() => setQuoteBusy('none'));
  }, [conversationId, job?.id, quoteBusy, recheckRemovedConversation, refreshMessages, toast]);

  const handleMarcarTrabajoFinalizado = useCallback(() => {
    if (!job?.id || quoteBusy !== 'none') return;
    if (job.offline_pago_notificado_at) {
      Alert.alert(
        '¿Marcar trabajo finalizado?',
        'El cliente ya indicó que pagó el saldo. ¿Confirmás que el trabajo está terminado?',
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Sí, finalizar', onPress: runMarcarTrabajoFinalizado },
        ],
      );
      return;
    }
    runMarcarTrabajoFinalizado();
  }, [job?.id, job?.offline_pago_notificado_at, quoteBusy, runMarcarTrabajoFinalizado]);

  const handleConformidadSi = useCallback(() => {
    if (conformidadBusy || !job?.id) return;
    setConformidadBusy(true);
    void (async () => {
      try {
        await clienteResponderConformidad({ contratacionId: job.id, conforme: true });
        setConformidadAviso(CONFORMIDAD_POSITIVA);
        const j = await fetchLatestJobByConversation(conversationId);
        if (j) setJob(j);
        await refreshMessages();
        recheckRemovedConversation();
      } catch (e) {
        toast.error(
          textoVisibleSinSena(e instanceof Error ? e.message : 'No se pudo confirmar'),
          'Conformidad',
        );
      } finally {
        setConformidadBusy(false);
      }
    })();
  }, [conformidadBusy, conversationId, job?.id, recheckRemovedConversation, refreshMessages, toast]);

  const runMarcarTrabajoReparado = useCallback(() => {
    if (reparadoBusy || !job?.id) return;
    setReparadoBusy(true);
    void (async () => {
      try {
        await trabajadorMarcarTrabajoReparado(job.id);
        const j = await fetchLatestJobByConversation(conversationId);
        if (j) setJob(j);
        await refreshMessages();
        toast.success('Le pedimos la conformidad al cliente', 'Servicio');
      } catch (e) {
        toast.error(
          textoVisibleSinSena(e instanceof Error ? e.message : 'No se pudo marcar el trabajo'),
          'Servicio',
        );
      } finally {
        setReparadoBusy(false);
      }
    })();
  }, [conversationId, job?.id, refreshMessages, reparadoBusy, toast]);

  const handleMarcarTrabajoReparado = useCallback(() => {
    if (reparadoBusy || !job?.id) return;
    Alert.alert(
      '¿Trabajo reparado?',
      'El cliente va a confirmar otra vez si el trabajo quedó bien.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: TRABAJO_REPARADO, onPress: runMarcarTrabajoReparado },
      ],
    );
  }, [job?.id, reparadoBusy, runMarcarTrabajoReparado]);

  // Reseña 1:1 por job_id (robusto: soporta múltiples trabajos por conversación).
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const jobId = job?.id ?? '';
    if (!jobId) {
      setReview(null);
      setReviewSubmitted(false);
      return;
    }
    let cancelled = false;
    setReview(null);
    setReviewSubmitted(false);
    void fetchReviewForJob(jobId)
      .then((r) => {
        if (cancelled) return;
        // Un fetch iniciado antes del envío no debe borrar la reseña recién guardada.
        setReview((current) => {
          if (!r && current?.job_id === jobId) return current;
          return r;
        });
        if (r) setReviewSubmitted(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [job?.id]);

  useEffect(() => {
    setActiveConversationId(conversationId);
    return () => setActiveConversationId(null);
  }, [conversationId, setActiveConversationId]);

  // Marcar leído al instante (badge footer + fila en lista) y persistir en background.
  useEffect(() => {
    if (!myId || !conversationId) return;
    markConversationRead(conversationId, new Date().toISOString());
  }, [myId, conversationId, markConversationRead]);

  useEffect(() => {
    if (!conversationId || !myId) return;

    if (isSupabaseConfigured()) {
      const unsub = subscribeChatMessages(
        conversationId,
        (msg) => {
          setMessages((prev) => mergeIncomingMessage(prev, msg as UiMessage));
          scrollToLatest();
          const j = jobRef.current;
          const p = participantsRef.current;
          if (msg.type === 'system') {
            const event = getSystemEvent(msg.metadata);
            if (
              event === 'disponibilidad_propuesta' &&
              (p?.myRole === 'cliente' || p?.myRole === 'trabajador') &&
              j?.id
            ) {
              void refreshAgendaOpciones(j);
            }
            if (
              event === 'trabajo_finalizado' ||
              event === 'conformidad_solicitada' ||
              event === 'conformidad_aceptada' ||
              event === 'conformidad_rechazada' ||
              event === 'disputa_abierta' ||
              event === 'trabajo_reparado' ||
              event === 'conformidad_automatica' ||
              event === 'horario_confirmado' ||
              event === 'pin_validado' ||
              event === 'seña_pagada_cliente' ||
              event === 'seña_pagada_trabajador' ||
              event === 'saldo_pagado_cliente' ||
              event === 'saldo_pagado_trabajador' ||
              event === 'saldo_confirmado_cliente' ||
              event === 'saldo_confirmado_trabajador' ||
              event === 'precio_aceptado_cliente' ||
              event === 'precio_aceptado_trabajador' ||
              event === 'recotizacion_propuesta' ||
              event === 'recotizacion_propuesta_trabajador' ||
              event === 'recotizacion_aceptada' ||
              event === 'recotizacion_rechazada'
            ) {
              void fetchLatestJobByConversation(conversationId)
                .then((next) => {
                  if (next) setJob(next);
                })
                .catch(() => undefined);
              void refreshMessages();
              void refreshQuotes();
              recheckRemovedRef.current();
            }
          } else if (msg.type === 'budget' || msg.type === 'quotation') {
            void refreshQuotes();
            void fetchLatestJobByConversation(conversationId)
              .then((next) => {
                if (next) setJob(next);
              })
              .catch(() => undefined);
          } else if (
            p?.myRole === 'cliente' &&
            j?.id &&
            (j.estado_trabajo === 'precio_aceptado' ||
              jobUsesWarrantyRevisitAgenda({
                estadoTrabajo: j.estado_trabajo,
                isClaimOpen: j.is_claim_open,
                claimStatus: j.claim_status,
              })) &&
            msg.sender_id !== myId
          ) {
            void refreshAgendaOpciones(j);
          }
          if (msg.sender_id !== myId) {
            ingestInboxMessage({
              type: 'message',
              conversationId: msg.conversation_id,
              senderId: msg.sender_id,
              body: msg.text,
              createdAt: msg.created_at,
              messageId: msg.id,
            });
          }
        },
        myId,
        (msg) => {
          setMessages((prev) => patchUpdatedMessage(prev, msg as UiMessage));
          if (msg.type === 'budget' || msg.type === 'quotation') {
            void refreshQuotes();
          }
        },
      );
      return unsub;
    }

    if (!socket) return;
    socket.emit('join_conversation', { conversationId }, () => {});
    const onNew = (msg: UiMessage) => {
      if (msg.conversation_id !== conversationId) return;
      setMessages((prev) => mergeIncomingMessage(prev, msg));
      scrollToLatest();
    };
    socket.on('message:new', onNew);
    return () => {
      socket.emit('leave_conversation', { conversationId });
      socket.off('message:new', onNew);
    };
  }, [socket, conversationId, scrollToLatest, myId, ingestInboxMessage, refreshAgendaOpciones, refreshQuotes, refreshMessages]);

  useEffect(() => {
    if (!myId || !conversationId || loading || messages.length === 0) return;
    let maxIso = messages[0].created_at;
    for (const m of messages) {
      if (new Date(m.created_at).getTime() > new Date(maxIso).getTime()) maxIso = m.created_at;
    }
    markConversationRead(conversationId, maxIso);
    if (isSupabaseConfigured()) {
      void fetchConversationReads(conversationId)
        .then((rows) => {
          const peer = (rows ?? [])
            .filter((r) => r?.user_id !== myId)
            .sort((a, b) => new Date(b.read_at).getTime() - new Date(a.read_at).getTime())[0];
          setPeerReadAt(peer?.read_at ?? null);
        })
        .catch(() => undefined);
    }
  }, [myId, conversationId, loading, messages, markConversationRead]);

  function send() {
    const text = offplatformSubmitText(input);
    if (!text || !myId) return;
    if (chatBlocked || chatClosedByClaim || chatWriteLocked) return;

    if (isSupabaseConfigured()) {
      const clientMessageId = newRandomUserId();
      const optimistic: UiMessage = {
        id: clientMessageId,
        conversation_id: conversationId,
        sender_id: myId,
        text,
        status: 'sending',
        created_at: new Date().toISOString(),
        clientMessageId,
        optimistic: true,
      };
      setMessages((prev) => mergeIncomingMessage(prev, optimistic));
      setInput('');
      setSending(true);
      void (async () => {
        try {
          const saved = await sendMessageSupabase(conversationId, text);
          setMessages((prev) => {
            const mapped = prev.map((m) =>
              m.clientMessageId === clientMessageId
                ? { ...(saved as UiMessage), optimistic: false }
                : m,
            );
            const seen = new Set<string>();
            return mapped.filter((m) => {
              if (seen.has(m.id)) return false;
              seen.add(m.id);
              return true;
            });
          });
        } catch (e) {
          const errMsg = mapChatSendError(e);
          toast.error(errMsg, 'No se pudo enviar');
          if (errMsg.toLowerCase().includes('bloqueo')) {
            void refreshBlockStatus();
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.clientMessageId === clientMessageId ? { ...m, status: 'failed' } : m,
            ),
          );
        } finally {
          setSending(false);
        }
      })();
      scrollToLatest();
      return;
    }

    if (!socket || !connected) return;
    const clientMessageId = newRandomUserId();
    const optimistic: UiMessage = {
      id: clientMessageId,
      conversation_id: conversationId,
      sender_id: myId,
      text,
      status: 'sending',
      created_at: new Date().toISOString(),
      clientMessageId,
      optimistic: true,
    };
    setMessages((prev) => mergeIncomingMessage(prev, optimistic));
    setInput('');
    setSending(true);
    socket.emit(
      'send_message',
      { conversationId, text, clientMessageId },
      (res: { ok?: boolean; error?: string }) => {
        setSending(false);
        if (!res?.ok) {
          setMessages((prev) =>
            prev.map((m) =>
              m.clientMessageId === clientMessageId ? { ...m, status: 'failed' } : m,
            ),
          );
        }
      },
    );
    scrollToLatest();
  }

  const sendImageFromUri = useCallback(
    async (localUri: string) => {
      if (!myId || !isSupabaseConfigured()) return;
      if (chatBlocked || chatClosedByClaim || chatWriteLocked) return;
      if (participants?.myRole !== 'cliente') {
        toast.warning('Solo el cliente puede enviar imágenes.', 'Imágenes');
        return;
      }

      const clientMessageId = newRandomUserId();
      const optimistic: UiMessage = {
        id: clientMessageId,
        conversation_id: conversationId,
        sender_id: myId,
        text: IMAGE_BODY_PREVIEW,
        status: 'sending',
        created_at: new Date().toISOString(),
        clientMessageId,
        type: 'image',
        metadata: { image_url: localUri },
        optimistic: true,
      };
      setMessages((prev) => mergeIncomingMessage(prev, optimistic));
      setAttachingImage(true);
      scrollToLatest();

      try {
        const saved = await sendChatImageMessageSupabase(conversationId, localUri);
        setMessages((prev) => {
          const mapped = prev.map((m) =>
            m.clientMessageId === clientMessageId
              ? { ...(saved as UiMessage), optimistic: false }
              : m,
          );
          const seen = new Set<string>();
          return mapped.filter((m) => {
            if (seen.has(m.id)) return false;
            seen.add(m.id);
            return true;
          });
        });
      } catch (e) {
        const errMsg = mapChatSendError(e);
        toast.error(errMsg, 'No se pudo enviar la imagen');
        if (errMsg.toLowerCase().includes('bloqueo')) {
          void refreshBlockStatus();
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.clientMessageId === clientMessageId ? { ...m, status: 'failed' } : m,
          ),
        );
      } finally {
        setAttachingImage(false);
      }
    },
    [
      chatBlocked,
      chatClosedByClaim,
      chatWriteLocked,
      conversationId,
      myId,
      participants?.myRole,
      refreshBlockStatus,
      scrollToLatest,
      toast,
    ],
  );

  const pickChatImage = useCallback(
    async (source: 'camera' | 'gallery') => {
      if (attachingImage || sending || chatBlocked || chatClosedByClaim || chatWriteLocked) return;
      try {
        if (source === 'gallery') {
          const okGallery = await ensureGalleryPermission();
    if (!okGallery) {
      return;
    }
          const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsMultipleSelection: false,
            allowsEditing: false,
            quality: 1,
          });
          if (result.canceled) return;
          const uri = result.assets?.[0]?.uri?.trim();
          if (!uri) return;
          const mime = String(result.assets?.[0]?.mimeType ?? '').toLowerCase();
          if (mime && !mime.startsWith('image/')) {
            toast.warning('Solo se admiten archivos de imagen.', 'Formato');
            return;
          }
          await sendImageFromUri(uri);
          return;
        }

        const okCamera = await ensureCameraPermission();
    if (!okCamera) {
      return;
    }
        const result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 1,
        });
        if (result.canceled) return;
        const uri = result.assets?.[0]?.uri?.trim();
        if (!uri) return;
        await sendImageFromUri(uri);
      } catch (e) {
        toast.error(
          e instanceof Error ? e.message : 'No se pudo obtener la imagen.',
          'Imágenes',
        );
      }
    },
    [attachingImage, chatBlocked, chatClosedByClaim, chatWriteLocked, sendImageFromUri, sending, toast],
  );

  const openAttachImageMenu = useCallback(() => {
    if (attachingImage || sending || chatBlocked || chatClosedByClaim || chatWriteLocked) return;
    if (participants?.myRole !== 'cliente') return;
    Alert.alert('Enviar imagen', 'Elegí el origen de la foto', [
      { text: 'Cámara', onPress: () => void pickChatImage('camera') },
      { text: 'Galería', onPress: () => void pickChatImage('gallery') },
      { text: 'Cancelar', style: 'cancel' },
    ]);
  }, [attachingImage, chatBlocked, chatClosedByClaim, chatWriteLocked, participants?.myRole, pickChatImage, sending]);

  const renderItem = useCallback(
    ({ item }: { item: UiMessage }) => {
      const mine = item.sender_id === myId;
      const seenByPeer =
        mine &&
        peerReadAt != null &&
        new Date(peerReadAt).getTime() >= new Date(item.created_at).getTime();

      if (item.type === 'system') {
        if (!shouldRenderSystemMessageInChat(item.metadata, participants?.myRole ?? null)) {
          return null;
        }

        const systemMeta = normalizeMessageMetadata(item.metadata);
        const systemEvent = getSystemEvent(systemMeta);
        const recotizacionRole = participants?.myRole;
        if (
          systemEvent &&
          isRecotizacionProposalEvent(systemEvent) &&
          (recotizacionRole === 'cliente' || recotizacionRole === 'trabajador')
        ) {
          const precioTrabajador = readMetaNumber(systemMeta, 'precio_trabajador');
          const recotizacionId = readMetaString(systemMeta, 'recotizacion_id');
          if (precioTrabajador != null) {
            const row = recotizacionId ? recotizacionesById.get(recotizacionId) : undefined;
            const status = recotizacionLiveStatus({
              event: systemEvent,
              messageRecotizacionId: recotizacionId,
              jobEstado: job?.estado_trabajo,
              jobRecotizacionId: job?.recotizacion_id,
              rowEstado: row?.estado,
              responseEvent: recotizacionId ? recotizacionResponses.get(recotizacionId) : null,
            });
            return (
              <View style={styles.systemRow}>
                <RecotizacionCard
                  role={recotizacionRole}
                  status={status}
                  precioTrabajador={precioTrabajador}
                  precioTrabajadorAnterior={resolvePrecioTrabajadorAnterior(
                    readMetaNumber(systemMeta, 'precio_trabajador_anterior'),
                    row?.precioTrabajadorAnterior,
                  )}
                  fundamentos={readMetaString(systemMeta, 'fundamentos') ?? row?.fundamentos ?? ''}
                  busy={recotizarBusy}
                  onAccept={() => respondRecotizacion('accept')}
                  onReject={() => respondRecotizacion('reject')}
                />
              </View>
            );
          }
        }

        return (
          <View style={styles.systemRow}>
            <View style={styles.systemCard}>
              <Text style={styles.systemText}>{textoVisibleSinSena(item.text)}</Text>
              <Text style={styles.systemMeta}>{formatTime(item.created_at)}</Text>
            </View>
          </View>
        );
      }

      if (item.type === 'image') {
        return (
          <View style={[styles.row, mine ? styles.rowMine : styles.rowOther]}>
            <View style={[styles.imageBubble, mine ? styles.bubbleMine : styles.bubbleOther]}>
              <ChatStoredImage
                metadata={item.metadata}
                style={styles.chatImage}
                resizeMode="cover"
                onPress={() => setPreviewImageMeta(item.metadata ?? {})}
              />
              <View style={styles.metaRow}>
                <Text style={[styles.time, mine ? styles.timeMine : styles.timeOther]}>
                  {formatTime(item.created_at)}
                </Text>
                {mine ? (
                  item.status === 'failed' ? (
                    <Text style={styles.failed}>No enviado</Text>
                  ) : item.status === 'sending' ? (
                    <Text style={[styles.tick, styles.tickMine]}>✓</Text>
                  ) : (
                    <Text
                      style={[styles.tick, seenByPeer ? styles.tickSeen : styles.tickMine]}
                    >
                      ✓✓
                    </Text>
                  )
                ) : null}
              </View>
            </View>
          </View>
        );
      }

      if (item.type === 'budget' || item.type === 'quotation') {
        const meta = normalizeMessageMetadata(item.metadata);
        const metaKind = String(meta.kind ?? '');
        if (metaKind === 'material_quote') {
          const requestId = materialQuoteRequestKey(meta);
          const fallbackStoreCount = Math.max(
            Number(meta.storeCount ?? meta.store_count) || 0,
            1,
          );
          const fallbackQuoteCount = Math.max(
            Number(meta.quoteCount ?? meta.quote_count) || 0,
            fallbackStoreCount,
          );
          const knownQuotes =
            requestId && materialQuotesByRequest?.has(requestId)
              ? (materialQuotesByRequest.get(requestId) ?? [])
              : null;
          const materialCard = materialQuoteChatCard(knownQuotes, {
            quoteCount: fallbackQuoteCount,
            storeCount: fallbackStoreCount,
          });
          if (!materialCard.show) return null;
          const storeCount = materialCard.storeCount;
          const quoteCount = materialCard.quoteCount;
          const countLabel =
            storeCount > 1
              ? `${storeCount} comercios`
              : quoteCount > 1
                ? `${quoteCount} cotizaciones`
                : '1 cotización';
          return (
            <View style={[styles.row, mine ? styles.rowMine : styles.rowOther]}>
              <View style={styles.quoteCard}>
                <View style={styles.quoteTopRow}>
                  <Text style={styles.quoteTitle} numberOfLines={2}>
                    Cotizaciones de materiales
                  </Text>
                  <View style={styles.quoteBadge}>
                    <Ionicons name="storefront-outline" size={14} color={colors.text} />
                    <Text style={styles.quoteBadgeText}>{countLabel}</Text>
                  </View>
                </View>
                {requestId && !chatWriteLocked ? (
                  <Pressable
                    style={({ pressed }) => [
                      styles.quoteBtn,
                      styles.quoteBtnSolo,
                      styles.quoteBtnPrimary,
                      styles.materialQuoteBtn,
                      pressed && styles.pressed,
                    ]}
                    onPress={() =>
                      (navigation as any).navigate('ClientCompareQuotes', {
                        requestId,
                        readOnly: participants?.myRole === 'trabajador',
                      })
                    }
                  >
                    <Text style={styles.materialQuoteBtnText}>Ver cotizaciones</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        }

        const quoteId = String(meta.quoteId ?? meta.contratacion_id ?? '');
        const q = quoteId
          ? quoteById.get(quoteId) ?? chatQuoteFromMessageMetadata(item, conversationId)
          : null;
        const myRole = participants?.myRole ?? null;
        const status: QuoteStatus | null = q?.status ?? null;
        const badge =
          status === 'pending'
            ? { label: 'Pendiente', icon: 'time-outline' as const, tone: 'pending' as const }
            : status === 'accepted'
              ? { label: 'Aceptado', icon: 'checkmark-circle-outline' as const, tone: 'accepted' as const }
              : status === 'rejected'
                ? { label: 'Rechazado', icon: 'close-circle-outline' as const, tone: 'rejected' as const }
                : status === 'seña_pagada'
                  ? {
                      label: 'Servicio pagado',
                      icon: 'card-outline' as const,
                      tone: 'seña_pagada' as const,
                    }
                  : status === 'paid'
                    ? { label: 'Pagado', icon: 'card-outline' as const, tone: 'paid' as const }
                    : { label: '—', icon: 'help-circle-outline' as const, tone: 'pending' as const };
        const detailText = q?.service_detail?.trim() ?? '';
        const showStreet = Boolean(
          q &&
            quoteStreet &&
            canShowQuoteStreet({
              role: myRole,
              quoteId: q.id,
              jobId: job?.id,
              estadoPago: job?.estado_pago,
              estadoTrabajo: job?.estado_trabajo,
              fechaTrabajo: job?.fecha_trabajo,
            }),
        );
        return (
          <View style={[styles.row, mine ? styles.rowMine : styles.rowOther]}>
            <View
              style={[
                styles.quoteCard,
                badge.tone === 'accepted' && styles.quoteCardAccepted,
                badge.tone === 'rejected' && styles.quoteCardRejected,
                badge.tone === 'seña_pagada' && styles.quoteCardSeñaPagada,
                badge.tone === 'paid' && styles.quoteCardPaid,
              ]}
            >
              <View style={styles.quoteTopRow}>
                <Text style={styles.quoteTitle} numberOfLines={1} ellipsizeMode="tail">Presupuesto</Text>
                <View
                  style={[
                    styles.quoteBadge,
                    badge.tone === 'accepted' && styles.quoteBadgeAccepted,
                    badge.tone === 'rejected' && styles.quoteBadgeRejected,
                    badge.tone === 'seña_pagada' && styles.quoteBadgeSeñaPagada,
                    badge.tone === 'paid' && styles.quoteBadgePaid,
                  ]}
                >
                  <Ionicons name={badge.icon} size={13} color={colors.textSecondary} />
                  <Text style={styles.quoteBadgeText} numberOfLines={1}>
                    {badge.label}
                  </Text>
                </View>
              </View>
              {q ? (
                <View style={styles.quoteBody}>
                  {detailText &&
                  !(showStreet && detailText.toLowerCase() === quoteStreet?.toLowerCase()) ? (
                    <ExpandableText
                      text={detailText}
                      numberOfLinesCollapsed={4}
                      textStyle={styles.quoteDetail}
                    />
                  ) : null}

                  {showStreet ? (
                    <View style={styles.quoteAddressRow}>
                      <Ionicons
                        name="location-outline"
                        size={15}
                        color={colors.textSecondary}
                        style={styles.quoteAddressIcon}
                      />
                      <Text style={styles.quoteAddressText}>{quoteStreet}</Text>
                    </View>
                  ) : null}

                  <Text style={styles.quoteWarranty}>{quoteWarrantyLabel(q.warranty_days)}</Text>

                  {myRole === 'trabajador' ? (
                    <QuoteMoneySummary variant="worker" amount={formatArs(q.net_amount)} />
                  ) : myRole === 'cliente' ? (
                    <QuoteMoneySummary
                      variant="client"
                      contratacionId={q.id}
                      finalTotal={q.final_amount}
                      providerAmount={q.net_amount}
                      refreshKey={`${q.final_amount}:${q.status}`}
                    />
                  ) : null}

                  {participants?.myRole === 'trabajador' && q.status === 'pending' && !chatWriteLocked ? (
                    <Pressable
                      disabled={claimLocksQuote || chatWriteLocked}
                      style={({ pressed }) => [
                        styles.quoteBtn,
                        styles.quoteBtnSolo,
                        styles.quoteBtnPrimary,
                        (claimLocksQuote || chatWriteLocked) && styles.quoteBtnDisabled,
                        pressed && !claimLocksQuote && !chatWriteLocked && styles.pressed,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Editar presupuesto"
                      onPress={() => {
                        if (chatWriteLocked) return;
                        if (claimLocksQuote) return;
                        const amount = Math.max(0, Math.floor(Number(q.net_amount) || 0));
                        const amountText = amountToArsInput(amount);
                        const warrantyOn =
                          q.warranty_days != null &&
                          q.warranty_days >= WARRANTY_DAYS_MIN &&
                          q.warranty_days <= WARRANTY_DAYS_MAX;
                        const daysText = warrantyOn ? String(q.warranty_days) : '';
                        quoteBaselineRef.current = {
                          amountText,
                          detail: q.service_detail ?? '',
                          warrantyOn,
                          warrantyDaysText: daysText,
                        };
                        setEditingQuoteId(q.id);
                        setReplacesQuoteId(null);
                        setQuoteNetAmount(amount);
                        setQuoteNetText(amountText);
                        setQuoteDetail(q.service_detail ?? '');
                        setIncluyeGarantia(warrantyOn);
                        setWarrantyDaysText(daysText);
                        setQuoteModalOpen(true);
                      }}
                    >
                      <Text style={styles.quoteBtnPrimaryText}>Editar</Text>
                    </Pressable>
                  ) : null}

                  {q.status !== 'rejected' && !chatWriteLocked ? (
                    <Pressable
                      style={({ pressed }) => [
                        styles.quoteBtn,
                        styles.quoteBtnSolo,
                        styles.quoteBtnGhost,
                        pressed && styles.pressed,
                      ]}
                      onPress={() =>
                        navigation.navigate('DetalleServicio', {
                          contratacionId: q.id,
                          conversationId,
                        })
                      }
                    >
                      <Text style={styles.quoteBtnGhostText}>Ver servicio</Text>
                    </Pressable>
                  ) : null}

                  {participants?.myRole === 'cliente' && q.status === 'pending' && !chatWriteLocked ? (
                    <View style={styles.quoteActions}>
                      <Pressable
                        style={({ pressed }) => [
                          styles.quoteBtn,
                          styles.quoteBtnGhost,
                          quoteBusy !== 'none' && styles.quoteBtnDisabled,
                          pressed && quoteBusy === 'none' && styles.pressed,
                        ]}
                        disabled={quoteBusy !== 'none'}
                        onPress={() => {
                          if (quoteBusy !== 'none') return;
                          setQuoteBusy('rejected');
                          void (async () => {
                            try {
                              await rechazarPrecioCotizado(q.id);
                              await refreshQuotes();
                              await refreshMessages();
                              scrollToLatest();
                              toast.success('Presupuesto rechazado.', 'Presupuesto');
                            } catch (e) {
                              toast.error(e instanceof Error ? e.message : 'No se pudo rechazar', 'Presupuesto');
                            } finally {
                              setQuoteBusy('none');
                            }
                          })();
                        }}
                      >
                        <Text style={styles.quoteBtnGhostText}>
                          {quoteBusy === 'rejected' ? 'Rechazando…' : 'Rechazar'}
                        </Text>
                      </Pressable>
                      <Pressable
                        style={({ pressed }) => [
                          styles.quoteBtn,
                          styles.quoteBtnPrimary,
                          quoteBusy !== 'none' && styles.quoteBtnDisabled,
                          pressed && quoteBusy === 'none' && styles.pressed,
                        ]}
                        disabled={quoteBusy !== 'none'}
                        onPress={() => {
                          if (quoteBusy !== 'none') return;
                          setQuoteBusy('accepted');
                          void (async () => {
                            try {
                              await aceptarPrecioCotizado(q.id);
                              await refreshQuotes();
                              await refreshMessages();
                              const j = await fetchLatestJobByConversation(conversationId);
                              setJob(j);
                              scrollToLatest();
                              toast.success('Turno confirmado. Ahora coordinan el horario.', 'Presupuesto');
                            } catch (e) {
                              toast.error(e instanceof Error ? e.message : 'No se pudo aceptar', 'Presupuesto');
                            } finally {
                              setQuoteBusy('none');
                            }
                          })();
                        }}
                      >
                        <Text style={styles.quoteBtnPrimaryText}>
                          {quoteBusy === 'accepted' ? 'Confirmando…' : 'Confirmar turno'}
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}

                  {participants?.myRole === 'trabajador' &&
                  q.status === 'rejected' &&
                  !hasActiveQuote &&
                  latestRejected?.id === q.id &&
                  latestQuoteAny?.id === q.id &&
                  !chatWriteLocked ? (
                    <Pressable
                      disabled={claimLocksQuote || chatWriteLocked}
                      style={({ pressed }) => [
                        styles.quoteBtn,
                        styles.quoteBtnSolo,
                        styles.quoteBtnPrimary,
                        (claimLocksQuote || chatWriteLocked) && styles.quoteBtnDisabled,
                        pressed && !claimLocksQuote && !chatWriteLocked && styles.pressed,
                      ]}
                      onPress={() => {
                        if (chatWriteLocked) return;
                        if (claimLocksQuote) return;
                        const amount = Math.max(0, Math.floor(Number(q.net_amount) || 0));
                        const amountText = amountToArsInput(amount);
                        const warrantyOn =
                          q.warranty_days != null &&
                          q.warranty_days >= WARRANTY_DAYS_MIN &&
                          q.warranty_days <= WARRANTY_DAYS_MAX;
                        const daysText = warrantyOn ? String(q.warranty_days) : '';
                        quoteBaselineRef.current = {
                          amountText,
                          detail: q.service_detail ?? '',
                          warrantyOn,
                          warrantyDaysText: daysText,
                        };
                        setEditingQuoteId(null);
                        setQuoteNetAmount(amount);
                        setQuoteNetText(amountText);
                        setQuoteDetail(q.service_detail ?? '');
                        setIncluyeGarantia(warrantyOn);
                        setWarrantyDaysText(daysText);
                        setReplacesQuoteId(q.id);
                        setQuoteModalOpen(true);
                      }}
                    >
                      <Text style={styles.quoteBtnPrimaryText}>Recotizar</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : (
                <Text style={styles.quoteLine}>Cargando presupuesto…</Text>
              )}
              <Text style={styles.quoteMeta}>{formatTime(item.created_at)}</Text>
            </View>
          </View>
        );
      }
      return (
        <View style={[styles.row, mine ? styles.rowMine : styles.rowOther]}>
          <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleOther]}>
            <Text style={[styles.bubbleText, mine ? styles.bubbleTextMine : styles.bubbleTextOther]}>
              {item.text}
            </Text>
            <View style={styles.metaRow}>
              <Text style={[styles.time, mine ? styles.timeMine : styles.timeOther]}>
                {formatTime(item.created_at)}
              </Text>
              {mine ? (
                item.status === 'failed' ? (
                  <Text style={styles.failed}>No enviado</Text>
                ) : item.status === 'sending' ? (
                  <Text style={[styles.tick, styles.tickMine]}>✓</Text>
                ) : (
                  <Text
                    style={[
                      styles.tick,
                      seenByPeer ? styles.tickSeen : styles.tickMine,
                    ]}
                  >
                    ✓✓
                  </Text>
                )
              ) : null}
            </View>
          </View>
        </View>
      );
    },
    [
      claimLocksQuote,
      chatWriteLocked,
      conversationId,
      hasActiveQuote,
      job?.estado_pago,
      job?.estado_trabajo,
      job?.fecha_trabajo,
      job?.id,
      job?.recotizacion_id,
      quoteStreet,
      recotizacionResponses,
      recotizacionesById,
      latestQuoteAny,
      latestRejected?.id,
      materialQuotesByRequest,
      myId,
      navigation,
      participants?.myRole,
      peerReadAt,
      quoteBusy,
      quoteById,
      recotizarBusy,
      refreshMessages,
      refreshQuotes,
      scrollToLatest,
      toast,
    ],
  );

  const chatActionBars = useMemo(
    () => (
      <>
        {chatWriteLocked ? (
          <View style={styles.lockBanner}>
            <Text style={styles.lockBannerText}>
              {participants?.myRole === 'cliente' ? CHAT_LOCK_NOTICE_CLIENT : CHAT_LOCK_NOTICE_WORKER}
            </Text>
          </View>
        ) : null}
        {/* Chat bloqueado (#221): solo queda el aviso y, para el cliente, «Dejar reseña».
            Ninguna otra barra de acción (pagar, agenda, conformidad, saldo, finalizar). */}
        {chatWriteLocked ? null : (
        <>
        {isSupabaseConfigured() && !chatWriteLocked && revisitConfirmadaVisible && revisitConfirmada && job ? (
          <View style={styles.completeBar}>
            <View style={styles.payBarText}>
              <Text style={styles.paySubtitle}>{formatWarrantyRevisitConfirmed(revisitConfirmada)}</Text>
            </View>
            {participants?.myRole === 'trabajador' ? (
              <Pressable
                style={({ pressed }) => [styles.payBtn, pressed && styles.pressed]}
                onPress={() =>
                  navigation.navigate('DetalleServicio', {
                    contratacionId: job.id,
                    conversationId,
                  })
                }
                accessibilityRole="button"
                accessibilityLabel="Cambiar horario"
              >
                <Text style={styles.payBtnText}>Cambiar horario</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {isSupabaseConfigured() && showWorkerAvailabilityBar && job && !chatWriteLocked ? (
          <View style={styles.completeBar}>
            <View style={styles.payBarText}>
              <Text style={styles.paySubtitle}>
                {claimAgenda
                  ? 'Envíe hasta 5 opciones para coordinar la revisión de la garantía.'
                  : 'Envíe hasta 5 opciones para coordinar la visita.'}
              </Text>
            </View>
            <Pressable
              style={({ pressed }) => [styles.payBtn, pressed && styles.pressed]}
              onPress={() =>
                navigation.navigate('DetalleServicio', {
                  contratacionId: job.id,
                  conversationId,
                })
              }
              accessibilityRole="button"
              accessibilityLabel="Coordinar agenda"
            >
              <Text style={styles.payBtnText}>Agenda</Text>
            </Pressable>
          </View>
        ) : null}

        {isSupabaseConfigured() && showWorkerAgendaSentBar && job && !chatWriteLocked ? (
          <View style={styles.completeBarStackedWrapper}>
            <AgendaOpcionesCliente
              mode="readonly"
              opciones={agendaOpciones}
              embedded
              onEdit={() =>
                navigation.navigate('DetalleServicio', {
                  contratacionId: job.id,
                  conversationId,
                })
              }
            />
          </View>
        ) : null}

        {isSupabaseConfigured() && showClientWaitingAvailabilityBar && job ? (
          <View style={styles.completeBar}>
            <View style={styles.payBarText}>
              <Text style={styles.paySubtitle}>
                {claimAgenda
                  ? 'Aguarde hasta que el profesional le envíe horarios para la revisión.'
                  : 'Aguarde hasta que el profesional le envíe su disponibilidad horaria.'}
              </Text>
            </View>
          </View>
        ) : null}

        {isSupabaseConfigured() && showClientAgendaBar && job ? (
          <View style={styles.completeBarStackedWrapper}>
            <AgendaOpcionesCliente
              opciones={agendaOpciones}
              busy={agendaBusy}
              embedded
              onConfirm={handleConfirmAgenda}
              onReject={handleRejectAgenda}
            />
          </View>
        ) : null}

        {isSupabaseConfigured() && showClientSaldoPagadoBar && job ? (
          <View style={[styles.completeBar, styles.completeBarStacked]}>
            <Text style={styles.paySubtitle}>
              Pagá el saldo restante ({formatMoneyCeilAr(saldoPendiente)}) al profesional y confirmá acá cuando
              lo hayas hecho.
            </Text>
            <Pressable
              style={({ pressed }) => [
                styles.payBtn,
                { alignSelf: 'stretch', marginTop: spacing.sm },
                saldoBusy && styles.quoteBtnDisabled,
                pressed && !saldoBusy && styles.pressed,
              ]}
              disabled={saldoBusy}
              onPress={handleSaldoPagadoCliente}
            >
              <Text style={styles.payBtnText}>
                {saldoBusy ? 'Registrando…' : SALDO_PAGADO_AL_PROFESIONAL}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {isSupabaseConfigured() && showClientSaldoEsperandoBar && job ? (
          <View style={styles.completeBar}>
            <View style={styles.payBarText}>
              <Text style={styles.paySubtitle}>
                Indicaste que pagaste el saldo al profesional. Aguardá a que confirme la recepción.
              </Text>
            </View>
          </View>
        ) : null}

        {isSupabaseConfigured() && showWorkerSaldoRecibidoBar && job ? (
          <View style={[styles.completeBar, styles.completeBarStacked]}>
            <View style={styles.payBarText}>
              <Text style={styles.payTitle}>Saldo pagado por el cliente</Text>
              <Text style={styles.paySubtitle}>
                El cliente indicó que te pagó el saldo. Confirmá que lo recibiste.
              </Text>
            </View>
            <Pressable
              style={({ pressed }) => [
                styles.payBtn,
                { alignSelf: 'stretch', marginTop: spacing.sm },
                saldoBusy && styles.quoteBtnDisabled,
                pressed && !saldoBusy && styles.pressed,
              ]}
              disabled={saldoBusy}
              onPress={handleConfirmarSaldoTrabajador}
              accessibilityRole="button"
              accessibilityLabel="Confirmar pago recibido"
            >
              <Text style={styles.payBtnText}>
                {saldoBusy ? 'Confirmando…' : 'Confirmar pago recibido'}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {isSupabaseConfigured() && showPay && job ? (
          <View style={[styles.payBar, styles.completeBarStacked]}>
            <View style={styles.payBarText}>
              <Text style={styles.payTitle}>{serviceFeePayBarCopy().title}</Text>
              <Text style={styles.paySubtitle}>{serviceFeePayBarCopy().body}</Text>
              {serviceFeePayBarCopy().showQuotedFee ? (
                <QuoteMoneySummary
                  variant="client"
                  contratacionId={job.id}
                  finalTotal={job.amount}
                  providerAmount={Math.max(0, job.amount - job.seña)}
                  refreshKey={`${job.amount}:${job.seña}`}
                />
              ) : null}
            </View>
            <Pressable
              style={({ pressed }) => [
                styles.payBtn,
                { alignSelf: 'stretch', marginTop: spacing.sm, alignItems: 'center' },
                quoteBusy !== 'none' && styles.quoteBtnDisabled,
                pressed && quoteBusy === 'none' && styles.pressed,
              ]}
              disabled={quoteBusy !== 'none'}
              onPress={() => {
                if (quoteBusy !== 'none') return;
                // Checkout del costo de servicio de esta contratación (PagoCheckout / Mercado Pago).
                // La etiqueta es fija y no depende del flag de Mercado Pago de la OTA.
                // No es el flujo de materiales ni «Ver servicio». El saldo no se cobra acá.
                setQuoteBusy('paid');
                void (async () => {
                  try {
                    const synced = await sincronizarSeñaSiPendiente(job.id);
                    if (synced) {
                      const j = await fetchLatestJobByConversation(conversationId);
                      setJob(j);
                      await refreshMessages();
                      toast.success(`${COSTO_SERVICIO_LABEL} ya estaba acreditado`, 'Pago');
                      return;
                    }
                    const result = await crearPreferenciaSeña(job.id);
                    if (!result.ok && result.code === 'precio_actualizado') {
                      // El descuento ya se usó en otro servicio: se recarga el monto antes de pagar.
                      const j = await fetchLatestJobByConversation(conversationId);
                      setJob(j);
                      await refreshQuotes();
                      await refreshMessages();
                    }
                    if (!result.ok) {
                      throw new Error(
                        result.code === 'mp_not_configured'
                          ? 'Mercado Pago no está configurado. No se puede iniciar el pago.'
                          : result.message,
                      );
                    }
                    openPagoCheckout({
                      contratacionId: job.id,
                      checkoutUrl: result.data.checkout_url,
                      sandbox: Boolean(result.data.sandbox),
                      conversationId,
                    });
                  } catch (e) {
                    toast.error(
                      textoVisibleSinSena(e instanceof Error ? e.message : 'No se pudo iniciar el pago'),
                      'Pago',
                    );
                  } finally {
                    setQuoteBusy('none');
                  }
                })();
              }}
              accessibilityRole="button"
              accessibilityLabel="Pagar costo de servicio YaChanga"
            >
              <Text style={styles.payBtnText}>Pagar</Text>
            </Pressable>
          </View>
        ) : null}

        {isSupabaseConfigured() && showClientPinBar && job ? (
          <View style={styles.payBar}>
            <View style={styles.payBarText}>
              <Text style={styles.payTitle}>{COSTO_SERVICIO_PAGADO}</Text>
              <Text style={styles.paySubtitle}>
                {clientPin
                  ? `Tu PIN: ${clientPin} · Compartilo con el profesional al iniciar el trabajo.`
                  : 'Generando tu PIN de verificación…'}
              </Text>
            </View>
            <Pressable
              style={({ pressed }) => [styles.payBtn, pressed && styles.pressed]}
              onPress={() =>
                navigation.navigate('DetalleServicio', {
                  contratacionId: job.id,
                  conversationId,
                })
              }
              accessibilityRole="button"
              accessibilityLabel="Ver detalle del servicio"
            >
              <Text style={styles.payBtnText}>Ver servicio</Text>
            </Pressable>
          </View>
        ) : null}

        {isSupabaseConfigured() && showWorkerSeñaPagadaBar && job ? (
          <View style={styles.completeBar}>
            <View style={styles.payBarText}>
              <Text style={styles.payTitle}>{COSTO_SERVICIO_PAGADO}</Text>
              <Text style={styles.paySubtitle}>
                Al llegar al domicilio, pedile el PIN al cliente para iniciar el trabajo.
              </Text>
            </View>
            <Pressable
              style={({ pressed }) => [styles.payBtn, pressed && styles.pressed]}
              onPress={() =>
                navigation.navigate('DetalleServicio', {
                  contratacionId: job.id,
                  conversationId,
                })
              }
              accessibilityRole="button"
              accessibilityLabel="Ver servicio"
            >
              <Text style={styles.payBtnText}>Ver servicio</Text>
            </Pressable>
          </View>
        ) : null}

        {isSupabaseConfigured() && showClientConformidadBar && job ? (
          <View style={[styles.completeBar, styles.completeBarStacked]}>
            <Text style={styles.paySubtitle}>
              {esConformidadTrasReparo(job.disputa_motivo)
                ? TRABAJO_REPARADO_PREGUNTA
                : CONFORMIDAD_PREGUNTA}
            </Text>
            <Text style={styles.conformidadAutoHint}>{CONFORMIDAD_AUTOMATICA_AVISO_CLIENTE}</Text>
            <View style={styles.conformidadActions}>
                <Pressable
                  style={({ pressed }) => [
                    styles.conformidadBtnGhost,
                    conformidadBusy && styles.quoteBtnDisabled,
                    pressed && !conformidadBusy && styles.pressed,
                  ]}
                  disabled={conformidadBusy}
                  onPress={() => setProblemaOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel={CONFORMIDAD_PROBLEMA}
                >
                  <Text style={styles.conformidadBtnGhostText}>{CONFORMIDAD_PROBLEMA}</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.conformidadBtnPrimary,
                    conformidadBusy && styles.quoteBtnDisabled,
                    pressed && !conformidadBusy && styles.pressed,
                  ]}
                  disabled={conformidadBusy}
                  onPress={handleConformidadSi}
                  accessibilityRole="button"
                  accessibilityLabel={CONFORMIDAD_SI}
                >
                  <Text style={styles.conformidadBtnPrimaryText}>
                    {conformidadBusy ? 'Enviando…' : CONFORMIDAD_SI}
                  </Text>
                </Pressable>
              </View>
          </View>
        ) : null}

        {isSupabaseConfigured() && showWorkerConformidadBar && job ? (
          <View style={styles.completeBar}>
            <View style={styles.payBarText}>
              <Text style={styles.paySubtitle}>
                {esConformidadTrasReparo(job.disputa_motivo)
                  ? TRABAJO_REPARADO_ESPERA
                  : 'Marcaste el trabajo como realizado. Esperamos que el cliente confirme si quedó conforme.'}{' '}
                {CONFORMIDAD_AUTOMATICA_AVISO_TRABAJADOR}
              </Text>
            </View>
          </View>
        ) : null}

        {isSupabaseConfigured() &&
        conformidadAviso &&
        job &&
        shouldShowReviewInviteMessage({
          hasReview: Boolean(review),
          justSubmitted: reviewSubmitted,
          text: conformidadAviso.paso,
        }) ? (
          <View style={styles.completeBar}>
            <View style={styles.payBarText}>
              <Text style={styles.paySubtitle}>
                Estado: {conformidadAviso.estado}. Próximo paso: {conformidadAviso.paso}
              </Text>
            </View>
          </View>
        ) : null}

        {isSupabaseConfigured() && showClientDisputaBar && job ? (
          <View style={styles.completeBar}>
            <View style={styles.payBarText}>
              <Text style={styles.paySubtitle}>
                Estado: {CONFORMIDAD_NEGATIVA.estado}. Próximo paso: {CONFORMIDAD_NEGATIVA.paso}
              </Text>
            </View>
          </View>
        ) : null}

        {isSupabaseConfigured() && showWorkerDisputaBar && job ? (
          <View style={[styles.completeBar, styles.completeBarStacked]}>
            <Text style={styles.payTitle}>Estado: {CONFORMIDAD_NEGATIVA.estado}</Text>
            <Text style={styles.paySubtitle}>
              Motivo: {textoMotivoDisputa(job.disputa_motivo)}
            </Text>
            <Text style={styles.conformidadAutoHint}>{DISPUTA_PASO_TRABAJADOR}</Text>
            <Pressable
              style={({ pressed }) => [
                styles.payBtn,
                { alignSelf: 'flex-start', marginTop: spacing.sm },
                reparadoBusy && styles.quoteBtnDisabled,
                pressed && !reparadoBusy && styles.pressed,
              ]}
              disabled={reparadoBusy}
              onPress={handleMarcarTrabajoReparado}
              accessibilityRole="button"
              accessibilityLabel={TRABAJO_REPARADO}
            >
              <Text style={styles.payBtnText}>
                {reparadoBusy ? 'Enviando…' : TRABAJO_REPARADO}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {isSupabaseConfigured() && showWorkerJobBar && job ? (
          <View style={styles.completeBar}>
            <View style={styles.payBarText}>
              <Text style={styles.paySubtitle}>
                {postPinWorkerChatCopy(showWorkerSaldoRecibidoBar).body}
              </Text>
            </View>
            {workerJobPaid ? (
              <Pressable
                style={({ pressed }) => [
                  styles.payBtn,
                  quoteBusy !== 'none' && styles.quoteBtnDisabled,
                  pressed && quoteBusy === 'none' && styles.pressed,
                ]}
                disabled={quoteBusy !== 'none'}
                onPress={handleMarcarTrabajoFinalizado}
                accessibilityRole="button"
                accessibilityLabel="Marcar realizado"
              >
                <Text style={styles.payBtnText}>
                  {quoteBusy !== 'none'
                    ? '…'
                    : postPinWorkerChatCopy(showWorkerSaldoRecibidoBar).actionLabel}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        </>
        )}

        {isSupabaseConfigured() && showReviewForm && job && participants?.myRole === 'cliente' ? (
          <View style={styles.reviewCard}>
            <Text style={styles.reviewTitle}>Dejá tu reseña</Text>
            <Text style={styles.paySubtitle}>
              El profesional marcó el trabajo como finalizado. Contanos cómo fue la experiencia.
            </Text>
            <View style={styles.starsRow}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Pressable
                  key={n}
                  onPress={() => setReviewRating(n)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`${n} estrellas`}
                >
                  <Ionicons
                    name={n <= reviewRating ? 'star' : 'star-outline'}
                    size={22}
                    color={n <= reviewRating ? '#D97706' : colors.textSecondary}
                  />
                </Pressable>
              ))}
            </View>
            <TextInput
              value={reviewComment}
              onChangeText={setReviewComment}
              placeholder="Contá cómo fue la experiencia…"
              placeholderTextColor={colors.textSecondary}
              style={styles.reviewInput}
              multiline
              maxLength={800}
              accessibilityLabel="Dejar reseña"
              onFocus={() => setReviewInputFocused(true)}
              onBlur={() => setReviewInputFocused(false)}
            />
            <Pressable
              style={({ pressed }) => [
                styles.reviewSend,
                reviewSending && styles.modalBtnDisabled,
                pressed && styles.pressed,
              ]}
              onPress={() => {
                if (!participants) return;
                if (reviewSending) return;
                setReviewSending(true);
                void (async () => {
                  try {
                    await createReview({
                      conversationId,
                      workerId: participants.workerId,
                      jobId: job.id,
                      rating: reviewRating,
                      comment: reviewComment,
                    });
                    setReviewSubmitted(true);
                    setReview({
                      id: `local-${job.id}`,
                      conversation_id: conversationId,
                      worker_id: participants.workerId,
                      client_id: 'local',
                      job_id: job.id,
                      rating: Math.max(1, Math.min(5, Math.round(reviewRating))),
                      comment: reviewComment.trim(),
                      created_at: new Date().toISOString(),
                    });
                    const r = await fetchReviewForJob(job.id);
                    if (r) setReview(r);
                    toast.success('¡Gracias por tu reseña!', 'Reseña');
                    // Estrellas al día: leer rating actualizado del perfil + refrescar feed.
                    try {
                      const { getSupabaseClient } = await import('../../lib/supabase');
                      const sb = getSupabaseClient();
                      const { data: pr } = await sb
                        .from('profiles')
                        .select('rating_average,review_count,total_jobs_done')
                        .eq('id', participants.workerId)
                        .maybeSingle();
                      if (pr) {
                        const jobsRaw = (pr as { total_jobs_done?: unknown }).total_jobs_done;
                        const jobs =
                          typeof jobsRaw === 'number' && Number.isFinite(jobsRaw)
                            ? Math.max(0, Math.floor(jobsRaw))
                            : undefined;
                        updateWorkerRatings(
                          participants.workerId,
                          Number((pr as { rating_average?: number }).rating_average) || 0,
                          Number((pr as { review_count?: number }).review_count) || 0,
                          jobs,
                        );
                      }
                    } catch {
                      /* ignore */
                    }
                    void refreshFeed();
                  } catch (e) {
                    toast.error(
                      e instanceof Error ? e.message : 'No se pudo enviar la reseña',
                      'Reseña',
                    );
                  } finally {
                    setReviewSending(false);
                  }
                })();
              }}
              accessibilityRole="button"
              accessibilityLabel="Enviar reseña"
            >
              <Text style={styles.reviewSendText}>
                {reviewSending ? 'Enviando…' : 'Enviar reseña'}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </>
    ),
    [
      agendaBusy,
      agendaOpciones,
      chatWriteLocked,
      clientPin,
      conversationId,
      claimAgenda,
      revisitConfirmada,
      revisitConfirmadaVisible,
      handleConfirmAgenda,
      handleConfirmarSaldoTrabajador,
      handleMarcarTrabajoFinalizado,
      handleSaldoPagadoCliente,
      handleRejectAgenda,
      job,
      navigation,
      participants,
      quoteBusy,
      refreshMessages,
      reviewComment,
      reviewRating,
      reviewSending,
      saldoBusy,
      saldoPendiente,
      conformidadAviso,
      conformidadBusy,
      handleConformidadSi,
      showClientAgendaBar,
      showClientConformidadBar,
      showClientDisputaBar,
      showWorkerDisputaBar,
      handleMarcarTrabajoReparado,
      reparadoBusy,
      showClientPinBar,
      showClientSaldoEsperandoBar,
      showClientSaldoPagadoBar,
      showClientWaitingAvailabilityBar,
      review,
      reviewSubmitted,
      showPay,
      showReviewForm,
      showWorkerConformidadBar,
      showWorkerAgendaSentBar,
      showWorkerAvailabilityBar,
      showWorkerSaldoRecibidoBar,
      showWorkerSeñaPagadaBar,
      showWorkerJobBar,
      toast,
      workerJobPaid,
    ],
  );

  const inputContainer = useMemo(() => {
    const composerDisabled = chatBlocked || chatWriteLocked || blockStatusLoading;
    const placeholder = chatWriteLocked
      ? CHAT_LOCK_PLACEHOLDER
      : composerDisabled
        ? 'No podés responder a esta conversación'
        : 'Mensaje…';
    const showClientAttach =
      !composerDisabled &&
      isSupabaseConfigured() &&
      participants?.myRole === 'cliente';

    return (
      <View style={[styles.inputContainer, { paddingBottom: spacing.sm }]}>
        {blockStatus.iBlockedThem ? (
          <View style={styles.unblockRow}>
            <Text style={styles.unblockHint}>Has bloqueado a este usuario.</Text>
            <Pressable
              onPress={handleUnblockUser}
              disabled={blockActionBusy}
              style={({ pressed }) => [styles.unblockLink, pressed && styles.pressed]}
            >
              <Text style={styles.unblockLinkText}>
                {blockActionBusy ? '…' : 'Desbloquear'}
              </Text>
            </Pressable>
          </View>
        ) : null}
        <View style={styles.offplatformComposerNotice}>
          <OffplatformNotice text={composerDisabled ? '' : input} />
        </View>
        <View style={styles.composer}>
          {showClientAttach ? (
            <Pressable
              onPress={openAttachImageMenu}
              disabled={attachingImage || sending}
              accessibilityRole="button"
              accessibilityLabel="Adjuntar imagen"
              hitSlop={8}
              style={({ pressed }) => [
                styles.attachBtn,
                (attachingImage || sending) && styles.sendBtnDisabled,
                pressed && styles.pressed,
              ]}
            >
              {attachingImage ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Ionicons name="image-outline" size={22} color={colors.text} />
              )}
            </Pressable>
          ) : null}
          <TextInput
            style={[styles.input, composerDisabled && styles.inputDisabled]}
            value={composerDisabled ? '' : input}
            onChangeText={setInput}
            placeholder={placeholder}
            placeholderTextColor={colors.textSecondary}
            multiline
            maxLength={2000}
            editable={!composerDisabled}
            onFocus={scrollToLatest}
          />
          {composerDisabled ? (
            <View style={[styles.sendBtn, styles.sendBtnDisabled, styles.sendBtnHidden]}>
              <Ionicons name="send" size={20} color="#fff" />
            </View>
          ) : (
            <Pressable
              style={[
                styles.sendBtn,
                (!input.trim() || sending || attachingImage) && styles.sendBtnDisabled,
              ]}
              onPress={send}
              disabled={
                !input.trim() ||
                sending ||
                attachingImage ||
                (!isSupabaseConfigured() && !connected)
              }
            >
              <Ionicons name="send" size={20} color="#fff" />
            </Pressable>
          )}
        </View>
      </View>
    );
  }, [
    attachingImage,
    blockActionBusy,
    blockStatus.iBlockedThem,
    blockStatusLoading,
    chatBlocked,
    chatWriteLocked,
    connected,
    handleUnblockUser,
    input,
    openAttachImageMenu,
    participants?.myRole,
    scrollToLatest,
    send,
    sending,
  ]);

  const mountChatMessages = shouldMountChatMessageList({
    loading,
    claimLockLoading,
    chatClosedByClaim,
    reviewInputFocused,
  });
  const assumedFooterHeight =
    footerContentHeight > 0 ? footerContentHeight : showReviewForm ? 260 : 88;
  const chatFooterLayout =
    chatBodyHeight > 0
      ? splitChatBodyHeight({
          availableHeight: chatBodyHeight,
          footerContentHeight: assumedFooterHeight,
        })
      : null;

  useEffect(() => {
    if (!reviewInputFocused) return;
    const id = requestAnimationFrame(() => {
      footerScrollRef.current?.scrollToEnd({ animated: false });
    });
    return () => cancelAnimationFrame(id);
  }, [reviewInputFocused, footerContentHeight, chatBodyHeight]);

  function dismissQuoteModal() {
    setQuoteModalOpen(false);
    setQuoteSubmitError(null);
    setEditingQuoteId(null);
  }

  function dismissRecotizarModal() {
    setRecotizarModalOpen(false);
  }

  function quoteDirtyNow() {
    return serviceQuoteIsDirty(
      {
        amountText: quoteNetText,
        detail: quoteDetail,
        warrantyOn: incluyeGarantia,
        warrantyDaysText,
      },
      quoteBaselineRef.current,
    );
  }

  function requestCloseQuote() {
    if (quoteSubmitting) {
      dismissQuoteModal();
      return;
    }
    if (quoteDirtyNow()) {
      pendingNavLeaveRef.current = null;
      quoterLeaveKindRef.current = 'quote';
      setQuoterLeaveOpen(true);
      return;
    }
    dismissQuoteModal();
  }

  function requestCloseRecotizar() {
    if (recotizarSubmitting) {
      dismissRecotizarModal();
      return;
    }
    if (recotizarDraftIsDirty({ amountText: recotizarText, fundamentos: recotizarFundamentos })) {
      pendingNavLeaveRef.current = null;
      quoterLeaveKindRef.current = 'recotizar';
      setQuoterLeaveOpen(true);
      return;
    }
    dismissRecotizarModal();
  }

  closeQuoteRef.current = requestCloseQuote;
  closeRecotizarRef.current = requestCloseRecotizar;
  quoteDirtyRef.current = quoteDirtyNow;
  recotizarDirtyRef.current = () =>
    recotizarDraftIsDirty({ amountText: recotizarText, fundamentos: recotizarFundamentos });

  function acceptQuoterLeave() {
    const navAction = pendingNavLeaveRef.current;
    const kind = quoterLeaveKindRef.current;
    pendingNavLeaveRef.current = null;
    quoterLeaveKindRef.current = null;
    setQuoterLeaveOpen(false);
    if (navAction) {
      allowQuoterLeaveRef.current = true;
      navigation.dispatch(navAction as never);
      allowQuoterLeaveRef.current = false;
      return;
    }
    if (kind === 'recotizar') dismissRecotizarModal();
    else dismissQuoteModal();
  }

  function cancelQuoterLeave() {
    pendingNavLeaveRef.current = null;
    quoterLeaveKindRef.current = null;
    setQuoterLeaveOpen(false);
  }

  return (
    <>
      <ChatSafetyOptionsModal
        visible={safetyMenuOpen}
        iBlockedThem={blockStatus.iBlockedThem}
        onClose={() => setSafetyMenuOpen(false)}
        onReport={() => setReportModalOpen(true)}
        onBlock={handleBlockUser}
        onUnblock={handleUnblockUser}
      />
      <ChatReportUserModal
        visible={reportModalOpen}
        displayName={displayName}
        submitting={reportSubmitting}
        onClose={() => !reportSubmitting && setReportModalOpen(false)}
        onConfirm={handleSubmitReport}
      />
      <ReportarProblemaModal
        visible={problemaOpen && Boolean(job?.id)}
        contratacionId={job?.id ?? ''}
        onClose={() => setProblemaOpen(false)}
        onDone={() => {
          void fetchLatestJobByConversation(conversationId)
            .then((next) => {
              if (next) setJob(next);
            })
            .catch(() => undefined);
          void refreshMessages();
        }}
      />
      <Modal
        visible={Boolean(previewImageMeta)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImageMeta(null)}
      >
        <Pressable style={styles.imagePreviewBackdrop} onPress={() => setPreviewImageMeta(null)}>
          <SafeAreaView style={styles.imagePreviewSafe} edges={['top', 'bottom']}>
            <Pressable
              style={styles.imagePreviewClose}
              onPress={() => setPreviewImageMeta(null)}
              accessibilityRole="button"
              accessibilityLabel="Cerrar imagen"
            >
              <Ionicons name="close" size={28} color="#fff" />
            </Pressable>
            {previewImageMeta ? (
              <ChatStoredImage
                metadata={previewImageMeta}
                style={styles.imagePreviewFull}
                resizeMode="contain"
              />
            ) : null}
          </SafeAreaView>
        </Pressable>
      </Modal>
      <Modal
            visible={quoteModalOpen}
            transparent
            animationType="fade"
            onRequestClose={requestCloseQuote}
          >
            <AppKeyboardAvoidingView style={styles.flex} keyboardVerticalOffset={0}>
              <Pressable style={styles.modalBackdrop} onPress={requestCloseQuote}>
                <Pressable
                  style={[styles.modalCard, { paddingBottom: spacing.lg + Math.max(insets.bottom, 0) }]}
                  onPress={() => {}}
                >
                  <ScrollView
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={styles.modalScrollContent}
                  >
                    <Text style={styles.modalTitle}>
                      {editingQuoteId ? 'Editar presupuesto' : 'Cotizar'}
                    </Text>
                    <Text style={styles.modalText}>Ingresá el monto que querés cobrar.</Text>

                    <Text style={styles.fieldLabel}>Monto a cobrar</Text>
                    <TextInput
                      value={quoteNetText}
                      onChangeText={onChangeQuoteNetText}
                      placeholder="0"
                      keyboardType="number-pad"
                      inputMode="numeric"
                      returnKeyType="done"
                      style={styles.quoteInput}
                      placeholderTextColor={colors.textSecondary}
                      accessibilityLabel="Monto a cobrar"
                    />

                    <Text style={styles.fieldLabel}>Detalle del servicio *</Text>
                    <TextInput
                      value={quoteDetail}
                      onChangeText={setQuoteDetail}
                      placeholder="Ej: instalación + materiales, tiempos, condiciones…"
                      placeholderTextColor={colors.textSecondary}
                      style={styles.quoteDetailInput}
                      multiline
                      maxLength={1200}
                    />
                    <OffplatformNotice text={quoteDetail} />

                    <Pressable
                      onPress={() => setIncluyeGarantia((on) => !on)}
                      style={styles.warrantyRow}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: incluyeGarantia }}
                      accessibilityLabel="Incluye garantía"
                    >
                      <Ionicons
                        name={incluyeGarantia ? 'checkbox' : 'square-outline'}
                        size={22}
                        color={incluyeGarantia ? colors.primary : colors.textSecondary}
                      />
                      <Text style={styles.warrantyRowText}>Incluye garantía</Text>
                    </Pressable>

                    {incluyeGarantia ? (
                      <>
                        <Text style={styles.fieldLabel}>Días de garantía</Text>
                        <TextInput
                          value={warrantyDaysText}
                          onChangeText={(t) => setWarrantyDaysText(t.replace(/\D/g, '').slice(0, 2))}
                          placeholder="1 a 60"
                          keyboardType="number-pad"
                          inputMode="numeric"
                          returnKeyType="done"
                          maxLength={2}
                          style={styles.quoteInput}
                          placeholderTextColor={colors.textSecondary}
                          accessibilityLabel="Días de garantía"
                        />
                        <Text style={styles.warrantyHint}>Puede ir de 1 a 60 días.</Text>
                        {warrantyError ? (
                          <Text style={styles.quoteModerationWarning}>{warrantyError}</Text>
                        ) : null}
                      </>
                    ) : null}

                    {quoteSubmitError ? (
                      <Text style={styles.quoteModerationWarning} accessibilityRole="alert">
                        {quoteSubmitError}
                      </Text>
                    ) : null}

                    <View style={styles.modalActions}>
                      <Pressable
                        style={({ pressed }) => [
                          styles.modalBtn,
                          styles.modalBtnGhost,
                          pressed && styles.pressed,
                        ]}
                        onPress={requestCloseQuote}
                      >
                        <Text style={styles.modalBtnGhostText}>Cancelar</Text>
                      </Pressable>
                      <Pressable
                        style={({ pressed }) => [
                          styles.modalBtn,
                          styles.modalBtnPrimary,
                          (quoteNetNum <= 0 ||
                            !quoteDetail.trim() ||
                            quoteSubmitting ||
                            Boolean(warrantyError) ||
                            !participants ||
                            participants.myRole !== 'trabajador') &&
                            styles.modalBtnDisabled,
                          pressed && styles.pressed,
                        ]}
                        onPress={() => {
                          if (!participants || participants.myRole !== 'trabajador') return;
                          if (quoteNetNum <= 0) return;
                          if (!quoteDetail.trim()) {
                            toast.error('El detalle del servicio es obligatorio.', 'Presupuesto');
                            return;
                          }
                          if (warrantyError) {
                            toast.error(warrantyError, 'Presupuesto');
                            return;
                          }
                          if (quoteSubmitting) return;
                          setQuoteSubmitting(true);
                          setQuoteSubmitError(null);
                          void (async () => {
                            try {
                              if (editingQuoteId) {
                                await editarCotizacion({
                                  contratacionId: editingQuoteId,
                                  precioTrabajador: quoteNetNum,
                                  serviceDetail: quoteDetail,
                                  warrantyDays: incluyeGarantia ? warrantyDaysNum : null,
                                });
                              } else {
                                await createQuote({
                                  conversationId,
                                  workerId: participants.workerId,
                                  clientId: participants.clientId,
                                  netAmount: quoteNetNum,
                                  serviceDetail: quoteDetail,
                                  replacesQuoteId,
                                  warrantyDays: incluyeGarantia ? warrantyDaysNum : null,
                                });
                              }
                              dismissQuoteModal();
                              setQuoteNetAmount(0);
                              setQuoteNetText('');
                              setQuoteDetail('');
                              setIncluyeGarantia(false);
                              setWarrantyDaysText('');
                              setReplacesQuoteId(null);
                              await refreshQuotes();
                              await refreshMessages();
                              scrollToLatest();
                            } catch (e) {
                              const msg = mapChatSendError(e);
                              setQuoteSubmitError(msg);
                              toast.error(msg, 'Presupuesto');
                            } finally {
                              setQuoteSubmitting(false);
                            }
                          })();
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Enviar presupuesto"
                        disabled={
                          quoteNetNum <= 0 ||
                          !quoteDetail.trim() ||
                          quoteSubmitting ||
                          Boolean(warrantyError) ||
                          !participants ||
                          participants.myRole !== 'trabajador'
                        }
                      >
                        <Text style={styles.modalBtnPrimaryText}>Enviar</Text>
                      </Pressable>
                    </View>
                  </ScrollView>
                </Pressable>
              </Pressable>
            </AppKeyboardAvoidingView>
          </Modal>

          <Modal
            visible={recotizarModalOpen}
            transparent
            animationType="fade"
            onRequestClose={requestCloseRecotizar}
          >
            <AppKeyboardAvoidingView style={styles.flex} keyboardVerticalOffset={0}>
              <Pressable style={styles.modalBackdrop} onPress={requestCloseRecotizar}>
                <Pressable
                  style={[styles.modalCard, { paddingBottom: spacing.lg + Math.max(insets.bottom, 0) }]}
                  onPress={() => {}}
                >
                  <ScrollView
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={styles.modalScrollContent}
                  >
                    <Text style={styles.modalTitle}>Recotizar</Text>
                    <Text style={styles.modalText}>
                      Ingresá el monto nuevo que querés cobrar y por qué cambia.
                    </Text>
                    <Text style={styles.fieldLabel}>Monto a cobrar</Text>
                    <TextInput
                      value={recotizarText}
                      onChangeText={onChangeRecotizarText}
                      placeholder="0"
                      keyboardType="number-pad"
                      inputMode="numeric"
                      returnKeyType="done"
                      style={styles.quoteInput}
                      placeholderTextColor={colors.textSecondary}
                      accessibilityLabel="Monto a cobrar de la recotización"
                    />
                    <Text style={styles.fieldLabel}>Fundamentos *</Text>
                    <TextInput
                      value={recotizarFundamentos}
                      onChangeText={setRecotizarFundamentos}
                      placeholder="Por qué hace falta un monto distinto"
                      placeholderTextColor={colors.textSecondary}
                      style={styles.quoteDetailInput}
                      multiline
                      maxLength={1000}
                      accessibilityLabel="Fundamentos de la recotización"
                    />
                    <OffplatformNotice text={recotizarFundamentos} />
                    <View style={styles.modalActions}>
                      <Pressable
                        style={({ pressed }) => [
                          styles.modalBtn,
                          styles.modalBtnGhost,
                          pressed && styles.pressed,
                        ]}
                        onPress={requestCloseRecotizar}
                      >
                        <Text style={styles.modalBtnGhostText}>Cancelar</Text>
                      </Pressable>
                      <Pressable
                        style={({ pressed }) => [
                          styles.modalBtn,
                          styles.modalBtnPrimary,
                          (recotizarSubmitting ||
                            Boolean(recotizarAmountError(recotizarAmount, job?.precio_trabajador ?? null)) ||
                            Boolean(recotizarFundamentosError(recotizarFundamentos))) &&
                            styles.modalBtnDisabled,
                          pressed && styles.pressed,
                        ]}
                        disabled={
                          recotizarSubmitting ||
                          Boolean(recotizarAmountError(recotizarAmount, job?.precio_trabajador ?? null)) ||
                          Boolean(recotizarFundamentosError(recotizarFundamentos))
                        }
                        onPress={() => {
                          if (!job || participants?.myRole !== 'trabajador') return;
                          const amountError = recotizarAmountError(
                            recotizarAmount,
                            job.precio_trabajador,
                          );
                          const textError = recotizarFundamentosError(recotizarFundamentos);
                          if (amountError) {
                            toast.error(amountError, 'Recotizar');
                            return;
                          }
                          if (textError) {
                            toast.error(textError, 'Recotizar');
                            return;
                          }
                          if (recotizarSubmitting) return;
                          setRecotizarSubmitting(true);
                          void (async () => {
                            try {
                              await recotizarEnCurso(
                                job.id,
                                recotizarAmount,
                                offplatformSubmitText(recotizarFundamentos, 10),
                              );
                              setRecotizarModalOpen(false);
                              setRecotizarAmount(0);
                              setRecotizarText('');
                              setRecotizarFundamentos('');
                              const next = await fetchLatestJobByConversation(conversationId);
                              if (next) setJob(next);
                              await refreshMessages();
                              scrollToLatest();
                              toast.success('Recotización enviada.', 'Recotizar');
                            } catch (e) {
                              toast.error(
                                textoVisibleSinSena(mapChatSendError(e)),
                                'Recotizar',
                              );
                            } finally {
                              setRecotizarSubmitting(false);
                            }
                          })();
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Enviar recotización"
                      >
                        <Text style={styles.modalBtnPrimaryText}>
                          {recotizarSubmitting ? 'Enviando…' : 'Enviar'}
                        </Text>
                      </Pressable>
                    </View>
                  </ScrollView>
                </Pressable>
              </Pressable>
            </AppKeyboardAvoidingView>
          </Modal>

          <Modal
            visible={confirmDelete}
            transparent
            animationType="fade"
            onRequestClose={() => setConfirmDelete(false)}
          >
            <Pressable style={styles.modalBackdrop} onPress={() => setConfirmDelete(false)}>
              <Pressable style={styles.modalCard} onPress={() => {}}>
                <Text style={styles.modalTitle}>Eliminar chat</Text>
                <Text style={styles.modalText}>
                  Se archivará la conversación con {displayName} para ambos. Si vuelven a
                  contactarse, empezarán un chat nuevo sin el historial anterior.
                </Text>
                <View style={styles.modalActions}>
                  <Pressable
                    style={({ pressed }) => [
                      styles.modalBtn,
                      styles.modalBtnGhost,
                      pressed && styles.pressed,
                    ]}
                    onPress={() => setConfirmDelete(false)}
                    disabled={deleting}
                  >
                    <Text style={styles.modalBtnGhostText}>Cancelar</Text>
                  </Pressable>
                  <Pressable
                    style={({ pressed }) => [
                      styles.modalBtn,
                      styles.modalBtnDanger,
                      pressed && styles.pressed,
                    ]}
                    onPress={() => {
                      if (!myId || deleting) return;
                      Alert.alert(
                        'Eliminar chat',
                        '¿Archivar esta conversación? Ambos dejarán de verla; un nuevo contacto abre un chat en blanco.',
                        [
                          { text: 'Cancelar', style: 'cancel' },
                          {
                            text: 'Eliminar',
                            style: 'destructive',
                            onPress: () => {
                              setConfirmDelete(false);
                              setDeleting(true);
                              suppressRemovedConversationNotice();
                              void (async () => {
                                try {
                                  await deleteConversation(myId, conversationId);
                                  await reconcileInboxFromServer({ force: true });
                                  toast.success('Chat eliminado.', 'Mensajes');
                                  leaveChat();
                                } catch (e) {
                                  console.error('[delete chat:detail]', e);
                                  toast.error(
                                    e instanceof Error ? e.message : 'No se pudo eliminar el chat',
                                    'Mensajes',
                                  );
                                } finally {
                                  setDeleting(false);
                                }
                              })();
                            },
                          },
                        ],
                      );
                    }}
                    disabled={deleting}
                  >
                    <Text style={styles.modalBtnDangerText}>
                      {deleting ? 'Eliminando…' : 'Eliminar'}
                    </Text>
                  </Pressable>
                </View>
              </Pressable>
            </Pressable>
      </Modal>

      <ConfirmLeaveModal
        visible={quoterLeaveOpen}
        onCancel={cancelQuoterLeave}
        onAccept={acceptQuoterLeave}
      />

      {/* Safe top propio: el stack header nativo está oculto en ChatConversation */}
      <SafeAreaView style={styles.flex} edges={['top']}>
        <View style={styles.header}>
          {/* Una sola fila: back + nombre + chips + ⋮/trash */}
          <View style={styles.headerTopRow}>
            <Pressable
              onPress={leaveChat}
              accessibilityRole="button"
              accessibilityLabel="Volver"
              hitSlop={8}
              style={({ pressed }) => [styles.headerIconBtn, pressed && styles.pressed]}
            >
              <Ionicons name="chevron-back" size={24} color={colors.text} />
            </Pressable>

            <View style={styles.headerIdentity}>
              <View style={styles.headerAvatar}>
                {peerAvatarUrl ? (
                  <ClickableAvatar
                    uri={peerAvatarUrl}
                    style={styles.headerAvatarImg}
                    fill
                    accessibilityLabel={peerAvatarAccessibilityLabel(participants?.myRole)}
                  />
                ) : (
                  <Text style={styles.headerAvatarText}>{initialsFromName(displayName)}</Text>
                )}
              </View>
              <View style={styles.headerNameColumn}>
                {profileWorkerId ? (
                  <Pressable
                    onPress={openWorkerProfile}
                    accessibilityRole="button"
                    accessibilityLabel={`Ver perfil de ${displayName}`}
                    hitSlop={6}
                    style={styles.headerNamePressable}
                  >
                    <Text
                      style={[styles.headerName, styles.headerNameLink]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.7}
                      ellipsizeMode="tail"
                    >
                      {displayName}
                    </Text>
                  </Pressable>
                ) : (
                  <Text
                    style={styles.headerName}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.7}
                    ellipsizeMode="tail"
                  >
                    {displayName}
                  </Text>
                )}
                {headerSubtitleVisible ? (
                  <Text style={styles.headerTrade} numberOfLines={1} ellipsizeMode="tail">
                    {headerSubtitle}
                  </Text>
                ) : null}
                {!isSupabaseConfigured() && !connected ? (
                  <Text style={styles.headerWarn} numberOfLines={1}>
                    Reconectando…
                  </Text>
                ) : null}
              </View>
              {isSupabaseConfigured() && participants?.myRole === 'trabajador' && !chatBlocked && !chatWriteLocked ? (
                <View style={styles.headerChipsInline}>
                  <Pressable
                    onPress={() => {
                      if (quoteChip.mode === 'recotizar_pendiente') {
                        toast.warning('Ya hay una recotización pendiente de respuesta.', 'Recotizar');
                        return;
                      }
                      if (quoteChip.mode === 'cotizar_bloqueado') {
                        toast.warning('Ya hay un trabajo activo en este chat.', 'Trabajo');
                        return;
                      }
                      if (quoteChip.mode === 'recotizar') {
                        setRecotizarModalOpen(true);
                        setRecotizarAmount(0);
                        setRecotizarText('');
                        setRecotizarFundamentos('');
                        return;
                      }
                      quoteBaselineRef.current = EMPTY_SERVICE_QUOTE;
                      setQuoteModalOpen(true);
                      setEditingQuoteId(null);
                      setReplacesQuoteId(null);
                      setQuoteNetAmount(0);
                      setQuoteNetText('');
                      setQuoteDetail('');
                      setIncluyeGarantia(false);
                      setWarrantyDaysText('');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={quoteChip.label}
                    hitSlop={{ top: 6, bottom: 6, left: 0, right: 0 }}
                    style={({ pressed }) => [
                      styles.headerActionChip,
                      quoteChip.disabled && styles.modalBtnDisabled,
                      pressed && styles.pressed,
                    ]}
                    disabled={quoteChip.disabled}
                  >
                    <Ionicons name="calculator-outline" size={16} color={colors.text} />
                    <Text style={styles.headerActionChipText}>{quoteChip.label}</Text>
                  </Pressable>
                  {materialsAllowed ? (
                  <Pressable
                    onPress={() => {
                      if (!participants.clientId) {
                        toast.warning('No se pudo identificar al cliente de este chat.', 'Materiales');
                        return;
                      }
                      (navigation as any).navigate('CreateMaterialRequest', {
                        clientId: participants.clientId,
                        conversationId,
                      });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Cotizaciones de materiales"
                    hitSlop={{ top: 6, bottom: 6, left: 0, right: 0 }}
                    style={({ pressed }) => [styles.headerActionChip, pressed && styles.pressed]}
                  >
                    <Ionicons name="clipboard-outline" size={16} color={colors.text} />
                    <Text style={styles.headerActionChipText}>Materiales</Text>
                  </Pressable>
                  ) : null}
                </View>
              ) : null}
            </View>

            <View style={styles.headerIconCluster}>
              {isSupabaseConfigured() && otherUserId ? (
                <Pressable
                  onPress={() => setSafetyMenuOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Opciones de seguridad"
                  hitSlop={8}
                  style={({ pressed }) => [styles.headerIconBtn, pressed && styles.pressed]}
                >
                  <Ionicons name="ellipsis-vertical" size={20} color={colors.textSecondary} />
                </Pressable>
              ) : null}
              {chatWriteLocked ? null : (
              <Pressable
                onPress={() => setConfirmDelete(true)}
                accessibilityRole="button"
                accessibilityLabel="Eliminar chat"
                hitSlop={8}
                style={({ pressed }) => [styles.headerIconBtn, pressed && styles.pressed]}
              >
                <Ionicons name="trash-outline" size={20} color={colors.textSecondary} />
              </Pressable>
              )}
            </View>
          </View>
          {distanceCaption ? (
            <View style={styles.headerDistanceRow}>
              <View
                style={styles.headerDistance}
                accessible
                accessibilityRole="text"
                accessibilityLabel={distanceCaption}
              >
                <Ionicons name="location-outline" size={11} color={colors.textSecondary} />
                <Text style={styles.headerDistanceText} numberOfLines={1} ellipsizeMode="tail">
                  {distanceCaption}
                </Text>
              </View>
            </View>
          ) : null}
        </View>

        {participants?.myRole === 'cliente' && !chatWriteLocked ? (
          <JobAddressBanner
            conversationId={conversationId}
            estadoPago={job?.estado_pago}
            role="cliente"
          />
        ) : null}

        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          enabled={Platform.OS === 'ios'}
          keyboardVerticalOffset={keyboardVerticalOffset}
        >
          {mountChatMessages ? (
            <View
              style={styles.chatBody}
              onLayout={(e) => {
                const next = Math.round(e.nativeEvent.layout.height);
                setChatBodyHeight((prev) => (prev === next ? prev : next));
              }}
            >
              <View style={styles.messagePane} collapsable={false}>
                <FlatList
                  ref={listRef}
                  inverted
                  data={visibleMessages}
                  keyExtractor={(item, index) => listKey(item?.id ?? item?.clientMessageId, index, 'msg')}
                  renderItem={renderItem}
                  style={styles.list}
                  initialNumToRender={20}
                  maxToRenderPerBatch={24}
                  windowSize={10}
                  removeClippedSubviews={false}
                  maintainVisibleContentPosition={{
                    minIndexForVisible: 0,
                    autoscrollToTopThreshold: 24,
                  }}
                  contentContainerStyle={[
                    styles.listContent,
                    messages.length === 0 && styles.listEmptyInverted,
                  ]}
                  ListEmptyComponent={
                    <Text style={styles.emptyText}>Escribí un mensaje para iniciar el contacto</Text>
                  }
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode="interactive"
                />
              </View>
              <View
                style={[
                  styles.chatFooter,
                  chatFooterLayout ? { height: chatFooterLayout.footerHeight } : null,
                ]}
              >
                <ScrollView
                  ref={footerScrollRef}
                  style={chatFooterLayout ? styles.chatFooterScroll : undefined}
                  contentContainerStyle={styles.chatFooterContent}
                  keyboardShouldPersistTaps="handled"
                  bounces={false}
                  nestedScrollEnabled
                  scrollEnabled={chatFooterLayout?.footerScrolls ?? true}
                  onContentSizeChange={(_width, height) => {
                    const next = Math.round(height);
                    if (next < 24) return;
                    setFooterContentHeight((prev) => (Math.abs(prev - next) < 2 ? prev : next));
                  }}
                >
                  <View>
                    {chatActionBars}
                    {reviewInputFocused ? null : inputContainer}
                  </View>
                </ScrollView>
              </View>
            </View>
          ) : loading || claimLockLoading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : (
            <View style={styles.claimClosedWrap}>
              <Ionicons name="chatbubble-ellipses-outline" size={36} color={colors.textSecondary} />
              <Text style={styles.claimClosedTitle}>{CHAT_CERRADO_POR_RECLAMO}</Text>
              <Text style={styles.claimClosedText}>{CHAT_CERRADO_POR_RECLAMO_DETALLE}</Text>
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  header: {
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  /** Fila única: [←] identity+chips(flex:1,minWidth:0) [⋮][🗑] */
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    minHeight: 44,
  },
  /** Fila: [foto] [columna nombre + subtítulo, flex] [chips angostos, centrados]. */
  headerIdentity: {
    flex: 1,
    minWidth: 0,
    marginHorizontal: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginRight: 8,
  },
  headerAvatarImg: { width: '100%', height: '100%' },
  headerAvatarText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  headerNameColumn: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  headerNamePressable: {
    flexShrink: 1,
    minWidth: 0,
    alignSelf: 'stretch',
  },
  /** Cotizar y Materiales, uno al lado del otro y centrados en la fila del nombre. */
  headerChipsInline: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    justifyContent: 'center',
    gap: 2,
    flexShrink: 0,
    marginLeft: 2,
  },
  headerIconCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headerName: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.2,
    flexShrink: 1,
    width: '100%',
  },
  headerNameLink: { textDecorationLine: 'underline' },
  headerTrade: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 1,
  },
  /**
   * Debajo del nombre, alineada con él: el back (40) + margen de la identidad
   * + el avatar. No entra en la fila de Cotizar/Materiales, así el nombre
   * conserva el ancho del rediseño.
   */
  headerDistanceRow: {
    marginTop: 1,
    paddingLeft: 40 + spacing.xs + 36 + 8,
    paddingRight: spacing.xs,
  },
  headerDistance: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    gap: 3,
  },
  headerDistanceText: {
    flexShrink: 1,
    fontSize: 11,
    lineHeight: 13,
    fontWeight: '500',
    letterSpacing: 0.1,
    color: colors.textSecondary,
  },
  headerWarn: { fontSize: 12, fontWeight: '700', color: colors.primary, marginTop: 2 },
  /**
   * Ícono arriba y la palabra abajo, chica y centrada.
   * El chip queda más angosto para que el nombre entre; si aún no entra, la letra
   * baja hasta minimumFontScale y el ellipsis es el último recurso.
   */
  headerActionChip: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    flexShrink: 0,
  },
  headerActionChipText: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: colors.text,
    textAlign: 'center',
    includeFontPadding: false,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  chatBody: { flex: 1, minHeight: 0 },
  /** El historial no se achica a 0 cuando el teclado abre la reseña. */
  messagePane: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minHeight: CHAT_MESSAGE_LIST_MIN_HEIGHT,
  },
  chatFooter: {
    flexGrow: 0,
    flexShrink: 1,
    minHeight: 0,
    overflow: 'hidden',
  },
  chatFooterScroll: { flex: 1 },
  chatFooterContent: { flexGrow: 0 },
  list: { flex: 1 },
  inputContainer: {
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  lockBanner: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.card,
    backgroundColor: '#F8F1E7',
    borderWidth: 1,
    borderColor: '#E6D3B8',
  },
  lockBannerText: {
    color: '#6B4E2E',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  listContent: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  listEmptyInverted: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  emptyText: {
    textAlign: 'center',
    color: colors.textSecondary,
    fontSize: 15,
    fontWeight: '600',
    paddingHorizontal: spacing.xl,
  },
  claimClosedWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.sm,
  },
  claimClosedTitle: {
    marginTop: spacing.sm,
    textAlign: 'center',
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
  },
  claimClosedText: {
    textAlign: 'center',
    color: colors.textSecondary,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
  },
  row: { marginVertical: 4, maxWidth: '100%' },
  rowMine: { alignItems: 'flex-end' },
  rowOther: { alignItems: 'flex-start' },
  bubble: {
    maxWidth: '86%',
    borderRadius: radii.card,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  bubbleMine: { backgroundColor: '#0D9488' },
  bubbleOther: { backgroundColor: '#E5E7EB' },
  bubbleText: { fontSize: 16, lineHeight: 22 },
  bubbleTextMine: { color: '#fff' },
  bubbleTextOther: { color: colors.text },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  time: { fontSize: 11, fontWeight: '600' },
  timeMine: { color: 'rgba(255,255,255,0.85)' },
  timeOther: { color: colors.textSecondary },
  failed: { fontSize: 11, fontWeight: '700', color: '#FECACA' },
  tick: { fontSize: 12, fontWeight: '900' },
  tickMine: { color: 'rgba(255,255,255,0.85)' },
  tickSeen: { color: '#34B7F1' },
  offplatformComposerNotice: {
    paddingHorizontal: spacing.md,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    gap: spacing.sm,
  },
  unblockRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  unblockHint: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  unblockLink: {
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  unblockLinkText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
    textDecorationLine: 'underline',
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    borderRadius: radii.input,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.background,
  },
  inputDisabled: {
    opacity: 0.55,
    backgroundColor: '#ECECEC',
  },
  sendBtnHidden: {
    opacity: 0.35,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: { opacity: 0.45 },
  attachBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(17,24,39,0.05)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(17,24,39,0.10)',
  },
  imageBubble: {
    maxWidth: '78%',
    borderRadius: 16,
    padding: 6,
    overflow: 'hidden',
  },
  chatImage: {
    width: 220,
    height: 220,
    borderRadius: 12,
    backgroundColor: '#E5E7EB',
  },
  imagePreviewBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
  },
  imagePreviewSafe: {
    flex: 1,
  },
  imagePreviewClose: {
    alignSelf: 'flex-end',
    padding: spacing.md,
  },
  imagePreviewFull: {
    flex: 1,
    width: '100%',
  },
  pressed: { opacity: 0.9 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    maxHeight: '86%',
  },
  modalScrollContent: { paddingBottom: spacing.md },
  modalTitle: { fontSize: 18, fontWeight: '900', color: colors.text },
  modalText: { marginTop: spacing.sm, fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.lg },
  modalBtn: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1 },
  modalBtnGhost: { borderColor: colors.border, backgroundColor: 'transparent' },
  modalBtnGhostText: { color: colors.text, fontWeight: '800' },
  modalBtnPrimary: { borderColor: colors.primary, backgroundColor: colors.primary },
  modalBtnPrimaryText: { color: '#fff', fontWeight: '900' },
  modalBtnDisabled: { opacity: 0.55 },
  modalBtnDanger: { borderColor: '#DC2626', backgroundColor: '#DC2626' },
  modalBtnDangerText: { color: '#fff', fontWeight: '900' },

  fieldLabel: { marginTop: spacing.md, fontSize: 12, fontWeight: '900', color: colors.textSecondary },
  quoteInput: {
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.input,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    backgroundColor: colors.background,
  },
  quoteModerationWarning: {
    marginTop: spacing.sm,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.error,
  },
  warrantyRow: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  warrantyRowText: { flex: 1, fontSize: 15, fontWeight: '800', color: colors.text },
  warrantyHint: { marginTop: spacing.xs, fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  quoteDetailInput: {
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.input,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.text,
    backgroundColor: colors.background,
    minHeight: 90,
    textAlignVertical: 'top',
  },

  quoteCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 12,
    ...shadows.card,
  },
  quoteTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-start',
    columnGap: spacing.sm,
    rowGap: spacing.xs,
  },
  quoteBadge: {
    flexGrow: 0,
    flexShrink: 0,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(17,24,39,0.12)',
    backgroundColor: 'rgba(17,24,39,0.05)',
  },
  quoteBadgeAccepted: { borderColor: 'rgba(13,148,136,0.35)', backgroundColor: 'rgba(13,148,136,0.10)' },
  quoteBadgeSeñaPagada: { borderColor: 'rgba(13,148,136,0.35)', backgroundColor: 'rgba(13,148,136,0.10)' },
  quoteBadgeRejected: { borderColor: 'rgba(220,38,38,0.35)', backgroundColor: 'rgba(220,38,38,0.10)' },
  quoteBadgePaid: { borderColor: 'rgba(59,130,246,0.35)', backgroundColor: 'rgba(59,130,246,0.10)' },
  quoteBadgeText: {
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.text,
  },
  quoteCardAccepted: { borderColor: 'rgba(13,148,136,0.35)' },
  quoteCardSeñaPagada: { borderColor: 'rgba(13,148,136,0.35)' },
  quoteCardRejected: { borderColor: 'rgba(220,38,38,0.35)' },
  quoteCardPaid: { borderColor: 'rgba(59,130,246,0.35)' },
  quoteTitle: {
    flexGrow: 0,
    flexShrink: 0,
    maxWidth: '100%',
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: colors.text,
  },
  quoteBody: {
    alignSelf: 'stretch',
    gap: 10,
  },
  quoteDetail: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.text,
    fontWeight: '500',
  },
  quoteAddressRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  quoteAddressIcon: { marginTop: 2 },
  quoteAddressText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.text,
  },
  quoteWarranty: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  quoteLine: { fontSize: 14, lineHeight: 20, color: colors.textSecondary, marginTop: 4 },
  quoteStrong: { color: colors.text, fontWeight: '900' },
  quoteStatus: { marginTop: spacing.sm, fontSize: 13, fontWeight: '800', color: colors.textSecondary },
  quoteStatusStrong: { color: colors.text, fontWeight: '900' },
  quoteMeta: { fontSize: 11, lineHeight: 14, fontWeight: '600', color: colors.textSecondary },
  quoteActions: { flexDirection: 'row', gap: spacing.sm },
  quoteBtn: {
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
  },
  quoteBtnSolo: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 'auto',
    alignSelf: 'stretch',
  },
  quoteBtnGhost: { borderColor: colors.border, backgroundColor: 'transparent' },
  quoteBtnGhostText: { color: colors.text, fontWeight: '900' },
  quoteBtnPrimary: { borderColor: colors.primary, backgroundColor: colors.primary },
  quoteBtnPrimaryText: { color: '#fff', fontWeight: '900' },
  materialQuoteBtn: {
    minHeight: 48,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  materialQuoteBtnText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 15,
    lineHeight: 20,
    textAlign: 'center',
  },
  quoteBtnDisabled: { opacity: 0.45 },

  systemRow: {
    alignItems: 'center',
    marginVertical: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  systemCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: 'rgba(13,148,136,0.08)',
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: 'rgba(13,148,136,0.22)',
    padding: spacing.md,
    gap: spacing.xs,
  },
  systemText: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.text,
    fontWeight: '600',
  },
  systemMeta: {
    marginTop: spacing.xs,
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    alignSelf: 'flex-end',
  },

  payBar: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: 'rgba(13,148,136,0.25)',
    backgroundColor: 'rgba(13,148,136,0.08)',
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  completeBar: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: 'rgba(59,130,246,0.22)',
    backgroundColor: 'rgba(59,130,246,0.07)',
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  completeBarStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  completeBarStackedWrapper: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: 'rgba(59,130,246,0.22)',
    backgroundColor: 'rgba(59,130,246,0.07)',
    padding: spacing.sm,
    overflow: 'hidden',
  },
  conformidadActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  conformidadBtnGhost: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  conformidadBtnGhostText: { fontSize: 13, fontWeight: '800', color: colors.text },
  conformidadBtnPrimary: {
    flex: 1,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  conformidadBtnPrimaryText: { fontSize: 13, fontWeight: '800', color: '#fff' },
  payBarText: { flex: 1, minWidth: 0 },
  payTitle: { fontSize: 14, fontWeight: '900', color: colors.text },
  paySubtitle: { marginTop: 3, fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  conformidadAutoHint: { marginTop: 2, fontSize: 12, color: colors.textSecondary },
  payBtn: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  payBtnText: { color: '#fff', fontWeight: '900' },

  reviewCard: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  reviewTitle: { fontSize: 15, fontWeight: '900', color: colors.text },
  starsRow: { flexDirection: 'row', gap: 6, marginTop: spacing.sm },
  reviewInput: {
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.input,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.text,
    backgroundColor: colors.background,
    minHeight: 74,
  },
  reviewSend: {
    marginTop: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  reviewSendText: { color: '#fff', fontWeight: '900' },

});
