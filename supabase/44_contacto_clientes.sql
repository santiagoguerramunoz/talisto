-- =====================================================================
--  TaOK! / TaListo!  ·  44 · QUIÉN VE EL CONTACTO DE LOS CLIENTES
--  · Producción (y cualquier rol que solo trabaja en tickets) deja de
--    recibir el teléfono y el mail de los clientes: ni en Mis tickets ni en
--    el informe. Ve el nombre, la dirección y lo que hay que hacer.
--  · Los siguen viendo la cuenta principal y los roles que organizan o
--    tratan con clientes: Encargado, Administración, Gerencia y Ventas.
--  · Lo controla la base, no solo la pantalla.
--  Correr COMPLETO en Supabase > SQL Editor (después del 43). Se puede
--  correr más de una vez.
-- =====================================================================

begin;

do $$
begin
  if to_regprocedure('public._informe_datos(uuid, uuid)') is null or to_regprocedure('public._pedido_de(uuid, uuid)') is null then
    raise exception 'Primero corré los SQL anteriores (30 y 38)';
  end if;
end $$;

-- Los mismos permisos que ya dejan leer la lista de clientes (SQL 06)
create or replace function public._ve_contacto(p_cuenta uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and public.puede(p_cuenta, array['clientes', 'agenda', 'relevamientos', 'presupuestos', 'tickets_asignar', 'importes']);
$$;
revoke execute on function public._ve_contacto(uuid) from public, anon, authenticated;
grant execute on function public._ve_contacto(uuid) to service_role;

-- Mis tickets (igual que en el SQL 30, sin el teléfono para quien no lo puede ver)
create or replace function public.mis_trabajos(p_cuenta uuid, p_desde date, p_hasta date)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  v_ini timestamptz := (p_desde::timestamp at time zone 'America/Montevideo');
  v_fin timestamptz := ((p_hasta + 1)::timestamp at time zone 'America/Montevideo');
  v_contacto boolean := public._ve_contacto(p_cuenta);
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  if p_cuenta <> uid and not public.puede(p_cuenta, array['tickets_trabajar']) then
    raise exception 'No tenés permiso para trabajar en tickets de esta empresa';
  end if;
  if p_hasta < p_desde or p_hasta - p_desde > 62 then raise exception 'Rango de fechas no válido'; end if;
  return json_build_object(
    'tickets', coalesce((
      select json_agg(json_build_object(
        'tipo', 'ticket', 'id', o.id, 'fecha', o.fecha, 'fecha_inicio', o.fecha_inicio,
        'hora_inicio', o.hora_inicio, 'hora_fin', o.hora_fin,
        'numero_ticket', o.numero_ticket, 'numero_cliente', o.numero_cliente, 'codigo_bykom', o.codigo_bykom,
        'empresa', e.nombre, 'color', e.color, 'cliente_final', o.cliente_final, 'telefono', case when v_contacto then o.telefono_contacto end,
        'direccion', o.direccion, 'referencia', o.referencia, 'lat', o.lat, 'lng', o.lng,
        'pedido', o.pedido, 'realizado', o.realizado, 'estado', o.estado, 'nota_estado', o.nota_estado,
        'continuar_pendiente', o.continuar_pendiente,
        'tiempos', o.tiempos, 'acondicionamientos', o.acondicionamientos, 'moes', o.moes, 'orden_ruta', o.orden_ruta,
        'materiales', (select coalesce(jsonb_agg(jsonb_build_object('item', m ->> 'item', 'cantidad', m -> 'cantidad', 'unidad', m ->> 'unidad')), '[]'::jsonb)
                       from jsonb_array_elements(o.materiales) m),
        'pedido_materiales', public._pedido_de(null, o.id)
      ) order by o.fecha, o.orden_ruta nulls last, o.hora_inicio nulls last)
      from public.ordenes o
      join public.clientes e on e.id = o.empresa_id
      where o.profesional_id = p_cuenta and o.asignado_a = uid and o.estado not in ('cancelado', 'suspendido')
        and ((o.fecha between p_desde and p_hasta) or (o.estado in ('en_curso', 'multidia') and o.fecha <= p_hasta))
    ), '[]'::json),
    'turnos', coalesce((
      select json_agg(json_build_object(
        'tipo', t.tipo, 'id', t.id, 'numero', t.numero, 'titulo', t.titulo, 'inicio', t.inicio, 'fin', t.fin, 'estado', t.estado,
        'cliente', c.nombre, 'cliente_empresa', coalesce(c.es_empresa, false), 'telefono', case when v_contacto then c.telefono end, 'color', c.color,
        'direccion', coalesce(d.direccion, r.direccion), 'referencia', coalesce(d.referencia, r.referencia),
        'lat', coalesce(d.lat, r.lat), 'lng', case when d.lat is not null then d.lng else r.lng end,
        'continuar_pendiente', t.continuar_pendiente,
        'notas', t.notas, 'resolucion', t.resolucion, 'nota_estado', t.nota_estado, 'inicio_original', t.inicio_original,
        'tiempos', t.tiempos, 'orden_ruta', t.orden_ruta, 'pedido', r.pedido, 'relevamiento_id', r.id,
        'presupuesto_numero', (select p.numero from public.presupuestos p where p.id = t.presupuesto_id),
        'con_materiales', t.con_materiales, 'materiales', t.materiales,
        'pedido_materiales', case when t.con_materiales then public._pedido_de(t.id, null) end
      ) order by t.inicio, t.orden_ruta nulls last)
      from public.turnos t
      left join public.clientes c on c.id = t.cliente_id
      left join public.direcciones d on d.id = t.direccion_id
      left join lateral (select r.id, r.pedido, r.direccion, r.referencia, r.lat, r.lng from public.relevamientos r
                         where r.turno_id = t.id limit 1) r on true
      where t.profesional_id = p_cuenta and t.asignado_a = uid and t.estado not in ('cancelado', 'suspendido', 'por_agendar')
        and ((t.inicio >= v_ini and t.inicio < v_fin)
             or (t.continuar_pendiente and (now() at time zone 'America/Montevideo')::date between p_desde and p_hasta))
    ), '[]'::json)
  );
end $$;

-- Informe del mantenimiento: sin teléfono ni mail del cliente para quien no los puede ver
create or replace function public.informe_preventivo(p_turno uuid, p_registro uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare v jsonb; v_cuenta uuid;
begin
  if auth.uid() is null then raise exception 'Tenés que iniciar sesión'; end if;
  select profesional_id into v_cuenta from public.turnos where id = p_turno;
  if not found then raise exception 'Ese ticket ya no existe'; end if;
  if not public._ve_preventivo(p_turno) then raise exception 'No tenés acceso a este ticket'; end if;
  if public._ve_contacto(v_cuenta) then return public._informe_datos(p_turno, p_registro); end if;
  v := public._informe_datos(p_turno, p_registro)::jsonb;
  return (v #- '{cliente,telefono}' #- '{cliente,email}')::json;
end $$;

notify pgrst, 'reload schema';
commit;

-- =====================================================================
-- LISTO.
-- =====================================================================
