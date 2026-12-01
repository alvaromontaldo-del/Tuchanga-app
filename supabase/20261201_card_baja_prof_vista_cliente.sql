-- Baja del perfil profesional: la cuenta queda en vista de cliente y se puede
-- restaurar pasando otra vez por la acreditación desde cero.
--
-- Qué hace:
--  1) get_my_professional_status(): estado profesional propio para la app
--     (none/pending/accepted/rejected/paused/deactivated) y si la baja se puede
--     restaurar desde la app (no se puede si la baja la hizo un admin).
--  2) restore_professional_profile(): «Restaurar perfil». Solo desde 'deactivated'
--     y solo si la baja la hizo el propio usuario. Deja el perfil en 'none',
--     sin oficios, sin cobertura y sin datos de la aprobación anterior: el
--     usuario vuelve a cargar oficios y zona y, al guardarlos, el trigger de
--     jobs lo pasa a 'pending' para que un admin lo acredite de nuevo.
--     No toca matrículas ni antecedentes (son documentos de la persona), ni
--     comercio, ni account_bajas.
--  3) find_or_create_conversation: un profesional dado de baja ya no recibe
--     consultas nuevas ni reabre un chat general previo (worker_unavailable).
--     Reconstruida desde el cuerpo en vivo; solo se suma ese chequeo.
--
-- Buscador, perfil público y feed ya excluyen a 'deactivated'
-- (search_workers_*, get_public_worker_profile exigen 'accepted';
-- fetch_feed_posts excluye 'deactivated' y posts hidden_by_worker).
-- Sin EXECUTE para anon.

