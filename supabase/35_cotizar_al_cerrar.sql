-- =====================================================================
--  TaListo!  ·  35  ·  Pedir cotización al cerrar un ticket
--  Al cerrar un trabajo, el técnico puede dejar una recomendación para
--  cotizar a futuro (ej. "cambiar la fuente de 12V 8A"). Le llega como
--  aviso al vendedor de ese cliente, con lo que hizo el técnico, y queda en
--  Presupuestos → Pedidos de cotización para armar el presupuesto.
--    · el pedido puede ser solo texto (sin renglones)
--    · guarda la resolución del técnico
--    · cada cliente puede tener su vendedor; si no tiene, le llega a todos
--      los que hacen presupuestos
--  Se puede correr más de una vez.
-- =====================================================================

do $$
begin
  if to_regclass('public.cotizaciones_pedidas') is null or to_regprocedure('public._avisar(uuid[], uuid, text, text, text, text, jsonb)') is null then
    raise exception 'Primero corré los SQL anteriores (11 al 34)';
  end if;
end $$;

-- 1. Pedido de solo texto y con la resolución del técnico
alter table public.cotizaciones_pedidas drop constraint if exists cotizaciones_pedidas_items_check;
alter table public.cotizaciones_pedidas add constraint cotizaciones_pedidas_items_check
  check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 100);
alter table public.cotizaciones_pedidas add column if not exists resolucion text;
alter table public.cotizaciones_pedidas drop constraint if exists cotizaciones_pedidas_resolucion_check;
alter table public.cotizaciones_pedidas add constraint cotizaciones_pedidas_resolucion_check
  check (resolucion is null or length(resolucion) <= 2000);

-- 2. Vendedor de cada cliente
alter table public.clientes add column if not exists vendedor_id uuid references public.perfiles(id) on delete set null;

