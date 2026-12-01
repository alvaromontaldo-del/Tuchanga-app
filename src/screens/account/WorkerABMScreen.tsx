import { Ionicons } from '@expo/vector-icons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Image,
  InteractionManager,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AppScreen } from '../../components/layout/AppScreen';
import { AppButton } from '../../components/common/AppButton';
import { ModeratedTextField } from '../../components/common/ModeratedTextField';
import { useAppToast } from '../../components/toast/toast';
import { TradeSearchModal } from '../../components/search/TradeSearchModal';
import { ImagePickerComponent } from '../../components/common/ImagePickerComponent';
import { AntecedentesPenalesCard } from '../../components/profile/AntecedentesPenalesCard';
import { MatriculasPorOficio } from '../../components/profile/MatriculasPorOficio';
import { IntroVideoEditor } from '../../components/profile/IntroVideoEditor';
import { colors, radii, spacing } from '../../constants/theme';
import { isSupabaseConfigured } from '../../config/supabase';
import {
  type WorkerBaseLocation,
  type WorkerProfile,
  type WorkerTrade,
  useWorkerProfile,
} from '../../context/WorkerProfileContext';
import { useAuth } from '../../context/AuthContext';
import { useFeed } from '../../context/FeedContext';
import { useUserMode } from '../../context/UserModeContext';
import { useCommerceShell } from '../../context/CommerceShellContext';
import { ProfessionalRestorePanel } from '../../components/profile/ProfessionalRestorePanel';
import { canRestoreProfessionalProfile, isProfessionalDeactivated } from '../../utils/professionalDeactivated';
import type { AccountStackScreenProps } from '../../navigation/accountTypes';
import {
  deactivateProfessionalProfileInSupabase,
  fetchCurrentUserProfileFromSupabase,
  restoreProfessionalProfileInSupabase,
  persistWorkerGeoToSupabase,
  persistWorkerJobsToSupabase,
  persistProfessionalDescriptionInSupabase,
} from '../../services/supabaseUser';
import { fetchSearchWorkerHitsFromSupabase } from '../../services/searchWorkersSupabase';
import {
  fetchMyAtiendeUrgencias,
  isMissingUrgenciasSchema,
  setMyAtiendeUrgencias,
} from '../../services/urgenciasSupabase';
import {
  ATIENDE_URGENCIAS_HINT,
  ATIENDE_URGENCIAS_TITLE,
  toggleAtiendeUrgencias,
} from '../../utils/urgencias';
import { matriculaCardMode } from '../../utils/matriculaVerificada';
import { mapContentModerationError } from '../../utils/contentModerationErrors';
import { OFFPLATFORM_PROFILE_NOTICE, redactOffplatformContact } from '../../utils/offplatformContact';
import type { AuthUser } from '../../services/auth';

type Props = AccountStackScreenProps<'WorkerABM'>;

/** Ubicación válida del perfil de cuenta (misma que búsqueda / registro). */
function profileBaseFromUser(user: AuthUser | null): WorkerBaseLocation | null {
  const b = user?.baseLocation;
  if (!b) return null;
  const addr = b.address?.trim() ?? '';
  if (addr.length < 4) return null;
  if (b.lat == null || b.lng == null || !Number.isFinite(b.lat) || !Number.isFinite(b.lng)) {
    return null;
  }
  if (Math.abs(b.lat) < 1e-6 && Math.abs(b.lng) < 1e-6) return null;
  return { address: addr, lat: b.lat, lng: b.lng };
}

function normalizeDigitsOnly(input: string) {
  return input.replace(/[^0-9]/g, '');
}

