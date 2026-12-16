-- =====================================================================
-- card_tarifas_descuentos (Alvaro 16/12/2026)
-- Módulo «Tarifas y Descuentos»: fee_configs + discount_rules + snapshot por transacción,
-- función central calculate_service_fee y RPC de admin.
-- Las funciones existentes se reconstruyeron desde el pg_get_functiondef vivo (16/12).
-- Decisiones (t210u): 70% una vez POR TIPO (SAME_TYPE), tope 23.000, conteo desde el lanzamiento.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Validación de tramos (pura)
--    Formato: [{"up_to": 50000, "rate_percent": 10}, ..., {"up_to": null, "rate_percent": 0}]
--    up_to estrictamente creciente; el último tramo es abierto (up_to null).
-- ---------------------------------------------------------------------
create or replace function public.fee_tiers_valid(p_tiers jsonb)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  v_n int;
  v_i int := 0;
  v_prev numeric := 0;
  v_t jsonb;
  v_rate numeric;
  v_up numeric;
begin
  if p_tiers is null or jsonb_typeof(p_tiers) <> 'array' then
    return false;
  end if;
  v_n := jsonb_array_length(p_tiers);
  if v_n < 1 or v_n > 10 then
    return false;
  end if;
  for v_t in select value from jsonb_array_elements(p_tiers) loop
    v_i := v_i + 1;
    if jsonb_typeof(v_t) <> 'object'
       or coalesce(jsonb_typeof(v_t->'rate_percent'), '') <> 'number' then
      return false;
    end if;
    v_rate := (v_t->>'rate_percent')::numeric;
    if v_rate < 0 or v_rate > 100 then
      return false;
    end if;
    if v_i = v_n then
      if coalesce(jsonb_typeof(v_t->'up_to'), 'null') <> 'null' then
        return false;
      end if;
    else
      if coalesce(jsonb_typeof(v_t->'up_to'), '') <> 'number' then
        return false;
      end if;
      v_up := (v_t->>'up_to')::numeric;
      if v_up <= v_prev then
        return false;
      end if;
      v_prev := v_up;
    end if;
  end loop;
  return true;
end;
$$;

-- ---------------------------------------------------------------------
-- 2) Tablas
-- ---------------------------------------------------------------------
create table public.fee_configs (
  type             text primary key check (type in ('SERVICE', 'MATERIALS')),
  min_fee          numeric(12,2) not null check (min_fee >= 0),
  max_fee          numeric(12,2) not null,
  calculation_mode text not null check (calculation_mode in ('BRACKET_FLAT', 'PROGRESSIVE')),
  tiers            jsonb not null,
  updated_at       timestamptz not null default now(),
  updated_by       uuid references public.profiles(id) on delete set null,
  constraint fee_configs_max_gte_min check (max_fee >= min_fee),
  constraint fee_configs_tiers_valid check (public.fee_tiers_valid(tiers))
);

create table public.discount_rules (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null check (char_length(btrim(name)) between 3 and 80),
  badge_text           text not null check (char_length(btrim(badge_text)) between 2 and 32),
  applies_to           text not null check (applies_to in ('SERVICE', 'MATERIALS', 'BOTH')),
  trigger_type         text not null check (trigger_type in
                         ('FIRST_TRANSACTION', 'EVERY_N_TRANSACTIONS', 'EXACT_TRANSACTION')),
  count_scope          text not null default 'COMBINED' check (count_scope in ('SAME_TYPE', 'COMBINED')),
  trigger_value        int,
  discount_percentage  numeric(5,2) not null check (discount_percentage > 0 and discount_percentage < 100),
  max_discount_amount  numeric(12,2) check (max_discount_amount is null or max_discount_amount > 0),
  is_active            boolean not null default false,
  priority             int not null default 100 check (priority between 1 and 1000),
  valid_from           timestamptz,
  valid_until          timestamptz,
  -- Desde cuándo se cuentan las transacciones pagas del cliente. null = valid_from; ambos null = todo el historial.
  count_from           timestamptz,
  created_at           timestamptz not null default now(),
  created_by           uuid references public.profiles(id) on delete set null,
  updated_at           timestamptz not null default now(),
  updated_by           uuid references public.profiles(id) on delete set null,
  constraint discount_rules_trigger_value check (
       (trigger_type = 'FIRST_TRANSACTION'    and trigger_value is null)
    or (trigger_type = 'EVERY_N_TRANSACTIONS' and trigger_value >= 2)
    or (trigger_type = 'EXACT_TRANSACTION'    and trigger_value >= 1)
  ),
  constraint discount_rules_window check (
    valid_from is null or valid_until is null or valid_until > valid_from
  )
);

-- Canje real (se escribe solo cuando el costo de servicio con descuento quedó PAGO).
-- Garantiza "una sola vez" sin carreras para FIRST/EXACT.
create table public.discount_redemptions (
  id                    uuid primary key default gen_random_uuid(),
  rule_id               uuid not null references public.discount_rules(id) on delete restrict,
  client_id             uuid not null references public.profiles(id) on delete cascade,
  transaction_type      text not null check (transaction_type in ('SERVICE', 'MATERIALS')),
  contratacion_id       uuid references public.contrataciones(id) on delete set null,
  material_checkout_id  uuid references public.material_checkouts(id) on delete set null,
  order_id              uuid references public.orders(id) on delete set null,
  discount_amount       numeric(12,2) not null check (discount_amount >= 0),
  redeemed_at           timestamptz not null default now(),
  constraint discount_redemptions_one_target check (
    num_nonnulls(contratacion_id, material_checkout_id, order_id) <= 1
  )
);
create unique index discount_redemptions_contratacion_uq
  on public.discount_redemptions (contratacion_id) where contratacion_id is not null;
create unique index discount_redemptions_checkout_uq
  on public.discount_redemptions (material_checkout_id) where material_checkout_id is not null;
create unique index discount_redemptions_order_uq
  on public.discount_redemptions (order_id) where order_id is not null;
create index discount_redemptions_client_rule_idx
  on public.discount_redemptions (client_id, rule_id);

-- Auditoría de cambios del módulo (quién cambió qué).
create table public.pricing_audit_log (
  id          bigint generated always as identity primary key,
  entity      text not null check (entity in ('fee_config', 'discount_rule')),
  entity_key  text not null,
  old_value   jsonb,
  new_value   jsonb,
  changed_by  uuid references public.profiles(id) on delete set null,
  changed_at  timestamptz not null default now()
);

-- RLS: mismo patrón que store_categories / material_checkouts:
-- RLS activo, sin políticas para anon/authenticated; todo pasa por RPC SECURITY DEFINER.
alter table public.fee_configs          enable row level security;
alter table public.discount_rules       enable row level security;
alter table public.discount_redemptions enable row level security;
alter table public.pricing_audit_log    enable row level security;
revoke all on public.fee_configs, public.discount_rules,
              public.discount_redemptions, public.pricing_audit_log
  from public, anon, authenticated;
grant select, insert, update, delete on public.fee_configs, public.discount_rules,
              public.discount_redemptions, public.pricing_audit_log to service_role;