CREATE OR REPLACE FUNCTION public.get_my_professional_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  uid uuid := auth.uid();
  v_status text;
  v_by text;
  v_origin text;
  v_admin boolean;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT
    coalesce(nullif(btrim(p.professional_status), ''), 'none'),
    p.professional_deactivated_by,
    p.deactivation_origin
  INTO v_status, v_by, v_origin
  FROM public.profiles p
  WHERE p.id = uid;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'none', 'deactivated_by', NULL, 'can_restore', false);
  END IF;

  v_admin := (v_by = 'admin' OR v_origin = 'admin');

  RETURN jsonb_build_object(
    'status', v_status,
    'deactivated_by', CASE
      WHEN v_status = 'deactivated' THEN CASE WHEN v_admin THEN 'admin' ELSE 'user' END
      ELSE NULL
    END,
    'can_restore', (v_status = 'deactivated' AND NOT v_admin)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.restore_professional_profile()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  uid uuid := auth.uid();
  v_confirmed timestamptz;
  v_status text;
  v_by text;
  v_origin text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT u.email_confirmed_at
  INTO v_confirmed
  FROM auth.users u
  WHERE u.id = uid
    AND u.deleted_at IS NULL;

  IF v_confirmed IS NULL THEN
    RAISE EXCEPTION 'email_not_confirmed' USING ERRCODE = 'P0001';
  END IF;

  SELECT p.professional_status, p.professional_deactivated_by, p.deactivation_origin
  INTO v_status, v_by, v_origin
  FROM public.profiles p
  WHERE p.id = uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile not found';
  END IF;

  IF v_status IS DISTINCT FROM 'deactivated' THEN
    RETURN jsonb_build_object('restored', false, 'reason', 'not_deactivated');
  END IF;

  -- La baja hecha por un admin solo la revierte un admin.
  IF v_by = 'admin' OR v_origin = 'admin' THEN
    RAISE EXCEPTION 'restore_blocked_admin' USING ERRCODE = 'P0001';
  END IF;

  -- Desde cero: sin oficios, sin cobertura, sin respaldo de la baja y sin
  -- rastro de la aprobación anterior. Un oficio nuevo en jobs lo deja 'pending'.
  DELETE FROM public.jobs WHERE user_id = uid;

  UPDATE public.profiles
  SET
    professional_status = 'none',
    professional_reviewed_at = NULL,
    professional_reviewed_by = NULL,
    professional_rejection_reason = NULL,
    professional_deactivated_at = NULL,
    professional_deactivated_by = NULL,
    deactivation_origin = NULL,
    deactivation_reason = NULL,
    professional_jobs_backup = NULL,
    professional_coverage_backup = NULL,
    professional_description_backup = NULL,
    coverage_km = NULL,
    professional_description = '',
    updated_at = now()
  WHERE id = uid;

  -- El archivo de la baja ya no se puede restaurar a mano: arranca de cero.
  -- Se marca consumido (así no bloquea una próxima baja).
  UPDATE public.professional_jobs_archive
  SET restored_at = now(),
      restored_user_id = uid
  WHERE source_user_id = uid
    AND restored_at IS NULL;

  RETURN jsonb_build_object('restored', true, 'professional_status', 'none');
END;
$function$;

REVOKE ALL ON FUNCTION public.get_my_professional_status() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.restore_professional_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_professional_status() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.restore_professional_profile() TO authenticated, service_role;

-- find_or_create_conversation: único cambio = bloque «#baja-prof» (marcado abajo).
CREATE OR REPLACE FUNCTION public.find_or_create_conversation(p_trabajador_id uuid, p_primary_trade text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cliente_id uuid := auth.uid();
  v_id uuid;
  v_trade text;
  v_blocked boolean;
  v_worker_status text;
  r record;
BEGIN
  IF v_cliente_id IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF v_cliente_id = p_trabajador_id THEN
    RAISE EXCEPTION 'invalid_peer';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_blocks b
    WHERE (b.blocker_id = v_cliente_id AND b.blocked_id = p_trabajador_id)
       OR (b.blocker_id = p_trabajador_id AND b.blocked_id = v_cliente_id)
  ) INTO v_blocked;

  IF v_blocked THEN
    RAISE EXCEPTION 'user_blocked' USING ERRCODE = 'P0001';
  END IF;

  -- #baja-prof: un profesional dado de baja no recibe consultas, ni siquiera
  -- reabriendo un chat general anterior.
  IF EXISTS (
    SELECT 1
    FROM public.profiles pd
    WHERE pd.id = p_trabajador_id
      AND pd.professional_status = 'deactivated'
  ) THEN
    RAISE EXCEPTION 'worker_unavailable' USING ERRCODE = 'P0001';
  END IF;

  v_trade := nullif(trim(coalesce(p_primary_trade, '')), '');

  SELECT c.id INTO v_id
  FROM public.conversations c
  WHERE c.cliente_id = v_cliente_id
    AND c.trabajador_id = p_trabajador_id
    AND c.deleted_at IS NULL
    AND c.contratacion_id IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.conversation_hides h
      WHERE h.conversation_id = c.id
    )
  ORDER BY c.updated_at DESC NULLS LAST, c.id DESC
  LIMIT 1;

  IF v_id IS NOT NULL THEN
    FOR r IN
      SELECT c.id
      FROM public.conversations c
      WHERE c.cliente_id = v_cliente_id
        AND c.trabajador_id = p_trabajador_id
        AND c.deleted_at IS NULL
        AND c.id <> v_id
        AND c.contratacion_id IS NULL
        AND NOT public.conversation_tiene_trabajo_vivo(c.id)
    LOOP
      PERFORM public.hide_conversation_for_participants(r.id);
    END LOOP;
    RETURN v_id;
  END IF;

  SELECT coalesce(p.professional_status, 'none')
  INTO v_worker_status
  FROM public.profiles p
  WHERE p.id = p_trabajador_id;

  IF v_worker_status IS NULL THEN
    RAISE EXCEPTION 'worker_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_worker_status = 'paused' THEN
    RAISE EXCEPTION 'worker_on_leave' USING ERRCODE = 'P0001';
  END IF;

  IF v_worker_status IS DISTINCT FROM 'accepted' THEN
    RAISE EXCEPTION 'worker_unavailable' USING ERRCODE = 'P0001';
  END IF;

  FOR r IN
    SELECT c.id
    FROM public.conversations c
    WHERE c.cliente_id = v_cliente_id
      AND c.trabajador_id = p_trabajador_id
      AND c.deleted_at IS NULL
      AND c.contratacion_id IS NULL
      AND NOT public.conversation_tiene_trabajo_vivo(c.id)
  LOOP
    PERFORM public.hide_conversation_for_participants(r.id);
  END LOOP;

  SELECT c.id INTO v_id
  FROM public.conversations c
  WHERE c.cliente_id = v_cliente_id
    AND c.trabajador_id = p_trabajador_id
    AND c.deleted_at IS NULL
    AND c.contratacion_id IS NULL
  ORDER BY c.updated_at DESC NULLS LAST, c.id DESC
  LIMIT 1;

  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  INSERT INTO public.conversations (cliente_id, trabajador_id, primary_trade, updated_at)
  VALUES (v_cliente_id, p_trabajador_id, v_trade, now())
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;
