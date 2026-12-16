-- Bug 16/12/2026: «Cotizar → Enviar» no hace nada y «Enviar lista de materiales» da error.
--
-- Causa: el trigger BEFORE INSERT reject_write_if_chat_locked (bloqueo de chat, #126,
-- 2026-11-11) está en messages, contrataciones y material_requests. Su condición
--     IF TG_TABLE_NAME = 'messages' AND coalesce(NEW.type, 'text') = 'system'
-- evalúa NEW.type también cuando la fila es de contrataciones o material_requests,
-- que no tienen columna "type": Postgres corta con
--     record "new" has no field "type"  (42703)
-- y el INSERT de la cotización / de la lista se revierte.
--
-- Arreglo: anidar la condición para leer NEW.type solo en messages.
-- Cuerpo reconstruido desde pg_get_functiondef de producción (2026-12-16).
-- Solo cambia esa condición. Misma firma, SECURITY DEFINER, search_path y grants
-- (postgres y service_role; anon y authenticated sin EXECUTE).

CREATE OR REPLACE FUNCTION public.reject_write_if_chat_locked()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Los avisos del sistema (conformidad, bloqueo) siguen. El texto, la foto,
  -- la cotización y el pedido de materiales no.
  -- NEW.type solo existe en messages: se lee únicamente en esa tabla.
  IF TG_TABLE_NAME = 'messages' THEN
    IF coalesce(NEW.type, 'text') = 'system' THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.conversation_id IS NOT NULL
     AND public.conversation_should_write_lock(NEW.conversation_id) THEN
    RAISE EXCEPTION 'chat_bloqueado' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.reject_write_if_chat_locked() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reject_write_if_chat_locked() TO service_role;
