-- Aviso al admin cuando un usuario cambia nombre, apellido o teléfono.
-- Decisión (la tarjeta no tiene descripción ni comentarios):
--   «avisar a través de admin» = un aviso en el panel admin con el valor
--   anterior y el nuevo, generado por un trigger en la base (así cubre todos
--   los caminos de guardado de la app: ficha de registro, RPC, etc.).
-- Reglas:
--   * Solo se avisa si el cambio lo hace el propio usuario (auth.uid() = id).
--     Ediciones del admin, service_role o SQL no generan aviso.
--   * Si el valor anterior estaba vacío es la carga inicial (alta): no avisa.
--   * Un guardado con varios campos cambiados genera UN solo aviso.
--   * Teléfono: se compara por dígitos; apellido/nombre: sin espacios de más.
--   * La tabla no es legible por anon ni por authenticated: solo el admin,
--     por RPC con _admin_require(). anon nunca recibe EXECUTE.
-- No se recrea ninguna función existente; solo objetos nuevos.

CREATE TABLE IF NOT EXISTS public.profile_change_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- {"nombre": {"old": "...", "new": "..."}, "apellido": {...}, "telefono": {...}}
  changes jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS profile_change_alerts_created_idx
  ON public.profile_change_alerts (created_at DESC);
CREATE INDEX IF NOT EXISTS profile_change_alerts_pending_idx
  ON public.profile_change_alerts (created_at DESC) WHERE reviewed_at IS NULL;
CREATE INDEX IF NOT EXISTS profile_change_alerts_user_idx
  ON public.profile_change_alerts (user_id, created_at DESC);

ALTER TABLE public.profile_change_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.profile_change_alerts FROM PUBLIC, anon, authenticated;

-- Trigger: se ejecuta como dueño (SECURITY DEFINER) para poder escribir la tabla.
CREATE OR REPLACE FUNCTION public.trg_profiles_alert_personal_data()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_changes jsonb := '{}'::jsonb;
  v_old text;
  v_new text;
BEGIN
  -- Solo cambios hechos por el propio usuario.
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM NEW.id THEN
    RETURN NEW;
  END IF;

  -- nombre
  v_old := btrim(regexp_replace(coalesce(OLD.nombre, ''), '\s+', ' ', 'g'));
  v_new := btrim(regexp_replace(coalesce(NEW.nombre, ''), '\s+', ' ', 'g'));
  IF v_old <> '' AND v_old IS DISTINCT FROM v_new THEN
    v_changes := v_changes || jsonb_build_object('nombre', jsonb_build_object('old', v_old, 'new', v_new));
  END IF;

  -- apellido
  v_old := btrim(regexp_replace(coalesce(OLD.apellido, ''), '\s+', ' ', 'g'));
  v_new := btrim(regexp_replace(coalesce(NEW.apellido, ''), '\s+', ' ', 'g'));
  IF v_old <> '' AND v_old IS DISTINCT FROM v_new THEN
    v_changes := v_changes || jsonb_build_object('apellido', jsonb_build_object('old', v_old, 'new', v_new));
  END IF;

  -- teléfono (se compara por dígitos; se guarda el texto tal cual)
  IF btrim(coalesce(OLD.telefono, '')) <> ''
     AND regexp_replace(coalesce(OLD.telefono, ''), '\D', '', 'g')
         IS DISTINCT FROM regexp_replace(coalesce(NEW.telefono, ''), '\D', '', 'g') THEN
    v_changes := v_changes || jsonb_build_object(
      'telefono',
      jsonb_build_object('old', btrim(OLD.telefono), 'new', btrim(coalesce(NEW.telefono, '')))
    );
  END IF;

  IF v_changes <> '{}'::jsonb THEN
    INSERT INTO public.profile_change_alerts (user_id, changes)
    VALUES (NEW.id, v_changes);
  END IF;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Un fallo del aviso nunca debe impedir que el usuario guarde su perfil.
  RAISE WARNING 'trg_profiles_alert_personal_data: %', SQLERRM;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_profiles_alert_personal_data() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_profiles_alert_personal_data ON public.profiles;
CREATE TRIGGER trg_profiles_alert_personal_data
  AFTER UPDATE OF nombre, apellido, telefono ON public.profiles
  FOR EACH ROW
  WHEN (
    OLD.nombre IS DISTINCT FROM NEW.nombre
    OR OLD.apellido IS DISTINCT FROM NEW.apellido
    OR OLD.telefono IS DISTINCT FROM NEW.telefono
  )
  EXECUTE FUNCTION public.trg_profiles_alert_personal_data();

-- Admin: listar avisos (pendientes por defecto) + total y cantidad pendiente.
CREATE OR REPLACE FUNCTION public.admin_list_profile_change_alerts(
  p_only_pending boolean DEFAULT true,
  p_limit integer DEFAULT 100,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_limit int := least(greatest(coalesce(p_limit, 100), 1), 500);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_only_pending boolean := coalesce(p_only_pending, true);
BEGIN
  PERFORM public._admin_require();

  RETURN jsonb_build_object(
    'pending', (SELECT count(*)::int FROM public.profile_change_alerts WHERE reviewed_at IS NULL),
    'total', (
      SELECT count(*)::int FROM public.profile_change_alerts a
      WHERE (NOT v_only_pending OR a.reviewed_at IS NULL)
    ),
    'rows', coalesce((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC)
      FROM (
        SELECT
          a.id,
          a.user_id,
          a.changes,
          a.created_at,
          a.reviewed_at,
          coalesce(public._admin_full_name(p.nombre, p.apellido), '') AS user_name,
          coalesce(u.email, '') AS user_email,
          coalesce(p.role, '') AS user_role
        FROM public.profile_change_alerts a
        LEFT JOIN public.profiles p ON p.id = a.user_id
        LEFT JOIN auth.users u ON u.id = a.user_id
        WHERE (NOT v_only_pending OR a.reviewed_at IS NULL)
        ORDER BY a.created_at DESC
        LIMIT v_limit OFFSET v_offset
      ) x
    ), '[]'::jsonb)
  );
END;
$function$;

-- Admin: marcar un aviso como visto (o todos si p_id es NULL).
CREATE OR REPLACE FUNCTION public.admin_mark_profile_change_alerts_reviewed(p_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_admin uuid;
  v_n int;
BEGIN
  v_admin := public._admin_require();
  UPDATE public.profile_change_alerts
  SET reviewed_at = now(), reviewed_by = v_admin
  WHERE reviewed_at IS NULL
    AND (p_id IS NULL OR id = p_id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_list_profile_change_alerts(boolean, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_profile_change_alerts(boolean, integer, integer) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_mark_profile_change_alerts_reviewed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_profile_change_alerts_reviewed(uuid) TO authenticated;
