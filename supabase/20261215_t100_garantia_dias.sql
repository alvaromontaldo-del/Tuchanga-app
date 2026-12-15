-- T100: el mensaje de cierre de un reclamo de garantía usa los días reales del trabajo
--
-- Antes: confirmar_arreglo_garantia y auto_approve_stale_warranty_claims escribían
-- fijo «La garantía de 30 días ...» aunque el trabajo tuviera otra garantía (1–60).
-- Ahora el texto usa contrataciones.warranty_days. Singular: «1 día».
-- Si warranty_days fuera NULL se usa 30, el valor que decía el texto fijo anterior
-- (un reclamo solo se abre con warranty_days > 0, así que es un resguardo).
--
-- Cuerpo reconstruido desde pg_get_functiondef de producción (2026-12-15).
-- Solo cambia el texto del mensaje (y, en auto_approve, el SELECT trae warranty_days).
-- Misma firma, SECURITY DEFINER y search_path. Grants sin cambios:
--   confirmar_arreglo_garantia        → authenticated, service_role
--   auto_approve_stale_warranty_claims → service_role
--   anon y PUBLIC nunca tienen EXECUTE.

CREATE OR REPLACE FUNCTION public.confirmar_arreglo_garantia(p_contratacion_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_row public.contrataciones%rowtype;
  v_days integer;
BEGIN
  v_row := public._assert_contratacion_participante(p_contratacion_id);

  IF v_row.client_id <> auth.uid() THEN
    RAISE EXCEPTION 'solo_cliente_puede_confirmar_arreglo';
  END IF;

  IF NOT v_row.is_claim_open OR v_row.claim_status <> 'pending_approval' THEN
    RAISE EXCEPTION 'no_hay_arreglo_pendiente_de_aprobacion';
  END IF;

  v_days := coalesce(v_row.warranty_days, 30);

  UPDATE public.contrataciones
  SET
    is_claim_open = false,
    claim_status = 'closed',
    claim_resolved_at = now(),
    updated_at = now()
  WHERE id = p_contratacion_id;

  PERFORM public.hide_pair_chats_if_done(v_row.client_id, v_row.worker_id);

  PERFORM public._chat_notify_contratacion(
    v_row.conversation_id,
    '✅ El cliente confirmó el arreglo. Reclamo cerrado. La garantía de '
      || v_days::text || CASE WHEN v_days = 1 THEN ' día' ELSE ' días' END
      || ' continúa sin reiniciarse.'
  );

  RETURN jsonb_build_object('ok', true, 'claimStatus', 'closed');
END;
$function$;

CREATE OR REPLACE FUNCTION public.auto_approve_stale_warranty_claims()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count int := 0;
  r record;
  v_days integer;
BEGIN
  FOR r IN
    SELECT c.id, c.conversation_id, c.client_id, c.worker_id, c.warranty_days
    FROM public.contrataciones c
    WHERE c.is_claim_open = true
      AND c.claim_status = 'pending_approval'
      AND c.claim_marked_done_at IS NOT NULL
      AND c.claim_marked_done_at <= now() - interval '72 hours'
  LOOP
    UPDATE public.contrataciones
    SET
      is_claim_open = false,
      claim_status = 'closed',
      claim_resolved_at = now(),
      updated_at = now()
    WHERE id = r.id;

    PERFORM public.hide_pair_chats_if_done(r.client_id, r.worker_id);

    v_days := coalesce(r.warranty_days, 30);

    BEGIN
      PERFORM public._chat_notify_contratacion(
        r.conversation_id,
        '✅ Reclamo de garantía cerrado automáticamente: el cliente no confirmó el arreglo en 72 horas. La garantía de '
          || v_days::text || CASE WHEN v_days = 1 THEN ' día' ELSE ' días' END
          || ' sigue su curso normal.'
      );
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$function$;

-- Grants (idempotentes; coinciden con producción)
REVOKE ALL ON FUNCTION public.confirmar_arreglo_garantia(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirmar_arreglo_garantia(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.auto_approve_stale_warranty_claims() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_approve_stale_warranty_claims() TO service_role;