-- ---------------------------------------------------------------------
-- 3) Columnas snapshot (lo que se cobró y por qué, congelado en la transacción)
--    Lo que cobra Mercado Pago sigue siendo comision_app (servicios), service_fee (checkout)
--    y deposit_amount (orden); el costo con descuento se guarda ahí. En recotización la comisión
--    queda en lo ya pagado (#4/#39), así que el descuento cobrado se conserva solo.
-- ---------------------------------------------------------------------
alter table public.contrataciones
  add column base_service_fee       numeric(12,2),
  add column discount_rule_id       uuid references public.discount_rules(id) on delete restrict,
  add column discount_percentage    numeric(5,2),
  add column discount_amount        numeric(12,2) not null default 0,
  add column final_service_fee      numeric(12,2),
  add column discount_badge_text    text;

alter table public.material_checkouts
  add column base_service_fee       numeric(12,2),
  add column discount_rule_id       uuid references public.discount_rules(id) on delete restrict,
  add column discount_percentage    numeric(5,2),
  add column discount_amount        numeric(12,2) not null default 0,
  add column final_service_fee      numeric(12,2),
  add column discount_badge_text    text;

-- orders: solo para el camino legado accept_material_quote (sin checkout).
alter table public.orders
  add column base_service_fee       numeric(12,2),
  add column discount_rule_id       uuid references public.discount_rules(id) on delete restrict,
  add column discount_percentage    numeric(5,2),
  add column discount_amount        numeric(12,2) not null default 0,
  add column discount_badge_text    text;

-- Backfill histórico: sin descuento, base = final = lo cobrado.
update public.contrataciones
   set base_service_fee = comision_app, final_service_fee = comision_app
 where base_service_fee is null;
update public.material_checkouts
   set base_service_fee = service_fee, final_service_fee = service_fee
 where base_service_fee is null;
update public.orders
   set base_service_fee = deposit_amount
 where base_service_fee is null;

-- ---------------------------------------------------------------------
-- 4) Seed con la configuración ACTUAL (idéntica a las funciones vivas)
-- ---------------------------------------------------------------------
insert into public.fee_configs (type, min_fee, max_fee, calculation_mode, tiers) values
  ('SERVICE',   5000, 23000, 'PROGRESSIVE',
   '[{"up_to":50000,"rate_percent":10},{"up_to":200000,"rate_percent":6},{"up_to":500000,"rate_percent":3},{"up_to":null,"rate_percent":0}]'),
  ('MATERIALS', 5000, 23000, 'PROGRESSIVE',
   '[{"up_to":200000,"rate_percent":8},{"up_to":null,"rate_percent":6}]');

-- Reglas de lanzamiento (t210u): una vez POR TIPO, activas, vigentes y contando desde hoy
-- (las cuentas actuales, de prueba, reciben el 70% una vez sin borrar datos).
insert into public.discount_rules
  (name, badge_text, applies_to, trigger_type, count_scope, trigger_value,
   discount_percentage, max_discount_amount, is_active, priority, valid_from, count_from)
values
  ('Lanzamiento 1er servicio', '70% OFF lanzamiento', 'SERVICE', 'FIRST_TRANSACTION', 'SAME_TYPE', null,
   70, null, true, 10, '2026-12-16 00:00:00-03', '2026-12-16 00:00:00-03'),
  ('Lanzamiento 1ra compra de materiales', '70% OFF lanzamiento', 'MATERIALS', 'FIRST_TRANSACTION', 'SAME_TYPE', null,
   70, null, true, 10, '2026-12-16 00:00:00-03', '2026-12-16 00:00:00-03');

-- ---------------------------------------------------------------------
-- 5) Motor de cálculo
-- ---------------------------------------------------------------------
-- 5a) Costo base a partir de una config (pura; la usa también el simulador del admin).
create or replace function public.pricing_fee_from_config(p_amount numeric, p_cfg jsonb)
returns numeric
language plpgsql
immutable
set search_path = public
as $$
declare
  v_min    numeric := (p_cfg->>'min_fee')::numeric;
  v_max    numeric := (p_cfg->>'max_fee')::numeric;
  v_mode   text    := p_cfg->>'calculation_mode';
  v_tiers  jsonb   := p_cfg->'tiers';
  v_t      jsonb;
  v_up     numeric;
  v_rate   numeric;
  v_cursor numeric := 0;
  v_fee    numeric := 0;
begin
  if p_amount is null or p_amount = 'NaN'::numeric then
    raise exception 'monto inválido: debe ser numérico';
  end if;
  if p_amount < 0 then
    raise exception 'monto inválido: no puede ser negativo';
  end if;
  if v_min is null or v_max is null or v_max < v_min or not public.fee_tiers_valid(v_tiers) then
    raise exception 'configuración de tarifas inválida';
  end if;

  if v_mode = 'PROGRESSIVE' then
    -- Marginal: cada tramo cobra su % solo sobre la porción del monto que cae en él.
    for v_t in select value from jsonb_array_elements(v_tiers) loop
      exit when p_amount <= v_cursor;
      v_up   := (v_t->>'up_to')::numeric;          -- null en el último tramo
      v_rate := (v_t->>'rate_percent')::numeric;
      v_fee  := v_fee + (least(p_amount, coalesce(v_up, p_amount)) - v_cursor) * v_rate / 100;
      v_cursor := coalesce(v_up, p_amount);
    end loop;
  elsif v_mode = 'BRACKET_FLAT' then
    -- Plano: el % del tramo donde cae el monto se aplica sobre TODO el monto.
    select (e.t->>'rate_percent')::numeric
      into v_rate
      from jsonb_array_elements(v_tiers) with ordinality as e(t, i)
     where e.t->>'up_to' is null or p_amount <= (e.t->>'up_to')::numeric
     order by e.i
     limit 1;
    v_fee := p_amount * v_rate / 100;
  else
    raise exception 'modo de cálculo inválido';
  end if;

  v_fee := ceil(v_fee);                       -- hoy: CEIL al peso
  return least(greatest(v_fee, v_min), v_max);
end;
$$;

create or replace function public.pricing_config_json(p_type text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
           'type', c.type, 'min_fee', c.min_fee, 'max_fee', c.max_fee,
           'calculation_mode', c.calculation_mode, 'tiers', c.tiers,
           'updated_at', c.updated_at)
    from public.fee_configs c
   where c.type = p_type;
$$;

-- 5b) Cuántas transacciones PAGAS tiene el cliente.
--     p_type null = COMBINED (servicios + materiales).
--     Servicio pago: estado_pago seña_pagada/totalmente_pagado o seña_pagada_at/paid_at.
--     Materiales pago: un checkout (payment_group_id) con costo de servicio pago/eximido.
create or replace function public.pricing_client_paid_count(p_client_id uuid, p_type text, p_since timestamptz default null)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select
    (case when p_type is null or p_type = 'SERVICE' then (
       select count(*)::int
         from public.contrataciones c
        where c.client_id = p_client_id
          and (p_since is null or c.created_at >= p_since)
          and (c.estado_pago in ('seña_pagada', 'totalmente_pagado')
               or c."seña_pagada_at" is not null
               or c.paid_at is not null)
     ) else 0 end)
  + (case when p_type is null or p_type = 'MATERIALS' then (
       select count(distinct coalesce(o.payment_group_id, o.id))::int
         from public.orders o
        where o.client_id = p_client_id
          and (p_since is null or o.created_at >= p_since)
          and (o.deposit_status in ('paid', 'waived')
               or o.status in ('deposit_paid', 'completed'))
     ) else 0 end);
$$;

create or replace function public.pricing_rule_matches(p_trigger_type text, p_trigger_value int, p_paid_count int)
returns boolean
language sql
immutable
set search_path = public
as $$
  select case p_trigger_type
    when 'FIRST_TRANSACTION'    then p_paid_count = 0
    when 'EVERY_N_TRANSACTIONS' then p_trigger_value >= 2 and (p_paid_count + 1) % p_trigger_value = 0
    when 'EXACT_TRANSACTION'    then p_paid_count + 1 = p_trigger_value
    else false
  end;
$$;

-- 5c) ¿La regla aplica a ESTE cliente para ESTE tipo? (ignora ventana/activa si p_ignore_window)
create or replace function public.pricing_rule_eligible(
  p_rule public.discount_rules, p_type text, p_client_id uuid,
  p_now timestamptz default now(), p_ignore_window boolean default false)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_n int;