-- Quienes pueden ser vendedores: la cuenta principal y el equipo con Presupuestos
create or replace function public.vendedores_de(p_cuenta uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public.puede(p_cuenta, array['clientes', 'presupuestos', 'tickets_asignar', 'agenda']) then
    raise exception 'No tenés permiso para ver el equipo';
  end if;
  return coalesce((
    select json_agg(json_build_object('usuario_id', x, 'nombre', public._nombre_de(x), 'principal', x = p_cuenta)
                    order by x <> p_cuenta, public._nombre_de(x))
      from public._con_permiso(p_cuenta, array['presupuestos']) x
  ), '[]'::json);
end $$;

-- El vendedor tiene que ser alguien que haga presupuestos en esa cuenta
create or replace function public._vendedor_valido()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.vendedor_id is not distinct from old.vendedor_id then return new; end if;
  if new.vendedor_id is not null
     and new.vendedor_id not in (select public._con_permiso(new.profesional_id, array['presupuestos'])) then
    raise exception 'Esa persona no hace presupuestos en esta cuenta';
  end if;
  return new;
end $$;
drop trigger if exists talisto_vendedor_valido on public.clientes;
create trigger talisto_vendedor_valido before insert or update of vendedor_id on public.clientes
  for each row execute function public._vendedor_valido();

-- 3. Pedir cotización: con renglones o solo con el texto, y con lo que hizo el técnico
create or replace function public.pedir_cotizacion(p_cuenta uuid, p_tipo text, p_trabajo uuid, p_items jsonb, p_nota text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); asig uuid; cli uuid; res text; vend uuid; it jsonb; limpios jsonb := '[]'::jsonb; cant numeric;
  num int; nuevo uuid; titulo text; quien text; destinatarios uuid[]; nota text; que text;
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  if p_tipo = 'ticket' then
    select o.asignado_a, o.empresa_id, o.realizado into asig, cli, res from public.ordenes o where o.id = p_trabajo and o.profesional_id = p_cuenta;
    if not found then raise exception 'Ese ticket no es de esta cuenta'; end if;
  elsif p_tipo = 'turno' then
    select t.asignado_a, t.cliente_id, t.resolucion into asig, cli, res from public.turnos t where t.id = p_trabajo and t.profesional_id = p_cuenta;
    if not found then raise exception 'Ese trabajo no es de esta cuenta'; end if;
  else
    raise exception 'Tipo de trabajo no válido';
  end if;
  if not (asig = uid and public._es_del_equipo(p_cuenta, uid))
     and not public.puede(p_cuenta, array['tickets_asignar', 'agenda', 'presupuestos']) then
    raise exception 'Ese trabajo no está asignado a vos';
  end if;
  nota := nullif(left(trim(coalesce(p_nota, '')), 1000), '');
  if p_items is null or jsonb_typeof(p_items) <> 'array' then p_items := '[]'::jsonb; end if;
  if jsonb_array_length(p_items) = 0 and nota is null then
    raise exception 'Contá qué hay que cotizar';
  end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'Demasiados renglones'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    if coalesce(it ->> 'tipo', '') not in ('material', 'tarea') then raise exception 'Renglón no válido'; end if;
    if length(trim(coalesce(it ->> 'descripcion', ''))) = 0 then raise exception 'Cada renglón lleva qué es'; end if;
    cant := coalesce(public.numero_o_null(it ->> 'cantidad'), 1);
    if cant <= 0 or cant > 1000000 then raise exception 'Revisá la cantidad de %', it ->> 'descripcion'; end if;
    limpios := limpios || jsonb_build_array(jsonb_build_object(
      'tipo', it ->> 'tipo', 'descripcion', left(trim(it ->> 'descripcion'), 200), 'cantidad', cant,
      'unidad', left(coalesce(nullif(trim(it ->> 'unidad'), ''), case when it ->> 'tipo' = 'tarea' then 'tarea' else 'u' end), 12)));
  end loop;
  perform pg_advisory_xact_lock(hashtext('cotizacion' || p_cuenta::text));
  select coalesce(max(numero), 0) + 1 into num from public.cotizaciones_pedidas where profesional_id = p_cuenta;
  titulo := public._titulo_trabajo(p_tipo, p_trabajo);
  quien := public._nombre_de(uid);
  res := nullif(left(trim(coalesce(res, '')), 2000), '');
  insert into public.cotizaciones_pedidas (profesional_id, numero, orden_id, turno_id, cliente_id, titulo, direccion, items, nota,
                                           resolucion, creado_por, creado_por_nombre)
  values (p_cuenta, num, case when p_tipo = 'ticket' then p_trabajo end, case when p_tipo = 'turno' then p_trabajo end, cli,
          titulo, public._lugar_trabajo(p_tipo, p_trabajo), limpios, nota, res, uid, quien)
  returning id into nuevo;

  -- al vendedor del cliente; si no tiene (o ya no hace presupuestos), a todos los que hacen presupuestos
  select c.vendedor_id into vend from public.clientes c where c.id = cli;
  if vend is not null and vend in (select public._con_permiso(p_cuenta, array['presupuestos'])) then
    destinatarios := array[vend];
  else
    select array_agg(x) into destinatarios from public._con_permiso(p_cuenta, array['presupuestos']) x;
  end if;
  que := coalesce(nota, (select string_agg(x ->> 'descripcion', ' · ') from jsonb_array_elements(limpios) x));
  perform public._avisar(destinatarios, p_cuenta, 'cotizacion_pedida',
    coalesce(quien, 'El equipo') || ' pide cotizar: ' || coalesce(titulo, 'un trabajo'),
    'Cotizar: ' || coalesce(que, '') || coalesce(E'\nLo que se hizo: ' || res, ''),
    '/panel/finanzas/presupuestos?pedidas=1', jsonb_build_object('cotizacion', nuevo));
  return json_build_object('id', nuevo, 'numero', num);
end $$;

revoke all on function public._vendedor_valido() from public, anon, authenticated;
revoke all on function public.vendedores_de(uuid) from public, anon;
grant execute on function public.vendedores_de(uuid) to authenticated;
grant execute on function public.pedir_cotizacion(uuid, text, uuid, jsonb, text) to authenticated;
