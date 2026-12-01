-- #218 (2026-12-01): campanita de solo lectura con avisos originados por el admin
-- y los avisos de prueba de 20 y 10 días (corrección: también entran).
-- Reconstruido desde pg_get_functiondef en vivo. No se recrean las funciones
-- de push de matrícula o antecedentes: solo se suman triggers que llaman a
-- emit_app_notification. Chat, cotizaciones y tablero de pedidos no entran.
--
-- Tipos en campanita:
--   store_approved, store_rejected, store_trial_notice_10, store_trial_notice_20,
--   professional_aprobado, professional_rechazado, professional_desactivado,
--   matricula_aprobada, matricula_rechazada, matricula_fotos_rechazadas,
--   antecedentes_aprobados, antecedentes_rechazados.

-- Textos de rechazo de matrícula (#77 r5), para el inbox. Sin EXECUTE para
-- roles de la API: solo lo usan los triggers (SECURITY DEFINER).
CREATE OR REPLACE FUNCTION public.matricula_rechazo_inbox_body(p_kind text, p_motivo text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_motivo text := btrim(regexp_replace(coalesce(p_motivo, ''), '\s+', ' ', 'g'));
BEGIN
  IF v_motivo = '' THEN
    RETURN NULL;
  END IF;
  IF v_kind = 'foto' THEN
    RETURN 'Algunas fotos de la verificación de la matrícula fueron rechazadas por el siguiente motivo: ' || v_motivo;
  END IF;
  RETURN 'Tu matricula fue rechazada por el siguiente motivo: ' || v_motivo;
END;
$function$;

REVOKE ALL ON FUNCTION public.matricula_rechazo_inbox_body(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.matricula_rechazo_inbox_body(text, text) FROM anon;
REVOKE ALL ON FUNCTION public.matricula_rechazo_inbox_body(text, text) FROM authenticated;
REVOKE ALL ON FUNCTION public.matricula_rechazo_inbox_body(text, text) FROM service_role;

CREATE OR REPLACE FUNCTION public.emit_app_notification(
  p_user_id uuid,
  p_audience text,
  p_type text,
  p_title text,
  p_body text,
  p_data jsonb DEFAULT '{}'::jsonb,
  p_store_id uuid DEFAULT NULL::uuid,
  p_dedupe_key text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid;
  v_audience text := lower(btrim(coalesce(p_audience, '')));
  v_type text := left(btrim(coalesce(p_type, '')), 64);
  v_title text := left(btrim(coalesce(p_title, '')), 120);
  v_body text := left(btrim(coalesce(p_body, '')), 500);
  v_key text := left(btrim(coalesce(p_dedupe_key, '')), 240);
BEGIN
  IF p_user_id IS NULL OR v_type = '' OR v_title = '' OR v_body = '' THEN
    RETURN NULL;
  END IF;
  IF v_audience NOT IN ('cliente', 'profesional', 'comercio') THEN
    RETURN NULL;
  END IF;
  -- Acciones del admin + prueba 20/10 días. Chat, cotizaciones y tablero no entran.
  IF v_type NOT IN (
    'store_approved',
    'store_rejected',
    'store_trial_notice_10',
    'store_trial_notice_20',
    'professional_aprobado',
    'professional_rechazado',
    'professional_desactivado',
    'matricula_aprobada',
    'matricula_rechazada',
    'matricula_fotos_rechazadas',
    'antecedentes_aprobados',
    'antecedentes_rechazados'
  ) THEN
    RETURN NULL;
  END IF;
  IF v_key = '' THEN
    v_key := gen_random_uuid()::text;
  END IF;

  INSERT INTO public.app_notifications (
    user_id, audience, type, title, body, data, store_id, dedupe_key
  )
  VALUES (
    p_user_id,
    v_audience,
    v_type,
    v_title,
    v_body,
    coalesce(p_data, '{}'::jsonb),
    p_store_id,
    v_key
  )
  ON CONFLICT (user_id, type, dedupe_key) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT n.id INTO v_id
    FROM public.app_notifications n
    WHERE n.user_id = p_user_id
      AND n.type = v_type
      AND n.dedupe_key = v_key;
  END IF;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_my_app_notifications(
  p_audiences text[],
  p_limit integer DEFAULT 50
)
RETURNS TABLE(
  id uuid,
  audience text,
  type text,
  title text,
  body text,
  data jsonb,
  store_id uuid,
  read_at timestamp with time zone,
  created_at timestamp with time zone
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_audiences text[];
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 100));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Tenés que iniciar sesión.';
  END IF;
  v_audiences := public._app_notification_audiences_ok(p_audiences);

  RETURN QUERY
  SELECT
    n.id,
    n.audience,
    n.type,
    n.title,
    n.body,
    n.data,
    n.store_id,
    n.read_at,
    n.created_at
  FROM public.app_notifications n
  WHERE n.user_id = v_uid
    AND n.audience = ANY (v_audiences)
    AND n.type IN (
      'store_approved',
      'store_rejected',
      'store_trial_notice_10',
      'store_trial_notice_20',
      'professional_aprobado',
      'professional_rechazado',
      'professional_desactivado',
      'matricula_aprobada',
      'matricula_rechazada',
      'matricula_fotos_rechazadas',
      'antecedentes_aprobados',
      'antecedentes_rechazados'
    )
  ORDER BY n.created_at DESC, n.id DESC
  LIMIT v_limit;
END;
$function$;

CREATE OR REPLACE FUNCTION public.count_unread_app_notifications(p_audiences text[])
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_audiences text[];
  v_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Tenés que iniciar sesión.';
  END IF;
  v_audiences := public._app_notification_audiences_ok(p_audiences);

  SELECT count(*)::integer INTO v_count
  FROM public.app_notifications n
  WHERE n.user_id = v_uid
    AND n.audience = ANY (v_audiences)
    AND n.read_at IS NULL
    AND n.type IN (
      'store_approved',
      'store_rejected',
      'store_trial_notice_10',
      'store_trial_notice_20',
      'professional_aprobado',
      'professional_rechazado',
      'professional_desactivado',
      'matricula_aprobada',
      'matricula_rechazada',
      'matricula_fotos_rechazadas',
      'antecedentes_aprobados',
      'antecedentes_rechazados'
    );

  RETURN coalesce(v_count, 0);
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_all_app_notifications_read(p_audiences text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_audiences text[];
  v_updated integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Tenés que iniciar sesión.';
  END IF;
  v_audiences := public._app_notification_audiences_ok(p_audiences);

  UPDATE public.app_notifications n
  SET read_at = now()
  WHERE n.user_id = v_uid
    AND n.audience = ANY (v_audiences)
    AND n.read_at IS NULL
    AND n.type IN (
      'store_approved',
      'store_rejected',
      'store_trial_notice_10',
      'store_trial_notice_20',
      'professional_aprobado',
      'professional_rechazado',
      'professional_desactivado',
      'matricula_aprobada',
      'matricula_rechazada',
      'matricula_fotos_rechazadas',
      'antecedentes_aprobados',
      'antecedentes_rechazados'
    );
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN coalesce(v_updated, 0);
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_app_notifications_from_store_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid;
BEGIN
  IF NEW.event_type NOT IN (
    'store_approved',
    'store_rejected',
    'store_trial_notice_10',
    'store_trial_notice_20'
  ) THEN
    RETURN NEW;
  END IF;

  SELECT s.user_id INTO v_user
  FROM public.stores s
  WHERE s.id = NEW.store_id;

  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM public.emit_app_notification(
    v_user,
    'comercio',
    NEW.event_type,
    NEW.title,
    NEW.body,
    coalesce(NEW.data, '{}'::jsonb),
    NEW.store_id,
    NEW.id::text
  );

  RETURN NEW;
END;
$function$;

-- Perfil profesional: aprobación, rechazo o baja hecha por el admin.
-- La baja que hace el propio usuario no entra a la campanita.
CREATE OR REPLACE FUNCTION public.trg_app_notifications_professional_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_key text;
  v_body text;
  v_reason text;
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RETURN NEW;
  END IF;
  IF NEW.professional_status IS NOT DISTINCT FROM OLD.professional_status THEN
    RETURN NEW;
  END IF;

  IF NEW.professional_status = 'accepted' THEN
    v_key := 'accepted:' || coalesce(NEW.professional_reviewed_at, now())::text;
    PERFORM public.emit_app_notification(
      NEW.id,
      'profesional',
      'professional_aprobado',
      'Perfil profesional aprobado',
      'Tu perfil profesional ya está visible en YaChanga. Ya podés recibir consultas.',
      jsonb_build_object('kind', 'professional_aprobado'),
      NULL,
      v_key
    );
    RETURN NEW;
  END IF;

  IF NEW.professional_status = 'rejected' THEN
    v_reason := btrim(coalesce(NEW.professional_rejection_reason, ''));
    v_body := 'Tu perfil profesional no pudo ser aprobado.';
    IF v_reason <> '' THEN
      v_body := v_body || ' Motivo: ' || v_reason;
      IF right(v_body, 1) NOT IN ('.', '!', '?') THEN
        v_body := v_body || '.';
      END IF;
    END IF;
    v_key := 'rejected:' || coalesce(NEW.professional_reviewed_at, now())::text;
    PERFORM public.emit_app_notification(
      NEW.id,
      'profesional',
      'professional_rechazado',
      'Perfil profesional no aprobado',
      v_body,
      jsonb_build_object('kind', 'professional_rechazado'),
      NULL,
      v_key
    );
    RETURN NEW;
  END IF;

  IF NEW.professional_status = 'deactivated'
     AND (
       NEW.professional_deactivated_by = 'admin'
       OR NEW.deactivation_origin = 'admin'
     ) THEN
    v_reason := btrim(coalesce(NEW.deactivation_reason, ''));
    v_body := 'El equipo de YaChanga dio de baja tu perfil profesional.';
    IF v_reason <> '' THEN
      v_body := v_body || ' Motivo: ' || v_reason;
      IF right(v_body, 1) NOT IN ('.', '!', '?') THEN
        v_body := v_body || '.';
      END IF;
    END IF;
    v_key := 'deactivated:' || coalesce(NEW.professional_deactivated_at, now())::text;
    PERFORM public.emit_app_notification(
      NEW.id,
      'profesional',
      'professional_desactivado',
      'Perfil profesional dado de baja',
      v_body,
      jsonb_build_object('kind', 'professional_desactivado'),
      NULL,
      v_key
    );
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_app_notifications_matricula()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_body text;
  v_key text;
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RETURN NEW;
  END IF;
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'aprobada' THEN
    v_key := 'aprobada:' || NEW.user_id::text || ':' || coalesce(NEW.oficio_codigo, '') || ':' || coalesce(NEW.reviewed_at, now())::text;
    PERFORM public.emit_app_notification(
      NEW.user_id,
      'profesional',
      'matricula_aprobada',
      'Matrícula verificada',
      'Tu matrícula fue verificada por el equipo de YaChanga.',
      jsonb_build_object('kind', 'matricula_aprobada', 'oficio_codigo', NEW.oficio_codigo),
      NULL,
      v_key
    );
    RETURN NEW;
  END IF;

  IF NEW.status = 'rechazada' THEN
    v_body := public.matricula_rechazo_inbox_body('matricula', NEW.rejection_reason);
    IF v_body IS NULL THEN
      RETURN NEW;
    END IF;
    v_key := 'rechazada:' || NEW.user_id::text || ':' || coalesce(NEW.oficio_codigo, '') || ':' || coalesce(NEW.reviewed_at, now())::text;
    PERFORM public.emit_app_notification(
      NEW.user_id,
      'profesional',
      'matricula_rechazada',
      'Matrícula rechazada',
      v_body,
      jsonb_build_object('kind', 'matricula_rechazada', 'oficio_codigo', NEW.oficio_codigo),
      NULL,
      v_key
    );
  END IF;

  RETURN NEW;
END;
$function$;

-- Rechazo de fotos sueltas. Si el admin rechazó toda la matrícula en el mismo
-- momento, ese aviso ya cubre el caso y no se duplica acá.
CREATE OR REPLACE FUNCTION public.trg_app_notifications_matricula_foto()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_body text;
  v_key text;
  v_lic text;
  v_rev timestamptz;
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RETURN NEW;
  END IF;
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF NEW.status IS DISTINCT FROM 'rechazada' THEN
    RETURN NEW;
  END IF;

  SELECT m.status, m.reviewed_at
    INTO v_lic, v_rev
  FROM public.matriculas m
  WHERE m.user_id = NEW.user_id
    AND m.oficio_codigo IS NOT DISTINCT FROM NEW.oficio_codigo;

  IF v_lic = 'rechazada' AND v_rev IS NOT DISTINCT FROM NEW.reviewed_at THEN
    RETURN NEW;
  END IF;

  v_body := public.matricula_rechazo_inbox_body('foto', NEW.rejection_reason);
  IF v_body IS NULL THEN
    RETURN NEW;
  END IF;

  v_key := 'foto:' || NEW.id::text || ':' || coalesce(NEW.reviewed_at, now())::text;
  PERFORM public.emit_app_notification(
    NEW.user_id,
    'profesional',
    'matricula_fotos_rechazadas',
    'Fotos de la matrícula rechazadas',
    v_body,
    jsonb_build_object('kind', 'matricula_fotos_rechazadas'),
    NULL,
    v_key
  );

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_app_notifications_antecedentes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_body text;
  v_key text;
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RETURN NEW;
  END IF;
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'aprobado' THEN
    v_key := 'aprobado:' || NEW.user_id::text || ':' || coalesce(NEW.reviewed_at, now())::text;
    PERFORM public.emit_app_notification(
      NEW.user_id,
      'profesional',
      'antecedentes_aprobados',
      'Antecedentes verificados',
      'La verificación de antecedentes penales fue aprobada por el equipo de YaChanga.',
      jsonb_build_object('kind', 'antecedentes_aprobados'),
      NULL,
      v_key
    );
    RETURN NEW;
  END IF;

  IF NEW.status = 'rechazado' THEN
    v_body := public.antecedentes_rechazo_push_body(NEW.rejection_reason);
    IF v_body IS NULL THEN
      RETURN NEW;
    END IF;
    v_key := 'rechazado:' || NEW.user_id::text || ':' || coalesce(NEW.reviewed_at, now())::text;
    PERFORM public.emit_app_notification(
      NEW.user_id,
      'profesional',
      'antecedentes_rechazados',
      'Antecedentes rechazados',
      v_body,
      jsonb_build_object('kind', 'antecedentes_rechazados'),
      NULL,
      v_key
    );
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_app_notifications_from_store_push ON public.store_push_events;
CREATE TRIGGER trg_app_notifications_from_store_push
  AFTER INSERT ON public.store_push_events
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_app_notifications_from_store_push();

DROP TRIGGER IF EXISTS trg_app_notifications_professional_status ON public.profiles;
CREATE TRIGGER trg_app_notifications_professional_status
  AFTER UPDATE OF professional_status ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_app_notifications_professional_status();

DROP TRIGGER IF EXISTS trg_app_notifications_matricula ON public.matriculas;
CREATE TRIGGER trg_app_notifications_matricula
  AFTER UPDATE OF status ON public.matriculas
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_app_notifications_matricula();

DROP TRIGGER IF EXISTS trg_app_notifications_matricula_foto ON public.matricula_fotos;
CREATE TRIGGER trg_app_notifications_matricula_foto
  AFTER UPDATE OF status ON public.matricula_fotos
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_app_notifications_matricula_foto();

DROP TRIGGER IF EXISTS trg_app_notifications_antecedentes ON public.antecedentes_penales;
CREATE TRIGGER trg_app_notifications_antecedentes
  AFTER UPDATE OF status ON public.antecedentes_penales
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_app_notifications_antecedentes();

REVOKE ALL ON FUNCTION public.emit_app_notification(uuid, text, text, text, text, jsonb, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.emit_app_notification(uuid, text, text, text, text, jsonb, uuid, text) FROM anon;
REVOKE ALL ON FUNCTION public.emit_app_notification(uuid, text, text, text, text, jsonb, uuid, text) FROM authenticated;
REVOKE ALL ON FUNCTION public.emit_app_notification(uuid, text, text, text, text, jsonb, uuid, text) FROM service_role;

REVOKE ALL ON FUNCTION public.list_my_app_notifications(text[], integer) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.count_unread_app_notifications(text[]) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.mark_all_app_notifications_read(text[]) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.list_my_app_notifications(text[], integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.count_unread_app_notifications(text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_all_app_notifications_read(text[]) TO authenticated;

REVOKE ALL ON FUNCTION public.trg_app_notifications_from_store_push() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.trg_app_notifications_professional_status() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.trg_app_notifications_matricula() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.trg_app_notifications_matricula_foto() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.trg_app_notifications_antecedentes() FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
  v_anon integer;
BEGIN
  SELECT count(*)::integer INTO v_anon
  FROM information_schema.role_routine_grants
  WHERE routine_schema = 'public'
    AND privilege_type = 'EXECUTE'
    AND grantee IN ('anon', 'PUBLIC')
    AND routine_name IN (
      'emit_app_notification',
      'matricula_rechazo_inbox_body',
      'list_my_app_notifications',
      'count_unread_app_notifications',
      'mark_all_app_notifications_read',
      'trg_app_notifications_from_store_push',
      'trg_app_notifications_professional_status',
      'trg_app_notifications_matricula',
      'trg_app_notifications_matricula_foto',
      'trg_app_notifications_antecedentes'
    );
  IF v_anon > 0 THEN
    RAISE EXCEPTION 'No se debe dar EXECUTE a anon/PUBLIC en helpers de avisos';
  END IF;
END
$$;