function clampInt(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function newTrade(seed: Partial<WorkerTrade> = {}): WorkerTrade {
  return {
    id: `t_${Math.random().toString(16).slice(2)}`,
    name: seed.name ?? '',
    isPrimary: seed.isPrimary ?? false,
    yearsExperience: seed.yearsExperience ?? null,
    description: seed.description ?? '',
  };
}

type ValidationIssue = { field: string; scroll: string; msg: string };

function validateDetailed(
  trades: WorkerTrade[],
  professionalDescription: string,
  profileBase: WorkerBaseLocation | null,
  coverageKmStr: string,
): { errors: Record<string, string>; scrollToKey: string | null } {
  const issues: ValidationIssue[] = [];

  for (let i = 0; i < trades.length; i++) {
    const t = trades[i];
    const hasName = t.name.trim().length > 0;
    if (
      !hasName &&
      (t.description.trim().length > 0 || (Number(t.yearsExperience) || 0) !== 0)
    ) {
      issues.push({
        field: `trade_${i}_name`,
        scroll: `trade_${i}`,
        msg: 'Elegí un oficio o vaciá los demás campos de esta fila.',
      });
    }
  }

  const named = trades
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => t.name.trim().length > 0);

  if (named.length === 0) {
    issues.push({
      field: 'trade_0_name',
      scroll: 'trade_0',
      msg: 'Cargá al menos un oficio.',
    });
  }

  if (named.length > 5) {
    issues.push({
      field: 'trade_4_name',
      scroll: 'trade_4',
      msg: 'Podés cargar hasta 5 oficios.',
    });
  }

  if (named.length > 0 && !named.some(({ t }) => t.isPrimary)) {
    const firstIdx = named[0].i;
    issues.push({
      field: 'primary',
      scroll: `trade_${firstIdx}`,
      msg: 'Marcá un oficio principal.',
    });
  }

  for (const { t, i } of named) {
    const y = t.yearsExperience == null ? null : Math.floor(Number(t.yearsExperience) || 0);
    if (y != null && (y < 1 || y > 50)) {
      issues.push({
        field: `trade_${i}_years`,
        scroll: `trade_${i}`,
        msg: 'Entre 1 y 50 años (o dejalo vacío).',
      });
    }
    const tradeText = t.description.trim();
    if (redactOffplatformContact(tradeText).changed) {
      issues.push({
        field: `trade_${i}_description`,
        scroll: `trade_${i}`,
        msg: OFFPLATFORM_PROFILE_NOTICE,
      });
    } else if (tradeText.length < 10) {
      issues.push({
        field: `trade_${i}_description`,
        scroll: `trade_${i}`,
        msg: 'Mínimo 10 caracteres.',
      });
    }
  }

  if (!profileBase) {
    issues.push({
      field: 'location',
      scroll: 'coverage',
      msg: 'Cargá tu domicilio en Perfil → Editar datos de registro.',
    });
  }

  const rawKm = Number(coverageKmStr);
  if (!coverageKmStr.trim() || !Number.isFinite(rawKm) || rawKm < 1 || rawKm > 300) {
    issues.push({
      field: 'coverageKm',
      scroll: 'coverage',
      msg: 'Ingresá un radio entre 1 y 300 km.',
    });
  }

  const profText = professionalDescription.trim();
  if (redactOffplatformContact(profText).changed) {
    issues.push({
      field: 'professionalDescription',
      scroll: 'professional',
      msg: OFFPLATFORM_PROFILE_NOTICE,
    });
  } else if (profText.length < 20) {
    issues.push({
      field: 'professionalDescription',
      scroll: 'professional',
      msg: 'Mínimo 20 caracteres.',
    });
  }

  const errors: Record<string, string> = {};
  for (const it of issues) {
    if (!errors[it.field]) errors[it.field] = it.msg;
  }
  return { errors, scrollToKey: issues[0]?.scroll ?? null };
}

function tradeCardHasError(
  idx: number,
  trades: WorkerTrade[],
  fieldErrors: Record<string, string>,
) {
  if (fieldErrors[`trade_${idx}_name`]) return true;
  if (fieldErrors[`trade_${idx}_years`]) return true;
  if (fieldErrors[`trade_${idx}_description`]) return true;
  const firstNamed = trades.findIndex((t) => t.name.trim().length > 0);
  if (fieldErrors.primary && idx === firstNamed && firstNamed >= 0) return true;
  return false;
}

