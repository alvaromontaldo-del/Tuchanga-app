-- #221 Corregir funcionalidades de botones: chat bloqueado a la espera de reseña.
--
-- Regla: con el chat bloqueado (#126), al trabajador se le bloquea todo
-- (cotizar, recotizar, materiales, agenda, mensajes) y al cliente solo le
-- queda «Dejar reseña». La app lo oculta; esto lo hace valer del lado servidor.
--
-- Ya estaba guardado (20261111_chatlock_y_precio_item.sql): mensajes,
-- material_requests y contrataciones (INSERT), crear/editar/recotizar,
-- proponer disponibilidad y reagendar.
-- Faltaba: las respuestas del cliente a cosas que quedaron colgadas
-- (aceptar/rechazar presupuesto, recotización, horarios, reagendado,
-- crédito de seña, aceptar/rechazar cotización de materiales y checkout).
--
-- Cómo se hace: no se reescriben a mano los cuerpos. El DO de abajo toma la
-- definición VIVA (pg_get_functiondef), le agrega una sola línea de guard al
-- inicio del cuerpo y la recrea. Si la línea ya está, no hace nada (idempotente).
-- No cambia firmas, grants ni lógica. anon nunca tiene EXECUTE.
--
-- Se dejan SIN guard a propósito, porque son los que cierran o reabren el chat:
-- trabajador_finalizar_trabajo, cliente_responder_conformidad, pagos offline
-- (cliente_notificar_pago_offline / trabajador_confirmar_recepcion_offline),
-- iniciar_reclamo_garantia (#206) y su flujo de reparado/conformidad.

CREATE OR REPLACE FUNCTION public.assert_chat_not_write_locked_for_job(p_contratacion_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conv uuid;
BEGIN
  IF p_contratacion_id IS NULL THEN
    RETURN;
  END IF;
  SELECT c.conversation_id INTO v_conv
  FROM public.contrataciones c
  WHERE c.id = p_contratacion_id;
  PERFORM public.assert_chat_not_write_locked(v_conv);
END;
$$;

CREATE OR REPLACE FUNCTION public.assert_chat_not_write_locked_for_option(p_opcion_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job uuid;
BEGIN
  IF p_opcion_id IS NULL THEN
    RETURN;
  END IF;
  SELECT o.contratacion_id INTO v_job
  FROM public.disponibilidad_opciones o
  WHERE o.id = p_opcion_id;
  PERFORM public.assert_chat_not_write_locked_for_job(v_job);
END;
$$;

CREATE OR REPLACE FUNCTION public.assert_chat_not_write_locked_for_quote(p_quote_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conv uuid;
BEGIN
  IF p_quote_id IS NULL THEN
    RETURN;
  END IF;
  SELECT r.conversation_id INTO v_conv
  FROM public.quotes q
  JOIN public.material_requests r ON r.id = q.request_id
  WHERE q.id = p_quote_id;
  PERFORM public.assert_chat_not_write_locked(v_conv);
END;
$$;

REVOKE ALL ON FUNCTION public.assert_chat_not_write_locked_for_job(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.assert_chat_not_write_locked_for_job(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.assert_chat_not_write_locked_for_job(uuid) FROM authenticated;
REVOKE ALL ON FUNCTION public.assert_chat_not_write_locked_for_option(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.assert_chat_not_write_locked_for_option(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.assert_chat_not_write_locked_for_option(uuid) FROM authenticated;
REVOKE ALL ON FUNCTION public.assert_chat_not_write_locked_for_quote(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.assert_chat_not_write_locked_for_quote(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.assert_chat_not_write_locked_for_quote(uuid) FROM authenticated;

DO $card221$
DECLARE
  r record;
  v_oid oid;
  v_def text;
  v_pos int;
  v_guard text;
  v_nl text;
  v_done int := 0;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('aceptar_precio_cotizado',       'PERFORM public.assert_chat_not_write_locked_for_job(p_contratacion_id);', NULL),
      ('rechazar_precio_cotizado',      'PERFORM public.assert_chat_not_write_locked_for_job(p_contratacion_id);', NULL),
      ('aceptar_recotizacion',          'PERFORM public.assert_chat_not_write_locked_for_job(p_contratacion_id);', NULL),
      ('rechazar_recotizacion',         'PERFORM public.assert_chat_not_write_locked_for_job(p_contratacion_id);', NULL),
      ('aceptar_disponibilidad',        'PERFORM public.assert_chat_not_write_locked_for_job(p_contratacion_id);', NULL),
      ('rechazar_disponibilidad',       'PERFORM public.assert_chat_not_write_locked_for_job(p_contratacion_id);', NULL),
      ('rechazar_reagendar_visita',     'PERFORM public.assert_chat_not_write_locked_for_job(p_contratacion_id);', NULL),
      ('aplicar_seña_con_credito',      'PERFORM public.assert_chat_not_write_locked_for_job(p_contratacion_id);', NULL),
      ('aceptar_disponibilidad_opcion', 'PERFORM public.assert_chat_not_write_locked_for_option(p_opcion_id);', NULL),
      ('aceptar_reagendar_visita',      'PERFORM public.assert_chat_not_write_locked_for_option(p_opcion_id);', NULL),
      ('accept_material_quote',         'PERFORM public.assert_chat_not_write_locked_for_quote(p_quote_id);', NULL),
      ('reject_material_quote',         'PERFORM public.assert_chat_not_write_locked_for_quote(p_quote_id);', NULL),
      ('create_material_checkout',      'PERFORM public.assert_chat_not_write_locked_for_quote(v_quote_id);',
        E'    v_quote_id := (v_sel->>''quote_id'')::uuid;')
    ) AS t(fname, guard, anchor)
  LOOP
    SELECT p.oid INTO v_oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = r.fname;
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'card_221: no existe public.%', r.fname;
    END IF;

    v_def := pg_get_functiondef(v_oid);
    v_guard := r.guard;
    -- Algunas funciones vivas tienen saltos CRLF; se respeta el que tengan.
    v_nl := CASE WHEN position(E'\r\n' IN v_def) > 0 THEN E'\r\n' ELSE E'\n' END;

    IF position(v_guard IN v_def) > 0 THEN
      CONTINUE; -- ya aplicado
    END IF;

    IF r.anchor IS NULL THEN
      v_pos := position(E'\nBEGIN' || v_nl IN v_def);
      IF v_pos = 0 THEN
        RAISE EXCEPTION 'card_221: sin BEGIN en %', r.fname;
      END IF;
      v_def := left(v_def, v_pos + 5) || v_nl || '  ' || v_guard || substr(v_def, v_pos + 6);
    ELSE
      v_pos := position(r.anchor IN v_def);
      IF v_pos = 0 THEN
        RAISE EXCEPTION 'card_221: ancla no encontrada en %', r.fname;
      END IF;
      v_def := left(v_def, v_pos + length(r.anchor) - 1)
        || v_nl || '    ' || v_guard
        || substr(v_def, v_pos + length(r.anchor));
    END IF;

    EXECUTE v_def;
    v_done := v_done + 1;
  END LOOP;
  RAISE NOTICE 'card_221: % funciones con guard', v_done;
END
$card221$;

-- Sin cambios de grants: CREATE OR REPLACE conserva los de cada función.
-- anon no tiene EXECUTE en ninguna (se verifica abajo; falla si alguna lo tuviera).
DO $card221chk$
DECLARE
  n int;
BEGIN
  SELECT count(*) INTO n
  FROM pg_proc p
  JOIN pg_namespace ns ON ns.oid = p.pronamespace
  WHERE ns.nspname = 'public'
    AND p.proname IN (
      'aceptar_precio_cotizado','rechazar_precio_cotizado','aceptar_recotizacion','rechazar_recotizacion',
      'aceptar_disponibilidad','rechazar_disponibilidad','rechazar_reagendar_visita','aplicar_seña_con_credito',
      'aceptar_disponibilidad_opcion','aceptar_reagendar_visita','accept_material_quote','reject_material_quote',
      'create_material_checkout',
      'assert_chat_not_write_locked_for_job','assert_chat_not_write_locked_for_option','assert_chat_not_write_locked_for_quote'
    )
    AND has_function_privilege('anon', p.oid, 'EXECUTE');
  IF n > 0 THEN
    RAISE EXCEPTION 'card_221: anon tiene EXECUTE en % funciones', n;
  END IF;
END
$card221chk$;