begin
  if p_client_id is null then return false; end if;
  if p_rule.applies_to not in (p_type, 'BOTH') then return false; end if;
  if not p_ignore_window then
    if not p_rule.is_active then return false; end if;
    if p_rule.valid_from  is not null and p_rule.valid_from  >  p_now then return false; end if;
    if p_rule.valid_until is not null and p_rule.valid_until <= p_now then return false; end if;
  end if;
  v_n := public.pricing_client_paid_count(
           p_client_id,
           case when p_rule.count_scope = 'SAME_TYPE' then p_type else null end,
           coalesce(p_rule.count_from, p_rule.valid_from));
  if not public.pricing_rule_matches(p_rule.trigger_type, p_rule.trigger_value, v_n) then
    return false;
  end if;
  if p_rule.trigger_type in ('FIRST_TRANSACTION', 'EXACT_TRANSACTION') and exists (
       select 1 from public.discount_redemptions d
        where d.rule_id = p_rule.id and d.client_id = p_client_id
          and (p_rule.count_scope = 'COMBINED' or d.transaction_type = p_type)) then
    return false;
  end if;
  return true;
end;
$$;

-- 5d) Descuento en pesos de una regla sobre un costo base (entero, a favor del redondeo CEIL del final).
create or replace function public.pricing_discount_amount(p_base numeric, p_pct numeric, p_max numeric)
returns numeric
language sql
immutable
set search_path = public
as $$
  select p_base - ceil(p_base - least(p_base * p_pct / 100, coalesce(p_max, p_base)));
$$;