export function WorkerABMScreen({ navigation }: Props) {
  const { workerProfile, saveWorkerProfile, deleteWorkerProfile } = useWorkerProfile();
  const { setWorkerTrade } = useUserMode();
  const { user, replaceOrMergeUser } = useAuth();
  const { refresh: refreshFeed } = useFeed();
  const { sessionRole, chooseSessionRole } = useCommerceShell();
  const toast = useAppToast();
  const userId = user?.id ?? null;
  const deactivated = isProfessionalDeactivated(user);
  const [restoring, setRestoring] = useState(false);

  const profileBase = useMemo(() => profileBaseFromUser(user), [user]);
  const savedMatriculaTrades = useMemo(
    () =>
      (user?.worker?.trades ?? []).map((trade) => ({
        name: trade.name,
        rubroSlug: trade.rubroSlug,
      })),
    [user?.worker?.trades],
  );

  const [coverageKm, setCoverageKm] = useState('10');
  const [professionalDescription, setProfessionalDescription] = useState(
    workerProfile?.professionalDescription ?? '',
  );
  const [trades, setTrades] = useState<WorkerTrade[]>(
    () => workerProfile?.trades?.length ? workerProfile.trades : [newTrade({ isPrimary: true })],
  );
  const matriculaMode = matriculaCardMode(savedMatriculaTrades, trades);
  const [saving, setSaving] = useState(false);
  const [atiendeUrgencias, setAtiendeUrgencias] = useState(false);
  const urgenciasTouched = useRef(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [deleteBanner, setDeleteBanner] = useState<string>('');

  const [tradeModal, setTradeModal] = useState<{ idx: number } | null>(null);

  const scrollRef = useRef<ScrollView>(null);
  const layoutYs = useRef<Record<string, number>>({});
  const tabBarHeight = useBottomTabBarHeight();
  const [scrollViewportHeight, setScrollViewportHeight] = useState(0);

  const scrollContentStyle = useMemo(
    () => [
      styles.scrollContent,
      scrollViewportHeight > 0 ? { minHeight: scrollViewportHeight } : null,
      {
        paddingBottom:
          tabBarHeight + spacing.lg + (Platform.OS === 'ios' ? spacing.md : 0),
      },
    ],
    [scrollViewportHeight, tabBarHeight],
  );

  // Reset fuerte al cambiar de usuario (evita heredar estado del formulario entre cuentas).
  useEffect(() => {
    setSaving(false);
    setFieldErrors({});
    setDeleteBanner('');
    setTradeModal(null);
    setProfessionalDescription('');
    setTrades([newTrade({ isPrimary: true })]);
    setCoverageKm('10');
    urgenciasTouched.current = false;
    setAtiendeUrgencias(false);
  }, [userId]);

  // Hidratar desde storage (perfil trabajador local) cuando esté disponible.
  useEffect(() => {
    if (!workerProfile) return;
    setCoverageKm(String(workerProfile.coverageKm));
    if (workerProfile.professionalDescription.trim()) {
      setProfessionalDescription(workerProfile.professionalDescription);
    }
    setTrades(
      workerProfile.trades.length > 0 ? workerProfile.trades : [newTrade({ isPrimary: true })],
    );
  }, [workerProfile]);

  // El alta guarda la descripción en el servidor, no en el almacenamiento local.
  // Si el borrador local está vacío, mostrar lo que quedó en la cuenta.
  useEffect(() => {
    if (workerProfile?.professionalDescription.trim()) return;
    const fromAccount = (user?.professionalDescription ?? '').trim();
    if (!fromAccount) return;
    setProfessionalDescription(fromAccount);
  }, [workerProfile?.professionalDescription, user?.professionalDescription]);

  // Si todavía no hay perfil trabajador local, usar oficios/radio del servidor.
  useEffect(() => {
    if (workerProfile) return;
    if (user?.baseLocation?.lat == null || user.baseLocation.lng == null) return;
    setCoverageKm(String(user.worker?.coverageKm ?? 10));
    if (user.worker?.trades?.length) {
      setTrades(
        user.worker.trades.map((t) => ({
          id: t.id,
          name: t.name,
          isPrimary: Boolean(t.isPrimary),
          yearsExperience: 1,
          description: t.details ?? '',
        })),
      );
    }
  }, [workerProfile, user?.baseLocation?.lat, user?.baseLocation?.lng, user?.worker?.coverageKm, user?.worker?.trades]);

  useEffect(() => {
    if (!userId || !isSupabaseConfigured()) return;
    let cancelled = false;
    void fetchMyAtiendeUrgencias().then((value) => {
      if (cancelled || urgenciasTouched.current) return;
      setAtiendeUrgencias(value);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  function setPrimary(idx: number) {
    setTrades((prev) => prev.map((t, i) => ({ ...t, isPrimary: i === idx })));
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next.primary;
      return next;
    });
  }

  function addTrade() {
    setTrades((prev) => {
      if (prev.length >= 5) return prev;
      return [...prev, newTrade()];
    });
  }

  function removeTrade(idx: number) {
    setTrades((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length === 0) return [newTrade({ isPrimary: true })];
      if (!next.some((t) => t.isPrimary)) {
        next[0] = { ...next[0], isPrimary: true };
      }
      return next;
    });
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next[`trade_${idx}_name`];
      delete next[`trade_${idx}_years`];
      delete next[`trade_${idx}_description`];
      return next;
    });
  }

  function updateTrade(idx: number, patch: Partial<WorkerTrade>) {
    setTrades((prev) => prev.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
    setFieldErrors((prev) => {
      const next = { ...prev };
      if (Object.prototype.hasOwnProperty.call(patch, 'name')) {
        delete next[`trade_${idx}_name`];
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'yearsExperience')) {
        delete next[`trade_${idx}_years`];
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'description')) {
        delete next[`trade_${idx}_description`];
      }
      return next;
    });
  }

  function scrollToKey(key: string | null) {
    if (!key) return;
    InteractionManager.runAfterInteractions(() => {
      setTimeout(() => {
        const y = layoutYs.current[key];
        if (y == null || !scrollRef.current) return;
        scrollRef.current.scrollTo({
          y: Math.max(0, y - 16),
          animated: true,
        });
      }, 80);
    });
  }

  async function onSave() {
    // Si quedó trabado en loading por algún motivo, no bloquear silenciosamente.
    if (saving) {
      toast.info('Todavía estamos guardando. Esperá un momento y probá de nuevo.', 'Guardado');
      return;
    }
    const { errors, scrollToKey: firstKey } = validateDetailed(
      trades,
      professionalDescription,
      profileBase,
      coverageKm,
    );
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setDeleteBanner('');
      const firstMsg = Object.values(errors)[0];
      const isContact = firstMsg === OFFPLATFORM_PROFILE_NOTICE;
      toast.warning(
        firstMsg
          ? isContact
            ? firstMsg
            : `Hay campos incompletos o inválidos.\n\n${firstMsg}`
          : 'Hay campos incompletos o inválidos. Revisá los marcados en rojo.',
        isContact ? 'El contacto va por la app' : 'Revisá tu perfil',
        { durationMs: 4200 },
      );
      scrollToKey(firstKey);
      return;
    }
    setFieldErrors({});
    setDeleteBanner('');
    setSaving(true);
    try {
      if (!user?.id) {
        toast.warning('Iniciá sesión para guardar tu perfil profesional.', 'Sesión');
        return;
      }
      const trimmedTrades = trades
        .map((t) => ({
          ...t,
          name: t.name.trim(),
          description: t.description.trim(),
          yearsExperience:
            t.yearsExperience == null || String(t.yearsExperience).trim() === ''
              ? null
              : Math.max(1, Math.min(50, Math.floor(Number(t.yearsExperience) || 0))),
        }))
        .filter((t) => t.name.length > 0)
        .slice(0, 5);

      const base = profileBaseFromUser(user);
      if (!base) {
        toast.warning(
          'Necesitamos tu domicilio guardado en el perfil. Andá a Perfil → Editar datos de registro y cargá la dirección.',
          'Ubicación',
          { durationMs: 4200 },
        );
        return;
      }

      const km = clampInt(Number(coverageKm) || 0, 1, 300);
      const profile: WorkerProfile = {
        professionalDescription: professionalDescription.trim(),
        baseLocation: {
          address: base.address.trim(),
          lat: base.lat,
          lng: base.lng,
        },
        coverageKm: km,
        trades: trimmedTrades,
        portfolioImageUrls: workerProfile?.portfolioImageUrls,
        coverageDetail: workerProfile?.coverageDetail,
        professionalLicense: workerProfile?.professionalLicense,
      };

      await saveWorkerProfile(profile);

      if (isSupabaseConfigured()) {
        // El valor que el profesional dejó en el switch al tocar Guardar.
        // No se lee después de los await: un efecto no puede pisarlo a mitad de camino.
        const atiendeUrgenciasAlGuardar = atiendeUrgencias;
        // Solo si tocó el switch. Si la lectura inicial falló (queda en false),
        // guardar el resto del perfil no le apaga «Atiendo urgencias».
        const guardarUrgencias = urgenciasTouched.current;
        let profileSyncFailed = false;

        try {
          await persistWorkerGeoToSupabase(profile.baseLocation, profile.coverageKm);
          await persistProfessionalDescriptionInSupabase(profile.professionalDescription);
          if (user?.id) {
            await persistWorkerJobsToSupabase({
              userId: user.id,
              trades: trimmedTrades.map((t) => ({
                id: t.id,
                name: t.name,
                description: t.description,
                yearsExperience: t.yearsExperience ?? null,
                proofImageUri: t.proofImageUri,
                proofImageUris: t.proofImageUris,
                isPrimary: t.isPrimary,
              })),
            });
            const primarySaved = trimmedTrades.find((t) => t.isPrimary) ?? trimmedTrades[0];
            replaceOrMergeUser({
              ...user,
              worker: {
                coverageKm: km,
                primaryTradeName: primarySaved?.name ?? '',
                trades: trimmedTrades.map((t) => ({
                  id: t.id,
                  name: t.name,
                  details: t.description,
                  isPrimary: t.isPrimary,
                  rubroSlug: t.rubroSlug,
                  proofImageUri: t.proofImageUri,
                  proofImageUris: t.proofImageUris,
                })),
              },
            });
          }

          // Verificación rápida: el RPC debería devolver al menos este usuario si quedó visible.
          const probe = await fetchSearchWorkerHitsFromSupabase({
            clientLat: profile.baseLocation.lat,
            clientLng: profile.baseLocation.lng,
            query: '',
            categoryNames: [],
          });
          const selfVisible = probe.some((h) => h.worker.id === user.id);
          if (!selfVisible) {
            toast.warning(
              'Tu perfil se guardó en el teléfono, pero todavía no aparece en la búsqueda del servidor. Revisá que Supabase tenga las migraciones `update_profile_geo_coverage` y `search_workers_for_client`, y que tu perfil tenga radio > 0 y al menos un oficio.',
              'Sincronización incompleta',
              { durationMs: 5200 },
            );
          }
        } catch (e) {
          profileSyncFailed = true;
          const mapped = mapContentModerationError(e);
          const isContact = mapped === OFFPLATFORM_PROFILE_NOTICE;
          toast.warning(
            isContact
              ? mapped
              : `Guardamos en el dispositivo, pero no se pudo sincronizar el perfil profesional en el servidor.\n\n${mapped}\n\nRevisá la conexión o ejecutá las migraciones SQL (ubicación/radio y jobs) en Supabase.`,
            isContact ? 'El contacto va por la app' : 'Sincronización',
            { durationMs: 5200 },
          );
        }

        // Propio try: el PATCH de la descripción responde 403 (authenticated no
        // tiene UPDATE sobre profiles, salvo expo_push_token). Si este RPC queda
        // en ese try, el 403 corta el guardado y el check no se persiste.
        if (guardarUrgencias) {
          try {
            await setMyAtiendeUrgencias(atiendeUrgenciasAlGuardar);
          } catch (e) {
            const msg = e instanceof Error ? e.message : '';
            if (atiendeUrgenciasAlGuardar || !isMissingUrgenciasSchema(msg)) {
              const detail = msg || 'Error desconocido.';
              toast.warning(
                profileSyncFailed
                  ? `No pudimos guardar «Atiendo urgencias».\n\n${detail}`
                  : `El resto del perfil se guardó, pero no pudimos guardar «Atiendo urgencias».\n\n${detail}`,
                'Urgencias',
                { durationMs: 4200 },
              );
            }
          }
        }
      }

      const primary = trimmedTrades.find((t) => t.isPrimary) ?? trimmedTrades[0];
      if (primary?.name) setWorkerTrade(primary.name);

      // Reactividad: si reactivó el perfil, los posts pueden volver a verse por regla de "perfil activo".
      // Re-consultamos el feed para reflejarlo instantáneamente.
      try {
        await refreshFeed();
      } catch {
        /* ignore */
      }

      toast.success('Perfil profesional guardado.', 'YaChanga');
      if (navigation.canGoBack()) navigation.goBack();
      else navigation.navigate('MyAccount');
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : 'Ocurrió un error inesperado al guardar.',
        'No se pudo guardar',
        { durationMs: 4200 },
      );
    } finally {
      setSaving(false);
    }
  }

  async function onDelete() {
    Alert.alert(
      'Dar de baja perfil profesional',
      '¿Seguro que querés dar de baja tu perfil profesional?\n\nVas a conservar tu cuenta y vas a poder seguir usando la app como cliente, pero dejarás de aparecer en búsquedas como trabajador.\n\nAdemás, tus publicaciones dejarán de verse en el inicio y desaparecen Publicar y Agenda. Más adelante podés restaurar tu perfil profesional: se vuelve a acreditar desde cero.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Dar de baja',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                if (isSupabaseConfigured()) {
                  await deactivateProfessionalProfileInSupabase();
                }
              } catch (e) {
                toast.warning(
                  e instanceof Error ? e.message : 'No se pudo dar de baja en el servidor.',
                  'Servidor',
                  { durationMs: 5200 },
                );
                return;
              }

              try {
                await deleteWorkerProfile();
                setWorkerTrade('Profesional');
                // Apagar modo worker local (la fuente de verdad se refresca al volver a cargar perfil desde Supabase).
                // Con backend, la cuenta pasa a vista de cliente: sin Mis publis, Mis trabajos, Publicar ni Agenda.
                if (user) {
                  replaceOrMergeUser({
                    ...(user as any),
                    worker: undefined,
                    ...(isSupabaseConfigured()
                      ? { professionalStatus: 'deactivated', professionalRestoreAllowed: true }
                      : {}),
                  });
                }
                // Si la sesión quedó en vista profesional, pasa a cliente (comercio no se toca).
                if (sessionRole === 'professional') {
                  void chooseSessionRole('client');
                }
                void refreshFeed().catch(() => undefined);
                if (navigation.canGoBack()) navigation.goBack();
                else navigation.navigate('MyAccount');
              } finally {
                // no-op
              }
            })();
          },
        },
      ],
    );
  }

  async function onRestore() {
    if (restoring) return;
    setRestoring(true);
    try {
      await restoreProfessionalProfileInSupabase();
      // Desde cero: se borra el borrador local y el formulario arranca vacío.
      await deleteWorkerProfile();
      setProfessionalDescription('');
      setTrades([newTrade({ isPrimary: true })]);
      setCoverageKm('10');
      const fresh = await fetchCurrentUserProfileFromSupabase();
      if (fresh) {
        replaceOrMergeUser(fresh);
      } else if (user) {
        replaceOrMergeUser({
          ...user,
          worker: undefined,
          professionalStatus: 'none',
          professionalRestoreAllowed: false,
        });
      }
      toast.success(
        'Cargá tus oficios y tu zona: un administrador lo acredita de nuevo.',
        'Perfil restaurado',
        { durationMs: 4200 },
      );
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : 'No se pudo restaurar el perfil profesional.',
        'No se pudo restaurar',
        { durationMs: 4200 },
      );
    } finally {
      setRestoring(false);
    }
  }

  if (deactivated) {
    return (
      <AppScreen style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
        <View style={styles.screenBody}>
          <View style={styles.topBar}>
            <Pressable
              onPress={() => {
                if (navigation.canGoBack()) navigation.goBack();
                else navigation.navigate('MyAccount');
              }}
              hitSlop={12}
              style={styles.backBtn}
              accessibilityRole="button"
              accessibilityLabel="Volver"
            >
              <Ionicons name="chevron-back" size={24} color={colors.text} />
            </Pressable>
            <Text style={styles.topBarTitle} numberOfLines={1}>
              Perfil profesional
            </Text>
            <View style={{ width: 44 }} />
          </View>
          <ProfessionalRestorePanel
            blockedByAdmin={!canRestoreProfessionalProfile(user)}
            restoring={restoring}
            onRestore={() => {
              void onRestore();
            }}
          />
        </View>
      </AppScreen>
    );
  }

  return (
    <AppScreen style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.screenBody}>
        <View style={styles.topBar}>
          <Pressable
            onPress={() => {
              if (navigation.canGoBack()) navigation.goBack();
              else navigation.navigate('MyAccount');
            }}
            hitSlop={12}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Volver"
          >
            <Ionicons name="chevron-back" size={24} color={colors.text} />
          </Pressable>
          <Text style={styles.topBarTitle} numberOfLines={1}>
            {workerProfile ? 'Perfil profesional' : 'Ofrecer mis servicios'}
          </Text>
          <View style={{ width: 44 }} />
        </View>

        <View
          style={styles.scrollWrap}
          onLayout={(e) => {
            setScrollViewportHeight(e.nativeEvent.layout.height);
          }}
        >
          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            contentContainerStyle={scrollContentStyle}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
            contentInsetAdjustmentBehavior="automatic"
          >
            <View style={styles.scrollHeader}>
              <Text style={styles.subtitle}>
                El domicilio para el mapa y la búsqueda lo editás en Perfil → Modificar datos. Acá
                ajustás radio, oficios y descripción.
              </Text>
            </View>

            {deleteBanner ? (
              <View style={styles.infoBox}>
                <Ionicons name="information-circle-outline" size={18} color="#1D4ED8" />
                <Text style={styles.infoText}>{deleteBanner}</Text>
              </View>
            ) : null}

            {Object.keys(fieldErrors).length > 0 ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={18} color="#991B1B" />
                <Text style={styles.errorText}>Revisá los campos marcados en rojo.</Text>
              </View>
            ) : null}

            <Text style={styles.sectionTitle}>Oficios (hasta 5)</Text>
            {trades.map((t, idx) => (
          <View
            key={t.id}
            collapsable={false}
            onLayout={(e) => {
              layoutYs.current[`trade_${idx}`] = e.nativeEvent.layout.y;
            }}
            style={[
              styles.tradeCard,
              tradeCardHasError(idx, trades, fieldErrors) && styles.fieldGroupError,
            ]}
          >
            <View style={styles.tradeTopRow}>
              <Pressable
                style={[
                  styles.tradePicker,
                  fieldErrors[`trade_${idx}_name`] ? styles.inputError : null,
                ]}
                onPress={() => setTradeModal({ idx })}
                accessibilityRole="button"
                accessibilityLabel={`Elegir oficio ${idx + 1}`}
              >
                <Text style={styles.tradePickerText} numberOfLines={1}>
                  {t.name.trim() ? t.name : 'Elegir oficio'}
                </Text>
                <Ionicons name="chevron-down" size={20} color={colors.textSecondary} />
              </Pressable>

              <Pressable
                onPress={() => setPrimary(idx)}
                style={[styles.primaryBtn, fieldErrors.primary ? styles.inputError : null]}
                accessibilityRole="button"
                accessibilityLabel="Marcar como principal"
              >
                <Ionicons
                  name={t.isPrimary ? 'star' : 'star-outline'}
                  size={20}
                  color={t.isPrimary ? colors.primary : colors.textSecondary}
                />
                <Text style={styles.primaryText}>Principal</Text>
              </Pressable>
            </View>
            {fieldErrors[`trade_${idx}_name`] ? (
              <Text style={styles.inlineError}>{fieldErrors[`trade_${idx}_name`]}</Text>
            ) : null}
            {fieldErrors.primary &&
            idx === trades.findIndex((x) => x.name.trim().length > 0) ? (
              <Text style={styles.inlineError}>{fieldErrors.primary}</Text>
            ) : null}

            <View style={styles.tradeMidRow}>
              <Text style={styles.fieldLabel}>Años de experiencia</Text>
              <TextInput
                value={t.yearsExperience == null ? '' : String(t.yearsExperience)}
                onChangeText={(raw) => {
                  const digits = normalizeDigitsOnly(raw).slice(0, 2);
                  if (!digits) {
                    updateTrade(idx, { yearsExperience: null });
                    return;
                  }
                  const n = Math.floor(Number(digits) || 0);
                  updateTrade(idx, { yearsExperience: n });
                }}
                keyboardType="number-pad"
                style={[
                  styles.yearsInput,
                  fieldErrors[`trade_${idx}_years`] ? styles.inputError : null,
                ]}
                placeholder="(vacío)"
                placeholderTextColor={colors.textSecondary}
              />
            </View>
            {fieldErrors[`trade_${idx}_years`] ? (
              <Text style={styles.inlineError}>{fieldErrors[`trade_${idx}_years`]}</Text>
            ) : null}

            <Text style={styles.fieldLabel}>Descripción del oficio</Text>
            <ModeratedTextField
              variant="plain"
              value={t.description}
              onChangeText={(v) => updateTrade(idx, { description: v })}
              style={[
                styles.textArea,
                fieldErrors[`trade_${idx}_description`] ? styles.inputError : null,
              ]}
              placeholder="Qué hacés, qué te diferencia, herramientas, etc."
              placeholderTextColor={colors.textSecondary}
              multiline
              textAlignVertical="top"
            />
            {fieldErrors[`trade_${idx}_description`] ? (
              <Text style={styles.inlineError}>{fieldErrors[`trade_${idx}_description`]}</Text>
            ) : null}

            <ImagePickerComponent
              mode="multi"
              label="Fotos del oficio (hasta 5)"
              hint="Usá cámara o galería. Recorte 1:1 automático antes de subir."
              value={
                t.proofImageUris?.length
                  ? t.proofImageUris
                  : t.proofImageUri
                    ? [t.proofImageUri]
                    : []
              }
              onChange={(next) => {
                const arr = Array.isArray(next) ? next : [String(next ?? '')];
                const cleaned = arr.map((u) => String(u ?? '').trim()).filter(Boolean).slice(0, 5);
                updateTrade(idx, {
                  proofImageUri: cleaned[0] ?? undefined,
                  proofImageUris: cleaned.length ? cleaned : undefined,
                });
              }}
              maxCount={5}
              squareCrop
              jpegQuality={0.9}
            />

            {trades.length > 1 ? (
              <Pressable
                onPress={() => removeTrade(idx)}
                style={({ pressed }) => [styles.removeTrade, pressed && styles.pressed]}
              >
                <Ionicons name="trash-outline" size={18} color={colors.textSecondary} />
                <Text style={styles.removeTradeText}>Eliminar oficio</Text>
              </Pressable>
            ) : null}
          </View>
        ))}

        <Pressable
          onPress={addTrade}
          disabled={trades.length >= 5}
          style={({ pressed }) => [
            styles.addTrade,
            pressed && styles.pressed,
            trades.length >= 5 && styles.addTradeDisabled,
          ]}
        >
          <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
          <Text style={styles.addTradeText}>Agregar oficio</Text>
        </Pressable>

        <View
          collapsable={false}
          onLayout={(e) => {
            layoutYs.current.coverage = e.nativeEvent.layout.y;
          }}
        >
          <Text style={[styles.sectionTitle, { marginTop: spacing.lg }]}>Radio de cobertura</Text>
          <Text style={styles.fieldHint}>
            Alcance en km desde el domicilio de tu perfil (1–300). El domicilio lo cambiás en Modificar
            datos.
          </Text>
          {fieldErrors.location ? (
            <Text style={styles.inlineError}>{fieldErrors.location}</Text>
          ) : null}
          <View style={styles.coverRow}>
            <TextInput
              style={[styles.coverInput, fieldErrors.coverageKm ? styles.inputError : null]}
              value={coverageKm}
              onChangeText={(t) => {
                setCoverageKm(normalizeDigitsOnly(t).slice(0, 3));
                setFieldErrors((prev) => {
                  const next = { ...prev };
                  delete next.coverageKm;
                  return next;
                });
              }}
              keyboardType="number-pad"
              placeholder="10"
              placeholderTextColor={colors.textSecondary}
            />
            <Text style={styles.coverUnit}>km</Text>
          </View>
          {fieldErrors.coverageKm ? (
            <Text style={styles.inlineError}>{fieldErrors.coverageKm}</Text>
          ) : null}
        </View>

        <View
          collapsable={false}
          onLayout={(e) => {
            layoutYs.current.professional = e.nativeEvent.layout.y;
          }}
        >
          <Text style={[styles.sectionTitle, { marginTop: spacing.lg }]}>
            Descripción profesional
          </Text>
          <ModeratedTextField
            variant="plain"
            value={professionalDescription}
            onChangeText={(v) => {
              setProfessionalDescription(v);
              setFieldErrors((prev) => {
                const next = { ...prev };
                delete next.professionalDescription;
                return next;
              });
            }}
            style={[
              styles.textArea,
              { minHeight: 120 },
              fieldErrors.professionalDescription ? styles.inputError : null,
            ]}
            placeholder="Contá tu experiencia general, disponibilidad, garantías, etc."
            placeholderTextColor={colors.textSecondary}
            multiline
            textAlignVertical="top"
          />
            {fieldErrors.professionalDescription ? (
              <Text style={styles.inlineError}>{fieldErrors.professionalDescription}</Text>
            ) : null}
            </View>

            <View style={styles.urgenciasCard}>
              <View style={styles.urgenciasText}>
                <Text style={styles.urgenciasTitle}>{ATIENDE_URGENCIAS_TITLE}</Text>
                <Text style={styles.fieldHint}>{ATIENDE_URGENCIAS_HINT}</Text>
              </View>
              <Switch
                value={atiendeUrgencias}
                onValueChange={() => {
                  urgenciasTouched.current = true;
                  setAtiendeUrgencias((current) => toggleAtiendeUrgencias(current));
                }}
                accessibilityLabel={ATIENDE_URGENCIAS_TITLE}
                trackColor={{ false: '#D1D5DB', true: '#FDBA74' }}
                thumbColor={atiendeUrgencias ? '#E65100' : '#F3F4F6'}
              />
            </View>

            {isSupabaseConfigured() && userId ? (
              <MatriculasPorOficio savedTrades={savedMatriculaTrades} mode={matriculaMode} />
            ) : null}

            {isSupabaseConfigured() && userId ? <AntecedentesPenalesCard /> : null}

            {isSupabaseConfigured() && userId ? <IntroVideoEditor userId={userId} /> : null}

            <View style={styles.actionsSpacer} />

            <View style={styles.formActions}>
              <AppButton
                title="Guardar"
                onPress={() => void onSave()}
                loading={saving}
              />
              {workerProfile ? (
                <Pressable
                  onPress={() => {
                    void onDelete();
                  }}
                  style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.deleteText}>Dar de baja (eliminar)</Text>
                </Pressable>
              ) : null}
            </View>
          </ScrollView>
        </View>
      </View>

      <TradeSearchModal
        visible={tradeModal != null}
        title="Elegir rubro"
        initialNombre={tradeModal ? trades[tradeModal.idx]?.name ?? null : null}
        onClose={() => setTradeModal(null)}
        onApply={(picked) => {
          if (!tradeModal) return;
          if (!picked) {
            updateTrade(tradeModal.idx, { name: '', rubroSlug: undefined });
            return;
          }
          updateTrade(tradeModal.idx, {
            name: picked.nombre,
            rubroSlug: picked.slug,
          });
        }}
      />
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  screenBody: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    backgroundColor: colors.background,
    zIndex: 2,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '800', color: colors.text },
  scrollHeader: { paddingBottom: spacing.md },
  subtitle: { fontSize: 14, color: colors.textSecondary, lineHeight: 20 },
  scrollWrap: { flex: 1 },
  scroll: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
  },
  actionsSpacer: { flexGrow: 1, minHeight: spacing.xl * 2 },
  formActions: {
    paddingTop: spacing.xl,
    gap: spacing.sm,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 14,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  errorText: { marginLeft: spacing.sm, color: '#991B1B', fontWeight: '700', flex: 1, lineHeight: 20 },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
    borderWidth: 1,
    borderRadius: 14,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  infoText: { marginLeft: spacing.sm, color: '#1E40AF', fontWeight: '700', flex: 1, lineHeight: 20 },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
    marginBottom: spacing.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  tradeCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  fieldGroupError: {
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
  },
  tradeTopRow: { flexDirection: 'row', alignItems: 'center' },
  tradePicker: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.input,
    backgroundColor: colors.surface,
  },
  tradePickerText: { fontSize: 15, fontWeight: '700', color: colors.text, marginRight: spacing.sm, flex: 1 },
  primaryBtn: {
    marginLeft: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  primaryText: { marginLeft: 6, fontSize: 12, color: colors.textSecondary, fontWeight: '700' },
  tradeMidRow: { marginTop: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fieldLabel: { fontSize: 13, fontWeight: '700', color: colors.textSecondary, marginBottom: 6 },
  fieldHint: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
    lineHeight: 18,
  },
  urgenciasCard: {
    marginTop: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  urgenciasText: { flex: 1, minWidth: 0 },
  urgenciasTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 4,
  },
  yearsInput: {
    width: 80,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.input,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: colors.surface,
    color: colors.text,
    fontWeight: '800',
    textAlign: 'center',
  },
  textArea: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.input,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    backgroundColor: colors.surface,
    color: colors.text,
    minHeight: 90,
    textAlignVertical: 'top',
  },
  photoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginTop: spacing.sm,
  },
  photoThumb: {
    width: 52,
    height: 52,
    borderRadius: 12,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photoThumbImg: { width: '100%', height: '100%' },
  photoTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  photoHint: { marginTop: 2, fontSize: 13, color: colors.textSecondary, lineHeight: 18 },
  photoStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  photoMiniWrap: { width: 68, height: 68 },
  photoMini: {
    width: 68,
    height: 68,
    borderRadius: 12,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  photoMiniRemove: { position: 'absolute', top: -6, right: -6 },
  inputError: {
    borderColor: '#DC2626',
    borderWidth: 2,
  },
  inlineError: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: '700',
    color: '#B91C1C',
  },
  removeTrade: { marginTop: spacing.sm, flexDirection: 'row', alignItems: 'center' },
  removeTradeText: { marginLeft: 8, color: colors.textSecondary, fontWeight: '700' },
  addTrade: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  addTradeDisabled: { opacity: 0.55 },
  addTradeText: { marginLeft: 8, fontSize: 15, fontWeight: '800', color: colors.primary },
  coverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: 4,
  },
  coverInput: {
    width: 88,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.input,
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
  },
  coverUnit: { fontSize: 16, fontWeight: '800', color: colors.textSecondary },
  deleteBtn: {
    alignItems: 'center',
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
  },
  deleteText: { color: '#B91C1C', fontWeight: '800' },
  pressed: { opacity: 0.92 },
});