-- 5e) FUNCIÓN CENTRAL = "PricingService".
--     calculate_service_fee(amount, type, client_id) -> jsonb
--     No acumulable: gana el mayor descuento en pesos; empate -> menor priority; empate -> más vieja.
create or replace function public.calculate_service_fee(
  p_amount numeric, p_type text, p_client_id uuid, p_now timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cfg        jsonb;
  v_amount     numeric;
  v_base       numeric;
  v_rule       public.discount_rules;
  v_amt        numeric;
  v_best       public.discount_rules;
  v_best_amt   numeric := 0;
  v_has_best   boolean := false;
  v_final      numeric;
begin
  if p_type not in ('SERVICE', 'MATERIALS') then
    raise exception 'tipo de transacción inválido';
  end if;
  if p_amount is null or p_amount = 'NaN'::numeric or p_amount < 0 then
    raise exception 'monto inválido';
  end if;
  v_amount := ceil(p_amount);
  v_cfg := public.pricing_config_json(p_type);
  if v_cfg is null then
    raise exception 'falta la configuración de tarifas para %', p_type;
  end if;
  v_base := public.pricing_fee_from_config(v_amount, v_cfg);

  for v_rule in
    select * from public.discount_rules r
     where r.is_active and r.applies_to in (p_type, 'BOTH')
     order by r.priority, r.created_at
  loop
    continue when not public.pricing_rule_eligible(v_rule, p_type, p_client_id, p_now, false);
    v_amt := public.pricing_discount_amount(v_base, v_rule.discount_percentage, v_rule.max_discount_amount);
    if not v_has_best or v_amt > v_best_amt then
      v_best := v_rule; v_best_amt := v_amt; v_has_best := true;
    end if;
  end loop;

  v_final := v_base - case when v_has_best then v_best_amt else 0 end;

  return jsonb_build_object(
    'type',              p_type,
    'amount',            v_amount,
    'provider_amount',   v_amount,
    'base_service_fee',  v_base,
    'final_service_fee', v_final,
    'original_total',    v_amount + v_base,
    'discounted_total',  v_amount + v_final,
    'config_updated_at', v_cfg->>'updated_at',
    'applied_discount',  case when v_has_best and v_best_amt > 0 then jsonb_build_object(
                           'rule_id',    v_best.id,
                           'name',       v_best.name,
                           'badge_text', v_best.badge_text,
                           'percentage', v_best.discount_percentage,
                           'amount',     v_best_amt)
                         else null end
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 6) Funciones existentes reescritas sobre la config (misma firma, mismo resultado hoy)
--    IMMUTABLE -> STABLE porque leen tabla (verificado: no hay índices/columnas generadas que dependan).
-- ---------------------------------------------------------------------
create or replace function public.calc_yachanga_service_fee(p_amount numeric)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return public.pricing_fee_from_config(p_amount, public.pricing_config_json('SERVICE'));
end;
$$;

create or replace function public.calculate_material_service_fee(p_total numeric)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(p_total, 0) <= 0 then
    return 0;                                   -- comportamiento actual
  end if;
  return public.pricing_fee_from_config(p_total, public.pricing_config_json('MATERIALS'));
end;
$$;
-- calc_precios_contratacion: SIN cambios de cuerpo (sigue = base sin descuento; solo display legado).

-- Funciones existentes reconstruidas desde el def vivo (solo cambia el cálculo del costo y la snapshot).
CREATE OR REPLACE FUNCTION public.crear_cotizacion(p_conversation_id uuid, p_precio_trabajador numeric, p_service_detail text DEFAULT ''::text, p_warranty_days integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_conv public.conversations%rowtype;
  v_precios record;
  v_id uuid;
  v_detail text;
  v_neto numeric;
  v_warranty_days integer;
  v_pricing jsonb;
BEGIN
  PERFORM public.assert_chat_not_write_locked(p_conversation_id);

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  SELECT * INTO v_conv
  FROM public.conversations
  WHERE id = p_conversation_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversación inexistente';
  END IF;

  IF v_conv.trabajador_id <> auth.uid() THEN
    RAISE EXCEPTION 'Solo el trabajador puede cotizar';
  END IF;

  IF v_conv.contratacion_id IS NOT NULL THEN
    RAISE EXCEPTION 'No se puede cotizar en un chat de reclamo' USING ERRCODE = 'P0001';
  END IF;

  v_detail := coalesce(trim(p_service_detail), '');
  IF v_detail = '' THEN
    RAISE EXCEPTION 'El detalle del servicio es obligatorio';
  END IF;

  IF p_warranty_days IS NULL OR p_warranty_days <= 0 THEN
    v_warranty_days := NULL;
  ELSIF p_warranty_days > 60 THEN
    RAISE EXCEPTION 'Los días de garantía deben ser entre 1 y 60';
  ELSE
    v_warranty_days := p_warranty_days;
  END IF;

  PERFORM public._assert_sin_contratacion_activa(p_conversation_id);

  v_neto := ceil(p_precio_trabajador);
  -- Tarifas y Descuentos: costo de servicio desde la config + descuento del cliente.
  v_pricing := public.calculate_service_fee(v_neto, 'SERVICE', v_conv.cliente_id);
  SELECT (v_pricing->>'discounted_total')::numeric AS precio_final,
         (v_pricing->>'final_service_fee')::numeric AS comision_app
    INTO v_precios;

  INSERT INTO public.contrataciones (
    conversation_id,
    worker_id,
    client_id,
    precio_trabajador,
    precio_final,
    comision_app,
    service_detail,
    estado_trabajo,
    estado_pago,
    warranty_days,
    base_service_fee,
    discount_rule_id,
    discount_percentage,
    discount_amount,
    final_service_fee,
    discount_badge_text
  )
  VALUES (
    p_conversation_id,
    v_conv.trabajador_id,
    v_conv.cliente_id,
    v_neto,
    v_precios.precio_final,
    v_precios.comision_app,
    v_detail,
    'precio_cotizado',
    'pendiente_seña',
    v_warranty_days,
    (v_pricing->>'base_service_fee')::numeric,
    (v_pricing->'applied_discount'->>'rule_id')::uuid,
    (v_pricing->'applied_discount'->>'percentage')::numeric,
    coalesce((v_pricing->'applied_discount'->>'amount')::numeric, 0),
    (v_pricing->>'final_service_fee')::numeric,
    v_pricing->'applied_discount'->>'badge_text'
  )
  RETURNING id INTO v_id;

  INSERT INTO public.messages (conversation_id, sender_id, body, type, metadata)
  VALUES (
    p_conversation_id,
    auth.uid(),
    v_detail,
    'quotation',
    jsonb_build_object(
      'contratacion_id', v_id,
      'precio_final', v_precios.precio_final,
      'precio_trabajador', v_neto,
      'service_detail', v_detail,
      'warranty_days', v_warranty_days
    )
  );

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.editar_cotizacion(p_contratacion_id uuid, p_precio_trabajador numeric, p_service_detail text DEFAULT ''::text, p_warranty_days integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_row public.contrataciones%rowtype;
  v_precios record;
  v_detail text;
  v_neto numeric;
  v_warranty_days integer;
  v_pricing jsonb;
BEGIN
  PERFORM public.assert_chat_not_write_locked(
    (SELECT c.conversation_id FROM public.contrataciones c WHERE c.id = p_contratacion_id)
  );

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  SELECT * INTO v_row
  FROM public.contrataciones
  WHERE id = p_contratacion_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cotización inexistente';
  END IF;

  IF v_row.worker_id <> auth.uid() THEN
    RAISE EXCEPTION 'Solo el trabajador puede editar la cotización' USING ERRCODE = '42501';
  END IF;

  IF v_row.estado_trabajo <> 'precio_cotizado' THEN
    RAISE EXCEPTION 'Solo se puede editar un presupuesto pendiente';
  END IF;

  v_detail := coalesce(trim(p_service_detail), '');
  IF v_detail = '' THEN
    RAISE EXCEPTION 'El detalle del servicio es obligatorio';
  END IF;

  IF p_warranty_days IS NULL OR p_warranty_days <= 0 THEN
    v_warranty_days := NULL;
  ELSIF p_warranty_days > 60 THEN
    RAISE EXCEPTION 'Los días de garantía deben ser entre 1 y 60';
  ELSE
    v_warranty_days := p_warranty_days;
  END IF;

  v_neto := ceil(p_precio_trabajador);
  IF v_neto IS NULL OR v_neto <= 0 THEN
    RAISE EXCEPTION 'Monto inválido';
  END IF;

  -- Tarifas y Descuentos: se recalcula con la config y la elegibilidad de hoy.
  v_pricing := public.calculate_service_fee(v_neto, 'SERVICE', v_row.client_id);
  SELECT (v_pricing->>'discounted_total')::numeric AS precio_final,
         (v_pricing->>'final_service_fee')::numeric AS comision_app
    INTO v_precios;

  UPDATE public.contrataciones
  SET
    precio_trabajador = v_neto,
    precio_final = v_precios.precio_final,
    comision_app = v_precios.comision_app,
    service_detail = v_detail,
    warranty_days = v_warranty_days,
    base_service_fee = (v_pricing->>'base_service_fee')::numeric,
    discount_rule_id = (v_pricing->'applied_discount'->>'rule_id')::uuid,
    discount_percentage = (v_pricing->'applied_discount'->>'percentage')::numeric,
    discount_amount = coalesce((v_pricing->'applied_discount'->>'amount')::numeric, 0),
    final_service_fee = (v_pricing->>'final_service_fee')::numeric,
    discount_badge_text = v_pricing->'applied_discount'->>'badge_text'
  WHERE id = p_contratacion_id;

  -- La tarjeta del chat. No es un mensaje nuevo y no nombra el costo de servicio.
  UPDATE public.messages
  SET
    body = v_detail,
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'contratacion_id', p_contratacion_id,
      'precio_final', v_precios.precio_final,
      'precio_trabajador', v_neto,
      'service_detail', v_detail,
      'warranty_days', v_warranty_days
    )
  WHERE conversation_id = v_row.conversation_id
    AND type = 'quotation'
    AND coalesce(metadata->>'kind', '') IS DISTINCT FROM 'material_quote'
    AND (
      metadata->>'contratacion_id' = p_contratacion_id::text
      OR metadata->>'quoteId' = p_contratacion_id::text
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_material_checkout(p_selections jsonb)
 RETURNS TABLE(checkout_id uuid, primary_order_id uuid, service_fee numeric, materials_total numeric, order_ids uuid[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_sel jsonb;
  v_quote_id uuid;
  v_item_ids uuid[];
  v_quote_item_ids uuid[];
  v_include_freight boolean;
  v_quote public.quotes%ROWTYPE;
  v_req public.material_requests%ROWTYPE;
  v_store_total numeric;
  v_materials_only numeric;
  v_grand numeric := 0;
  v_fee numeric := 0;
  v_checkout_id uuid;
  v_order_id uuid;
  v_primary uuid;
  v_order_ids uuid[] := ARRAY[]::uuid[];
  v_request_id uuid;
  v_existing uuid;
  v_i int := 0;
  v_pricing jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF p_selections IS NULL OR jsonb_typeof(p_selections) <> 'array' OR jsonb_array_length(p_selections) < 1 THEN
    RAISE EXCEPTION 'no_selections';
  END IF;

  FOR v_sel IN SELECT value FROM jsonb_array_elements(p_selections)
  LOOP
    v_quote_id := (v_sel->>'quote_id')::uuid;
    PERFORM public.assert_chat_not_write_locked_for_quote(v_quote_id);
    v_quote_item_ids := public._uuid_array_from_json(v_sel->'quote_item_ids');
    v_item_ids := public._uuid_array_from_json(v_sel->'item_ids');
    v_include_freight := public.quote_selection_includes_freight(v_sel);

    IF (v_quote_item_ids IS NULL OR cardinality(v_quote_item_ids) < 1)
       AND (v_item_ids IS NULL OR cardinality(v_item_ids) < 1) THEN
      RAISE EXCEPTION 'no_items_selected';
    END IF;

    SELECT * INTO v_quote FROM public.quotes WHERE id = v_quote_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'quote_not_found'; END IF;
    IF v_quote.status <> 'sent' THEN RAISE EXCEPTION 'quote_not_sent'; END IF;

    SELECT * INTO v_req FROM public.material_requests WHERE id = v_quote.request_id;
    IF v_req.client_id IS DISTINCT FROM v_uid AND v_quote.client_id IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'not_client';
    END IF;
    IF v_req.status = 'completed' THEN RAISE EXCEPTION 'request_completed'; END IF;

    SELECT o.id INTO v_existing FROM public.orders o WHERE o.quote_id = v_quote_id;
    IF v_existing IS NOT NULL THEN RAISE EXCEPTION 'order_already_exists'; END IF;

    IF v_request_id IS NULL THEN
      v_request_id := v_quote.request_id;
    ELSIF v_request_id IS DISTINCT FROM v_quote.request_id THEN
      RAISE EXCEPTION 'mixed_requests';
    END IF;

    IF v_quote_item_ids IS NOT NULL AND cardinality(v_quote_item_ids) > 0 THEN
      IF EXISTS (
        SELECT 1
        FROM public.quote_items qi
        WHERE qi.quote_id = v_quote_id
          AND qi.id = ANY (v_quote_item_ids)
        GROUP BY qi.request_item_id
        HAVING count(*) > 1
      ) THEN
        RAISE EXCEPTION 'multiple_variants_selected';
      END IF;

      SELECT coalesce(sum(qi.unit_price * ri.quantity), 0) INTO v_materials_only
      FROM public.quote_items qi
      JOIN public.request_items ri ON ri.id = qi.request_item_id
      WHERE qi.quote_id = v_quote_id
        AND qi.id = ANY (v_quote_item_ids);
    ELSE
      SELECT coalesce(sum(qi.unit_price * ri.quantity), 0) INTO v_materials_only
      FROM public.quote_items qi
      JOIN public.request_items ri ON ri.id = qi.request_item_id
      WHERE qi.quote_id = v_quote_id
        AND qi.request_item_id = ANY (v_item_ids)
        AND qi.variant_index = 1;
    END IF;

    IF v_materials_only <= 0 THEN
      RAISE EXCEPTION 'materials_required';
    END IF;

    v_store_total := v_materials_only;
    IF v_include_freight AND v_quote.freight_type = 'cost' AND coalesce(v_quote.freight_cost, 0) > 0 THEN
      v_store_total := v_store_total + coalesce(v_quote.freight_cost, 0);
    END IF;

    v_grand := v_grand + v_store_total;
  END LOOP;

  v_grand := public.ceil_money(v_grand);
  -- Tarifas y Descuentos: costo de servicio desde la config + descuento del cliente.
  v_pricing := public.calculate_service_fee(v_grand, 'MATERIALS', v_uid);
  v_fee := (v_pricing->>'final_service_fee')::numeric;
  IF v_fee < 1 AND v_grand > 0 THEN
    v_fee := 1;
  END IF;

  INSERT INTO public.material_checkouts (
    client_id, request_id, service_fee, materials_total, status,
    base_service_fee, discount_rule_id, discount_percentage, discount_amount,
    final_service_fee, discount_badge_text
  ) VALUES (
    v_uid, v_request_id, v_fee, v_grand, 'pending',
    (v_pricing->>'base_service_fee')::numeric,
    (v_pricing->'applied_discount'->>'rule_id')::uuid,
    (v_pricing->'applied_discount'->>'percentage')::numeric,
    coalesce((v_pricing->'applied_discount'->>'amount')::numeric, 0),
    v_fee,
    v_pricing->'applied_discount'->>'badge_text'
  )
  RETURNING id INTO v_checkout_id;

  FOR v_sel IN SELECT value FROM jsonb_array_elements(p_selections)
  LOOP
    v_i := v_i + 1;
    v_quote_id := (v_sel->>'quote_id')::uuid;
    v_quote_item_ids := public._uuid_array_from_json(v_sel->'quote_item_ids');
    v_item_ids := public._uuid_array_from_json(v_sel->'item_ids');
    v_include_freight := public.quote_selection_includes_freight(v_sel);

    SELECT * INTO v_quote FROM public.quotes WHERE id = v_quote_id FOR UPDATE;
    SELECT * INTO v_req FROM public.material_requests WHERE id = v_quote.request_id;

    IF v_quote_item_ids IS NOT NULL AND cardinality(v_quote_item_ids) > 0 THEN
      IF EXISTS (
        SELECT 1
        FROM public.quote_items qi
        WHERE qi.quote_id = v_quote_id
          AND qi.id = ANY (v_quote_item_ids)
        GROUP BY qi.request_item_id
        HAVING count(*) > 1
      ) THEN
        RAISE EXCEPTION 'multiple_variants_selected';
      END IF;

      UPDATE public.quote_items
      SET client_decision = CASE
        WHEN id = ANY (v_quote_item_ids) THEN 'accepted'
        ELSE 'rejected'
      END
      WHERE quote_id = v_quote_id;

      SELECT coalesce(sum(qi.unit_price * ri.quantity), 0) INTO v_store_total
      FROM public.quote_items qi
      JOIN public.request_items ri ON ri.id = qi.request_item_id
      WHERE qi.quote_id = v_quote_id
        AND qi.id = ANY (v_quote_item_ids);
    ELSE
      UPDATE public.quote_items
      SET client_decision = CASE
        WHEN request_item_id = ANY (v_item_ids) AND variant_index = 1 THEN 'accepted'
        ELSE 'rejected'
      END
      WHERE quote_id = v_quote_id;

      SELECT coalesce(sum(qi.unit_price * ri.quantity), 0) INTO v_store_total
      FROM public.quote_items qi
      JOIN public.request_items ri ON ri.id = qi.request_item_id
      WHERE qi.quote_id = v_quote_id
        AND qi.client_decision = 'accepted';
    END IF;

    IF v_store_total <= 0 THEN
      RAISE EXCEPTION 'materials_required';
    END IF;

    IF v_include_freight AND v_quote.freight_type = 'cost' AND coalesce(v_quote.freight_cost, 0) > 0 THEN
      v_store_total := v_store_total + coalesce(v_quote.freight_cost, 0);
    ELSE
      v_include_freight := false;
    END IF;

    v_store_total := public.ceil_money(v_store_total);

    INSERT INTO public.orders (
      quote_id,
      order_code,
      status,
      client_id,
      accepted_total,
      deposit_amount,
      deposit_status,
      payment_group_id,
      include_freight
    ) VALUES (
      v_quote_id,
      '',
      'pending_deposit',
      v_uid,
      v_store_total,
      v_fee,
      'pending',
      v_checkout_id,
      v_include_freight
    )
    RETURNING id INTO v_order_id;

    v_order_ids := array_append(v_order_ids, v_order_id);
    IF v_primary IS NULL THEN
      v_primary := v_order_id;
    END IF;
  END LOOP;

  UPDATE public.material_checkouts
  SET primary_order_id = v_primary, updated_at = now()
  WHERE id = v_checkout_id;

  checkout_id := v_checkout_id;
  primary_order_id := v_primary;
  service_fee := v_fee;
  materials_total := v_grand;
  order_ids := v_order_ids;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.accept_material_quote(p_quote_id uuid, p_accepted_item_ids uuid[], p_include_freight boolean DEFAULT true)
 RETURNS TABLE(order_id uuid, deposit_amount numeric, accepted_total numeric, order_status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_quote public.quotes%ROWTYPE;
  v_req public.material_requests%ROWTYPE;
  v_total numeric;
  v_fee numeric;
  v_order_id uuid;
  v_existing uuid;
  v_pricing jsonb;
BEGIN
  PERFORM public.assert_chat_not_write_locked_for_quote(p_quote_id);
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF p_accepted_item_ids IS NULL OR cardinality(p_accepted_item_ids) < 1 THEN
    RAISE EXCEPTION 'no_items_selected';
  END IF;

  SELECT * INTO v_quote FROM public.quotes WHERE id = p_quote_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'quote_not_found';
  END IF;
  IF v_quote.status <> 'sent' THEN
    RAISE EXCEPTION 'quote_not_sent';
  END IF;

  SELECT * INTO v_req FROM public.material_requests WHERE id = v_quote.request_id;
  IF v_req.client_id IS DISTINCT FROM v_uid AND v_quote.client_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not_client';
  END IF;
  IF v_req.status = 'completed' THEN
    RAISE EXCEPTION 'request_completed';
  END IF;

  SELECT o.id INTO v_existing FROM public.orders o WHERE o.quote_id = p_quote_id;
  IF v_existing IS NOT NULL THEN
    RAISE EXCEPTION 'order_already_exists';
  END IF;

  -- quote_items.id gana. El request_item_id legado acepta solo la variante 1
  -- y solo si esa marca no vino identificada por id.
  UPDATE public.quote_items qi
  SET client_decision = CASE
    WHEN qi.id = ANY (p_accepted_item_ids) THEN 'accepted'
    WHEN qi.request_item_id = ANY (p_accepted_item_ids)
      AND qi.variant_index = 1
      AND NOT EXISTS (
        SELECT 1
        FROM public.quote_items chosen
        WHERE chosen.quote_id = qi.quote_id
          AND chosen.request_item_id = qi.request_item_id
          AND chosen.id = ANY (p_accepted_item_ids)
      )
    THEN 'accepted'
    ELSE 'rejected'
  END
  WHERE qi.quote_id = p_quote_id;

  IF EXISTS (
    SELECT 1
    FROM public.quote_items qi
    WHERE qi.quote_id = p_quote_id
      AND qi.client_decision = 'accepted'
    GROUP BY qi.request_item_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'multiple_variants_selected';
  END IF;

  SELECT coalesce(sum(qi.unit_price * ri.quantity), 0) INTO v_total
  FROM public.quote_items qi
  JOIN public.request_items ri ON ri.id = qi.request_item_id
  WHERE qi.quote_id = p_quote_id
    AND qi.client_decision = 'accepted';

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'accepted_total_zero';
  END IF;

  IF p_include_freight AND v_quote.freight_type = 'cost' THEN
    v_total := v_total + coalesce(v_quote.freight_cost, 0);
  END IF;

  v_total := public.ceil_money(v_total);
  -- Tarifas y Descuentos (camino legado sin checkout).
  v_pricing := public.calculate_service_fee(v_total, 'MATERIALS', v_uid);
  v_fee := (v_pricing->>'final_service_fee')::numeric;
  IF v_fee < 1 AND v_total > 0 THEN
    v_fee := 1;
  END IF;

  INSERT INTO public.orders (
    quote_id,
    order_code,
    status,
    client_id,
    accepted_total,
    deposit_amount,
    deposit_status,
    include_freight,
    base_service_fee,
    discount_rule_id,
    discount_percentage,
    discount_amount,
    discount_badge_text
  ) VALUES (
    p_quote_id,
    '',
    'pending_deposit',
    v_uid,
    v_total,
    v_fee,
    'pending',
    p_include_freight AND v_quote.freight_type = 'cost' AND coalesce(v_quote.freight_cost, 0) > 0,
    (v_pricing->>'base_service_fee')::numeric,
    (v_pricing->'applied_discount'->>'rule_id')::uuid,
    (v_pricing->'applied_discount'->>'percentage')::numeric,
    coalesce((v_pricing->'applied_discount'->>'amount')::numeric, 0),
    v_pricing->'applied_discount'->>'badge_text'
  )
  RETURNING id INTO v_order_id;

  order_id := v_order_id;
  deposit_amount := v_fee;
  accepted_total := v_total;
  order_status := 'pending_deposit';
  RETURN NEXT;
END;
$function$;

-- ---------------------------------------------------------------------
-- 7) Revalidación antes de cobrar (una sola vez real aunque haya 2 presupuestos abiertos)
--    Solo QUITA un descuento de una-vez ya canjeado en otra transacción. Si la regla
--    simplemente se desactivó o venció, se respeta el precio cotizado.
-- ---------------------------------------------------------------------
create or replace function public.pricing_revalidate_before_payment(
  p_contratacion_id uuid default null, p_order_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_c     public.contrataciones;
  v_chk   public.material_checkouts;
  v_rule  public.discount_rules;
  v_base  numeric;
  v_group uuid;
begin
  if num_nonnulls(p_contratacion_id, p_order_id) <> 1 then
    raise exception 'parámetros inválidos';
  end if;

  if p_contratacion_id is not null then
    select * into v_c from public.contrataciones where id = p_contratacion_id for update;
    if not found or v_c.discount_rule_id is null or v_c.estado_pago <> 'pendiente_seña'
       or v_c.estado_trabajo <> 'aceptado' then
      return jsonb_build_object('changed', false);
    end if;
    select * into v_rule from public.discount_rules where id = v_c.discount_rule_id;
    if public.pricing_rule_eligible(v_rule, 'SERVICE', v_c.client_id, now(), true) then
      return jsonb_build_object('changed', false);
    end if;
    v_base := coalesce(v_c.base_service_fee, public.calc_yachanga_service_fee(v_c.precio_trabajador));
    update public.contrataciones
       set comision_app = v_base, final_service_fee = v_base, precio_final = precio_trabajador + v_base,
           discount_rule_id = null, discount_percentage = null, discount_amount = 0,
           discount_badge_text = null
     where id = v_c.id;
    update public.messages
       set metadata = metadata || jsonb_build_object('precio_final', v_c.precio_trabajador + v_base)
     where conversation_id = v_c.conversation_id and type = 'quotation'
       and metadata->>'contratacion_id' = v_c.id::text;
    begin
      perform public._chat_insert_system_event(
        v_c.conversation_id, v_c.client_id,
        'El descuento de lanzamiento ya se usó en otro servicio. El costo de servicio queda en $'
          || regexp_replace(trunc(v_base)::bigint::text, '(\d)(?=(\d{3})+$)', '\1.', 'g') || '.',
        jsonb_build_object('event', 'descuento_ya_usado', 'contratacion_id', v_c.id, 'audience', 'cliente'));
    exception when others then
      null;  -- el aviso no puede frenar el cobro
    end;
    return jsonb_build_object('changed', true, 'final_service_fee', v_base);
  end if;

  select coalesce(o.payment_group_id, o.id) into v_group from public.orders o where o.id = p_order_id;
  select * into v_chk from public.material_checkouts where id = v_group for update;
  if not found or v_chk.discount_rule_id is null or v_chk.status <> 'pending' then
    return jsonb_build_object('changed', false);
  end if;
  select * into v_rule from public.discount_rules where id = v_chk.discount_rule_id;
  if public.pricing_rule_eligible(v_rule, 'MATERIALS', v_chk.client_id, now(), true) then
    return jsonb_build_object('changed', false);
  end if;
  v_base := v_chk.base_service_fee;
  update public.material_checkouts
     set service_fee = v_base, final_service_fee = v_base, discount_rule_id = null,
         discount_percentage = null, discount_amount = 0, discount_badge_text = null, updated_at = now()
   where id = v_chk.id;
  update public.orders set deposit_amount = v_base
   where payment_group_id = v_chk.id and deposit_status = 'pending';
  return jsonb_build_object('changed', true, 'final_service_fee', v_base);
end;
$$;

-- La app la llama antes de abrir Mercado Pago o pagar con crédito. Solo el cliente.
create or replace function public.revalidar_precio_antes_de_pagar(
  p_contratacion_id uuid default null, p_order_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_contratacion_id is not null then
    select client_id into v_owner from public.contrataciones where id = p_contratacion_id;
  else
    select client_id into v_owner from public.orders where id = p_order_id;
  end if;
  if v_owner is distinct from auth.uid() then raise exception 'forbidden'; end if;
  return public.pricing_revalidate_before_payment(p_contratacion_id, p_order_id);
end;
$$;

CREATE OR REPLACE FUNCTION public."aplicar_seña_con_credito"(p_contratacion_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_row public.contrataciones%rowtype;
  v_saldo numeric;
  v_monto numeric;
  v_pagado numeric;
BEGIN
  PERFORM public.assert_chat_not_write_locked_for_job(p_contratacion_id);
  v_row := public._assert_contratacion_participante(p_contratacion_id);

  IF v_row.client_id <> auth.uid() THEN
    RAISE EXCEPTION 'Solo el cliente puede pagar la seña';
  END IF;

  -- Tarifas y Descuentos: un descuento de una sola vez ya usado en otro servicio no se cobra dos veces.
  IF (public.pricing_revalidate_before_payment(p_contratacion_id, NULL)->>'changed')::boolean THEN
    SELECT * INTO v_row FROM public.contrataciones WHERE id = p_contratacion_id;
  END IF;

  IF v_row.estado_trabajo NOT IN ('aceptado', 'en_curso', 'pendiente_pago_diferencia') THEN
    RAISE EXCEPTION 'Estado inválido para pagar seña';
  END IF;

  IF v_row.estado_pago <> 'pendiente_seña' THEN
    RAISE EXCEPTION 'La seña ya fue registrada';
  END IF;

  -- Seña inicial o diferencia por recotización (solo el delta de comisión).
  v_monto := v_row.comision_app;
  IF v_row.estado_trabajo = 'en_curso' THEN
    SELECT coalesce(sum(monto), 0) INTO v_pagado
    FROM public.transacciones_pago
    WHERE contratacion_id = p_contratacion_id
      AND estado_mp = 'approved'
      AND tipo_pago IN ('seña_inicial', 'diferencia_seña');

    v_monto := greatest(round(v_row.comision_app - v_pagado, 2), 0);
  END IF;

  IF v_monto = 0 THEN
    UPDATE public.contrataciones
    SET
      estado_pago = 'seña_pagada',
      seña_pagada_at = coalesce(seña_pagada_at, now()),
      verification_pin = coalesce(verification_pin, public.generar_pin_verificacion())
    WHERE id = p_contratacion_id;
    RETURN;
  END IF;

  SELECT saldo_credito INTO v_saldo
  FROM public.profiles
  WHERE id = auth.uid()
  FOR UPDATE;

  IF coalesce(v_saldo, 0) < v_monto THEN
    RAISE EXCEPTION 'Crédito insuficiente';
  END IF;

  UPDATE public.profiles
  SET saldo_credito = saldo_credito - v_monto
  WHERE id = auth.uid();

  UPDATE public.contrataciones
  SET
    estado_pago = 'seña_pagada',
    seña_pagada_at = now(),
    verification_pin = public.generar_pin_verificacion(),
    pin_intentos_fallidos = 0,
    pin_bloqueado_hasta = NULL
  WHERE id = p_contratacion_id;
END;
$function$;

-- ---------------------------------------------------------------------
-- 8) Registro del canje cuando el costo de servicio queda PAGO (cubre MP, crédito y offline)
-- ---------------------------------------------------------------------
create or replace function public.pricing_record_redemption()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'contrataciones' then
    if new.discount_rule_id is not null and new.discount_amount > 0
       and old.estado_pago = 'pendiente_seña'
       and new.estado_pago in ('seña_pagada', 'totalmente_pagado') then
      insert into public.discount_redemptions
        (rule_id, client_id, transaction_type, contratacion_id, discount_amount)
      values (new.discount_rule_id, new.client_id, 'SERVICE', new.id, new.discount_amount)
      on conflict do nothing;
    end if;
  elsif tg_table_name = 'material_checkouts' then
    if new.discount_rule_id is not null and new.discount_amount > 0
       and old.status is distinct from 'paid' and new.status = 'paid' then
      insert into public.discount_redemptions
        (rule_id, client_id, transaction_type, material_checkout_id, discount_amount)
      values (new.discount_rule_id, new.client_id, 'MATERIALS', new.id, new.discount_amount)
      on conflict do nothing;
    end if;
  elsif tg_table_name = 'orders' then
    if new.payment_group_id is null and new.discount_rule_id is not null and new.discount_amount > 0
       and old.deposit_status = 'pending' and new.deposit_status in ('paid', 'waived') then
      insert into public.discount_redemptions
        (rule_id, client_id, transaction_type, order_id, discount_amount)
      values (new.discount_rule_id, new.client_id, 'MATERIALS', new.id, new.discount_amount)
      on conflict do nothing;
    end if;
  end if;
  return null;
end;
$$;

create trigger trg_pricing_redemption_contrataciones
  after update of estado_pago on public.contrataciones
  for each row execute function public.pricing_record_redemption();
create trigger trg_pricing_redemption_material_checkouts
  after update of status on public.material_checkouts
  for each row execute function public.pricing_record_redemption();
create trigger trg_pricing_redemption_orders
  after update of deposit_status on public.orders
  for each row execute function public.pricing_record_redemption();

-- ---------------------------------------------------------------------
-- 9) RPC de lectura para el CLIENTE (nunca para el profesional)
-- ---------------------------------------------------------------------
create or replace function public.get_my_fee_preview(p_amount numeric, p_type text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_r jsonb;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  v_r := public.calculate_service_fee(p_amount, p_type, v_uid);
  return v_r - 'config_updated_at' - 'provider_amount'
             || jsonb_build_object('applied_discount',
                  case when v_r->'applied_discount' = 'null'::jsonb then null
                       else (v_r->'applied_discount') - 'rule_id' - 'name' end);
end;
$$;

create or replace function public.get_quote_pricing(p_contratacion_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_c public.contrataciones;
begin
  select * into v_c from public.contrataciones where id = p_contratacion_id;
  if not found or v_c.client_id is distinct from auth.uid() then
    raise exception 'forbidden';
  end if;
  return jsonb_build_object(
    'provider_amount',   v_c.precio_trabajador,
    'base_service_fee',  coalesce(v_c.base_service_fee, v_c.comision_app),
    'final_service_fee', v_c.comision_app,
    'original_total',    v_c.precio_trabajador + coalesce(v_c.base_service_fee, v_c.comision_app),
    'discounted_total',  v_c.precio_final,
    'discount', case when v_c.discount_amount > 0 then jsonb_build_object(
                  'percentage', v_c.discount_percentage, 'amount', v_c.discount_amount,
                  'badge_text', v_c.discount_badge_text) else null end
  );
end;
$$;

create or replace function public.get_material_checkout_pricing(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_o   public.orders;
  v_chk public.material_checkouts;
begin
  select * into v_o from public.orders where id = p_order_id;
  if not found or v_o.client_id is distinct from auth.uid() then
    raise exception 'forbidden';
  end if;
  select * into v_chk from public.material_checkouts where id = v_o.payment_group_id;
  if found then
    return jsonb_build_object(
      'provider_amount',   v_chk.materials_total,
      'base_service_fee',  coalesce(v_chk.base_service_fee, v_chk.service_fee),
      'final_service_fee', v_chk.service_fee,
      'original_total',    v_chk.materials_total + coalesce(v_chk.base_service_fee, v_chk.service_fee),
      'discounted_total',  v_chk.materials_total + v_chk.service_fee,
      'discount', case when v_chk.discount_amount > 0 then jsonb_build_object(
                    'percentage', v_chk.discount_percentage, 'amount', v_chk.discount_amount,
                    'badge_text', v_chk.discount_badge_text) else null end);
  end if;
  return jsonb_build_object(
    'provider_amount',   v_o.accepted_total,
    'base_service_fee',  coalesce(v_o.base_service_fee, v_o.deposit_amount),
    'final_service_fee', v_o.deposit_amount,
    'original_total',    v_o.accepted_total + coalesce(v_o.base_service_fee, v_o.deposit_amount),
    'discounted_total',  v_o.accepted_total + v_o.deposit_amount,
    'discount', case when v_o.discount_amount > 0 then jsonb_build_object(
                  'percentage', v_o.discount_percentage, 'amount', v_o.discount_amount,
                  'badge_text', v_o.discount_badge_text) else null end);
end;
$$;

-- ---------------------------------------------------------------------
-- 10) RPC del ADMIN (todas exigen _admin_require(); escritura solo admin)
-- ---------------------------------------------------------------------
create or replace function public.admin_get_pricing_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public._admin_require();
  return jsonb_build_object(
    'fee_configs', (select coalesce(jsonb_agg(public.pricing_config_json(c.type)
                      || jsonb_build_object('updated_by', c.updated_by) order by c.type), '[]')
                      from public.fee_configs c),
    'discount_rules', (select coalesce(jsonb_agg(to_jsonb(r)
                      || jsonb_build_object('redemptions',
                           (select count(*) from public.discount_redemptions d where d.rule_id = r.id))
                      order by r.priority, r.created_at), '[]')
                      from public.discount_rules r)
  );
end;
$$;

create or replace function public.admin_save_fee_config(
  p_type text, p_min_fee numeric, p_max_fee numeric, p_calculation_mode text,
  p_tiers jsonb, p_expected_updated_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := public._admin_require();
  v_old   public.fee_configs;
begin
  select * into v_old from public.fee_configs where type = p_type for update;
  if not found then raise exception 'Tipo de tarifa inexistente.'; end if;
  if p_expected_updated_at is distinct from v_old.updated_at then
    raise exception 'Otro admin cambió esta tarifa. Recargá antes de guardar.';
  end if;
  if p_min_fee is null or p_min_fee < 0 then raise exception 'El mínimo no puede ser negativo.'; end if;
  if p_max_fee is null or p_max_fee < p_min_fee then raise exception 'El tope tiene que ser mayor o igual al mínimo.'; end if;
  if p_calculation_mode not in ('BRACKET_FLAT', 'PROGRESSIVE') then raise exception 'Modo de cálculo inválido.'; end if;
  if not public.fee_tiers_valid(p_tiers) then
    raise exception 'Tramos inválidos: límites crecientes, %% entre 0 y 100 y el último tramo sin límite.';
  end if;

  update public.fee_configs
     set min_fee = p_min_fee, max_fee = p_max_fee, calculation_mode = p_calculation_mode,
         tiers = p_tiers, updated_at = now(), updated_by = v_admin
   where type = p_type;

  insert into public.pricing_audit_log (entity, entity_key, old_value, new_value, changed_by)
  values ('fee_config', p_type, to_jsonb(v_old), public.pricing_config_json(p_type), v_admin);

  return public.admin_get_pricing_settings();
end;
$$;

create or replace function public.admin_upsert_discount_rule(p_id uuid, p_rule jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := public._admin_require();
  v_old   public.discount_rules;
  v_id    uuid;
begin
  if p_id is null then
    insert into public.discount_rules
      (name, badge_text, applies_to, trigger_type, count_scope, trigger_value,
       discount_percentage, max_discount_amount, is_active, priority,
       valid_from, valid_until, count_from, created_by, updated_by)
    values
      (btrim(p_rule->>'name'), btrim(p_rule->>'badge_text'), p_rule->>'applies_to',
       p_rule->>'trigger_type', coalesce(p_rule->>'count_scope', 'COMBINED'),
       nullif(p_rule->>'trigger_value', '')::int,
       (p_rule->>'discount_percentage')::numeric,
       nullif(p_rule->>'max_discount_amount', '')::numeric,
       coalesce((p_rule->>'is_active')::boolean, false),
       coalesce(nullif(p_rule->>'priority', '')::int, 100),
       nullif(p_rule->>'valid_from', '')::timestamptz,
       nullif(p_rule->>'valid_until', '')::timestamptz,
       nullif(p_rule->>'count_from', '')::timestamptz,
       v_admin, v_admin)
    returning id into v_id;
  else
    select * into v_old from public.discount_rules where id = p_id for update;
    if not found then raise exception 'Regla inexistente.'; end if;
    -- Una regla ya canjeada no cambia de disparador/alcance (el historial perdería sentido):
    if exists (select 1 from public.discount_redemptions d where d.rule_id = p_id)
       and (p_rule->>'trigger_type' is distinct from v_old.trigger_type
            or coalesce(p_rule->>'count_scope', 'COMBINED') is distinct from v_old.count_scope
            or p_rule->>'applies_to' is distinct from v_old.applies_to) then
      raise exception 'Esta regla ya se usó: no se puede cambiar disparador, alcance ni tipo. Creá una nueva.';
    end if;
    update public.discount_rules set
      name = btrim(p_rule->>'name'), badge_text = btrim(p_rule->>'badge_text'),
      applies_to = p_rule->>'applies_to', trigger_type = p_rule->>'trigger_type',
      count_scope = coalesce(p_rule->>'count_scope', 'COMBINED'),
      trigger_value = nullif(p_rule->>'trigger_value', '')::int,
      discount_percentage = (p_rule->>'discount_percentage')::numeric,
      max_discount_amount = nullif(p_rule->>'max_discount_amount', '')::numeric,
      is_active = coalesce((p_rule->>'is_active')::boolean, false),
      priority = coalesce(nullif(p_rule->>'priority', '')::int, 100),
      valid_from = nullif(p_rule->>'valid_from', '')::timestamptz,
      valid_until = nullif(p_rule->>'valid_until', '')::timestamptz,
      count_from = nullif(p_rule->>'count_from', '')::timestamptz,
      updated_at = now(), updated_by = v_admin
    where id = p_id;
    v_id := p_id;
  end if;

  insert into public.pricing_audit_log (entity, entity_key, old_value, new_value, changed_by)
  select 'discount_rule', v_id::text,
         case when v_old.id is null then null else to_jsonb(v_old) end, to_jsonb(r), v_admin
    from public.discount_rules r where r.id = v_id;

  return public.admin_get_pricing_settings();
end;
$$;

create or replace function public.admin_set_discount_rule_active(p_id uuid, p_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := public._admin_require();
  v_old   public.discount_rules;
begin
  select * into v_old from public.discount_rules where id = p_id for update;
  if not found then raise exception 'Regla inexistente.'; end if;
  update public.discount_rules
     set is_active = coalesce(p_active, false), updated_at = now(), updated_by = v_admin
   where id = p_id;
  insert into public.pricing_audit_log (entity, entity_key, old_value, new_value, changed_by)
  select 'discount_rule', p_id::text, to_jsonb(v_old), to_jsonb(r), v_admin
    from public.discount_rules r where r.id = p_id;
  return public.admin_get_pricing_settings();
end;
$$;

-- Simulador en vivo: calcula con la config EN BORRADOR (sin guardar) y con una regla opcional.
create or replace function public.admin_simulate_fee(
  p_amount numeric, p_cfg jsonb, p_discount_percentage numeric default null,
  p_max_discount_amount numeric default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_base numeric;
  v_desc numeric := 0;
begin
  perform public._admin_require();
  v_base := public.pricing_fee_from_config(ceil(p_amount), p_cfg);
  if p_discount_percentage is not null then
    v_desc := public.pricing_discount_amount(v_base, p_discount_percentage, p_max_discount_amount);
  end if;
  return jsonb_build_object(
    'amount', ceil(p_amount), 'base_service_fee', v_base, 'discount_amount', v_desc,
    'final_service_fee', v_base - v_desc,
    'original_total', ceil(p_amount) + v_base, 'discounted_total', ceil(p_amount) + v_base - v_desc,
    'effective_rate_percent', case when p_amount > 0 then round(v_base * 100 / ceil(p_amount), 2) end);
end;
$$;

-- ---------------------------------------------------------------------
-- 11) Permisos. Supabase da EXECUTE a anon por defecto en funciones nuevas: se revoca SIEMPRE.
-- ---------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.fee_tiers_valid(jsonb)',
    'public.pricing_fee_from_config(numeric, jsonb)',
    'public.pricing_config_json(text)',
    'public.pricing_client_paid_count(uuid, text, timestamptz)',
    'public.revalidar_precio_antes_de_pagar(uuid, uuid)',
    'public.pricing_rule_matches(text, integer, integer)',
    'public.pricing_rule_eligible(public.discount_rules, text, uuid, timestamptz, boolean)',
    'public.pricing_discount_amount(numeric, numeric, numeric)',
    'public.calculate_service_fee(numeric, text, uuid, timestamptz)',
    'public.pricing_revalidate_before_payment(uuid, uuid)',
    'public.pricing_record_redemption()',
    'public.get_my_fee_preview(numeric, text)',
    'public.get_quote_pricing(uuid)',
    'public.get_material_checkout_pricing(uuid)',
    'public.admin_get_pricing_settings()',
    'public.admin_save_fee_config(text, numeric, numeric, text, jsonb, timestamptz)',
    'public.admin_upsert_discount_rule(uuid, jsonb)',
    'public.admin_set_discount_rule_active(uuid, boolean)',
    'public.admin_simulate_fee(numeric, jsonb, numeric, numeric)',
    -- existentes: hoy anon/PUBLIC tienen EXECUTE en dos de ellas -> se corrige
    'public.calc_yachanga_service_fee(numeric)',
    'public.calculate_material_service_fee(numeric)',
    'public.calc_precios_contratacion(numeric)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- authenticated solo en las RPC pensadas para la app/admin (cada una valida auth.uid / admin):
grant execute on function public.get_my_fee_preview(numeric, text)            to authenticated;
grant execute on function public.revalidar_precio_antes_de_pagar(uuid, uuid)  to authenticated;
grant execute on function public.get_quote_pricing(uuid)                      to authenticated;
grant execute on function public.get_material_checkout_pricing(uuid)          to authenticated;
grant execute on function public.admin_get_pricing_settings()                 to authenticated;
grant execute on function public.admin_save_fee_config(text, numeric, numeric, text, jsonb, timestamptz) to authenticated;
grant execute on function public.admin_upsert_discount_rule(uuid, jsonb)      to authenticated;
grant execute on function public.admin_set_discount_rule_active(uuid, boolean) to authenticated;
grant execute on function public.admin_simulate_fee(numeric, jsonb, numeric, numeric) to authenticated;
-- La app usa calc_precios_contratacion como fallback de display (contratacionesSupabase.ts):
grant execute on function public.calc_precios_contratacion(numeric)           to authenticated;
-- calc_precios_contratacion es INVOKER y llama a calc_yachanga_service_fee: authenticated lo necesita.
-- Ambas leen solo la config pública de tarifas (sin datos de usuarios).
grant execute on function public.calc_yachanga_service_fee(numeric)           to authenticated;
grant execute on function public.calculate_material_service_fee(numeric)      to authenticated;

