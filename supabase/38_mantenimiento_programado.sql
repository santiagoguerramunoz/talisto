-- =====================================================================
--  TaOK! / TaListo!  ·  38 · "MANTENIMIENTO PROGRAMADO"
--  El mantenimiento preventivo pasa a llamarse "Mantenimiento programado"
--  (son mantenimientos programados, más allá de preventivos).
--  · Nombre por defecto de las programaciones y de sus tickets.
--  · Los tickets y programaciones que ya existen con el nombre de antes
--    pasan al nombre nuevo (los que tienen un título propio no se tocan).
--  · Avisos y mensajes con el nombre nuevo.
--  Las tablas y funciones internas siguen llamándose "preventivo": no
--  cambia nada más. Correr COMPLETO en Supabase > SQL Editor (después del
--  37). Se puede correr más de una vez.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.informe_preventivo(uuid)') is null then
    raise exception 'Primero corré 37_preventivo_informe.sql';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. El nombre nuevo, también en lo que ya existe
-- ---------------------------------------------------------------------
alter table public.preventivos alter column titulo set default 'Mantenimiento programado';

update public.preventivos set titulo = 'Mantenimiento programado' where titulo = 'Mantenimiento preventivo';

-- Tickets que salieron de una programación, que tienen planilla o que se
-- armaron con el nombre por defecto (su nota empieza igual)
update public.turnos t
   set titulo = case when t.titulo = 'Mantenimiento preventivo' then 'Mantenimiento programado' else t.titulo end,
       notas = case when t.notas like 'Mantenimiento preventivo%'
                    then 'Mantenimiento programado' || substr(t.notas, length('Mantenimiento preventivo') + 1)
                    else t.notas end
 where (t.titulo = 'Mantenimiento preventivo' or t.notas like 'Mantenimiento preventivo%')
   and (t.preventivo_id is not null
        or exists (select 1 from public.preventivo_registros r where r.turno_id = t.id)
        or t.notas like 'Mantenimiento preventivo%');

-- ---------------------------------------------------------------------
-- 2. Avisos y mensajes con el nombre nuevo
-- ---------------------------------------------------------------------
create or replace function public._exigir_preventivo(p_cuenta uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if public.plan_de(p_cuenta) <> 'business' then
    raise exception using errcode = 'TL001', message = 'El mantenimiento programado es parte del plan Business.',
      hint = 'Pasate a Business desde Perfil > Mi plan.';
  end if;
end $$;


create or replace function public._generar_preventivo(p_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  p public.preventivos; hoy date := (now() at time zone 'America/Montevideo')::date;
  d date; tope date; ini timestamptz; nuevo uuid; num int; n int := 0; dir uuid; v_titulo text; v_notas text; asig uuid;
  v_planilla text; para uuid[];
begin
  select * into p from public.preventivos where id = p_id for update;
  if not found or not p.activo or public.plan_de(p.profesional_id) <> 'business' then return 0; end if;
  tope := hoy + p.anticipacion;
  if p.hasta is not null then tope := least(tope, p.hasta); end if;
  d := greatest(p.desde, hoy, coalesce(p.generado_hasta + 1, p.desde));
  if d > tope then return 0; end if;

  -- la dirección y la persona tienen que seguir siendo válidas
  dir := case when p.direccion_id is not null and exists (select 1 from public.direcciones where id = p.direccion_id and cliente_id = p.cliente_id)
              then p.direccion_id end;
  asig := case when p.asignado_a is null then null
               when p.asignado_a = p.profesional_id or public._es_del_equipo(p.profesional_id, p.asignado_a) then p.asignado_a end;
  select nombre into v_planilla from public.planillas where id = p.planilla_id;
  v_titulo := p.titulo;
  v_notas := concat_ws(E'\n', p.titulo || coalesce(' · ' || v_planilla, ''), nullif(trim(coalesce(p.notas, '')), ''));

  while d <= tope loop
    if public._preventivo_toca(p, d) then
      ini := (d + p.hora) at time zone 'America/Montevideo';
      nuevo := null;
      begin
        insert into public.turnos (profesional_id, cliente_id, direccion_id, titulo, inicio, fin, tipo, estado, notas, asignado_a,
                                   preventivo_id, preventivo_fecha)
        values (p.profesional_id, p.cliente_id, dir, v_titulo, ini, ini + make_interval(mins => p.minutos), 'trabajo', 'confirmado',
                v_notas, asig, p.id, d)
        returning id, numero into nuevo, num;
      exception
        when unique_violation then nuevo := null;   -- ese día ya estaba creado
        when exclusion_violation then
          -- choca con otro trabajo a esa hora: queda por agendar (con el día) para que coordinación lo acomode
          begin
            insert into public.turnos (profesional_id, cliente_id, direccion_id, titulo, inicio, fin, tipo, estado, notas, nota_estado,
                                       preventivo_id, preventivo_fecha)
            values (p.profesional_id, p.cliente_id, dir, v_titulo, ini, ini + make_interval(mins => p.minutos), 'trabajo', 'por_agendar',
                    v_notas, 'Chocaba con otro trabajo a esa hora: elegí otro horario u otra persona', p.id, d)
            returning id, numero into nuevo, num;
            select array_agg(x) into para from public._con_permiso(p.profesional_id, array['agenda', 'tickets_asignar']) x;
            perform public._avisar(para, p.profesional_id, 'ticket_por_agendar', 'Ticket Nº ' || lpad(num::text, 4, '0') || ' para agendar',
              concat_ws(' · ', (select nombre from public.clientes where id = p.cliente_id), 'Mantenimiento del ' || to_char(d, 'DD/MM'),
                        'chocaba con otro trabajo'),
              '/panel/equipo', jsonb_build_object('turno', nuevo));
          exception when unique_violation then nuevo := null;
          end;
      end;
      if nuevo is not null then
        n := n + 1;
        if p.planilla_id is not null then perform public._adjuntar_planilla(nuevo, p.planilla_id); end if;
        -- creado por la tarea automática: el aviso no sale solo, se lo mandamos a quien lo tiene
        if auth.uid() is null and asig is not null then
          perform public._avisar(array[asig], p.profesional_id, 'trabajo_asignado',
            'Nuevo trabajo: ' || coalesce(public._titulo_trabajo('turno', nuevo), v_titulo),
            concat_ws(' · ', to_char(ini at time zone 'America/Montevideo', 'DD/MM HH24:MI'), public._lugar_trabajo('turno', nuevo)),
            '/panel?trabajo=turno:' || nuevo, jsonb_build_object('trabajo', 'turno', 'id', nuevo));
        end if;
      end if;
    end if;
    d := d + 1;
  end loop;

  update public.preventivos set generado_hasta = greatest(coalesce(generado_hasta, tope), tope) where id = p.id;
  return n;
end $$;


create or replace function public.guardar_preventivo(p_cuenta uuid, p_id uuid, p jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); v_id uuid := p_id; viejo public.preventivos;
  v_cli uuid := public.uuid_o_null(p ->> 'cliente_id'); v_dir uuid := public.uuid_o_null(p ->> 'direccion_id');
  v_pla uuid := public.uuid_o_null(p ->> 'planilla_id'); v_asig uuid := public.uuid_o_null(p ->> 'asignado_a');
  v_frec text := coalesce(p ->> 'frecuencia', 'semanal'); v_cada int := coalesce(public._num(p -> 'cada')::int, 1);
  v_dias smallint[]; v_dia_mes int := public._num(p -> 'dia_mes')::int;
  v_hora time; v_min int := coalesce(public._num(p -> 'minutos')::int, 60);
  v_desde date; v_hasta date; v_ant int := coalesce(public._num(p -> 'anticipacion')::int, 7);
  v_activo boolean := coalesce((p ->> 'activo')::boolean, true);
  v_titulo text := coalesce(nullif(left(trim(coalesce(p ->> 'titulo', '')), 160), ''), 'Mantenimiento programado');
  v_notas text := nullif(left(trim(coalesce(p ->> 'notas', '')), 2000), '');
  borrados int := 0; creados int := 0;
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  if not public._coordina(p_cuenta) then raise exception 'No tenés permiso para programar tickets en esta empresa'; end if;
  perform public._exigir_preventivo(p_cuenta);

  if v_cli is null or not exists (select 1 from public.clientes where id = v_cli and profesional_id = p_cuenta) then
    raise exception 'Elegí el cliente';
  end if;
  if v_dir is not null and not exists (select 1 from public.direcciones where id = v_dir and cliente_id = v_cli) then
    raise exception 'Esa dirección no es de ese cliente';
  end if;
  if v_pla is not null and not exists (select 1 from public.planillas where id = v_pla and profesional_id = p_cuenta) then
    raise exception 'Esa planilla no es de esta empresa';
  end if;
  if v_asig is not null and v_asig <> p_cuenta and not public._es_del_equipo(p_cuenta, v_asig) then
    raise exception 'Esa persona no es del equipo';
  end if;
  if v_frec not in ('semanal', 'mensual', 'dias') then raise exception 'Elegí cada cuánto se repite'; end if;
  if v_cada < 1 or v_cada > 60 then raise exception 'El intervalo va de 1 a 60'; end if;
  if v_frec = 'semanal' then
    select coalesce(array_agg(distinct x::smallint order by x::smallint), '{}') into v_dias
      from jsonb_array_elements_text(coalesce(p -> 'dias', '[]'::jsonb)) x where x ~ '^[0-6]$';
    if cardinality(v_dias) = 0 then raise exception 'Elegí al menos un día de la semana'; end if;
    if v_cada > 12 then raise exception 'Cada semana va de 1 a 12'; end if;
  else
    v_dias := '{}';
  end if;
  if v_frec = 'mensual' then
    if v_dia_mes is null or v_dia_mes < 1 or v_dia_mes > 31 then raise exception 'Elegí el día del mes'; end if;
    if v_cada > 12 then raise exception 'Cada mes va de 1 a 12'; end if;
  else
    v_dia_mes := null;
  end if;
  begin
    v_hora := coalesce(nullif(p ->> 'hora', '')::time, '09:00');
    v_desde := coalesce(nullif(p ->> 'desde', '')::date, (now() at time zone 'America/Montevideo')::date);
    v_hasta := nullif(p ->> 'hasta', '')::date;
  exception when others then
    raise exception 'Revisá la hora y las fechas';
  end;
  if v_hasta is not null and v_hasta < v_desde then raise exception 'La fecha de fin tiene que ser después del comienzo'; end if;
  if v_min < 15 or v_min > 720 then raise exception 'La duración va de 15 minutos a 12 horas'; end if;
  if v_ant < 0 or v_ant > 60 then raise exception 'La anticipación va de 0 a 60 días'; end if;

  if v_id is null then
    if (select count(*) from public.preventivos where profesional_id = p_cuenta) >= 500 then
      raise exception 'Llegaste al máximo de programaciones';
    end if;
    insert into public.preventivos (profesional_id, cliente_id, direccion_id, planilla_id, titulo, notas, asignado_a, frecuencia, cada,
                                    dias, dia_mes, hora, minutos, desde, hasta, anticipacion, activo, creado_por)
    values (p_cuenta, v_cli, v_dir, v_pla, v_titulo, v_notas, v_asig, v_frec, v_cada, v_dias, v_dia_mes, v_hora, v_min,
            v_desde, v_hasta, v_ant, v_activo, uid)
    returning id into v_id;
  else
    select * into viejo from public.preventivos where id = v_id and profesional_id = p_cuenta for update;
    if not found then raise exception 'Esa programación no es de esta empresa'; end if;
    update public.preventivos set cliente_id = v_cli, direccion_id = v_dir, planilla_id = v_pla, titulo = v_titulo, notas = v_notas,
           asignado_a = v_asig, frecuencia = v_frec, cada = v_cada, dias = v_dias, dia_mes = v_dia_mes, hora = v_hora, minutos = v_min,
           desde = v_desde, hasta = v_hasta, anticipacion = v_ant, activo = v_activo, actualizado_en = now()
     where id = v_id;
    -- cambió algo: los tickets futuros que nadie tocó se vuelven a crear con lo nuevo
    if (viejo.cliente_id, viejo.direccion_id, viejo.planilla_id, viejo.titulo, viejo.notas, viejo.asignado_a, viejo.frecuencia, viejo.cada,
        viejo.dias, viejo.dia_mes, viejo.hora, viejo.minutos, viejo.desde, viejo.hasta, viejo.activo)
       is distinct from
       (v_cli, v_dir, v_pla, v_titulo, v_notas, v_asig, v_frec, v_cada, v_dias, v_dia_mes, v_hora, v_min, v_desde, v_hasta, v_activo) then
      borrados := public._limpiar_futuros_preventivo(v_id);
      update public.preventivos set generado_hasta = null where id = v_id;
    end if;
  end if;

  creados := public._generar_preventivo(v_id);
  return json_build_object('id', v_id, 'creados', creados, 'reemplazados', borrados);
end $$;


create or replace function public.mis_preventivos(p_cuenta uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public._coordina(p_cuenta) then raise exception 'No tenés permiso para ver los mantenimientos programados de esta empresa'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', p.id, 'cliente_id', p.cliente_id, 'cliente', c.nombre, 'color', c.color, 'es_empresa', c.es_empresa,
      'direccion_id', p.direccion_id, 'direccion', d.direccion, 'planilla_id', p.planilla_id, 'planilla', pl.nombre,
      'titulo', p.titulo, 'notas', p.notas, 'asignado_a', p.asignado_a, 'asignado', public._nombre_de(p.asignado_a),
      'frecuencia', p.frecuencia, 'cada', p.cada, 'dias', p.dias, 'dia_mes', p.dia_mes, 'hora', to_char(p.hora, 'HH24:MI'),
      'minutos', p.minutos, 'desde', p.desde, 'hasta', p.hasta, 'anticipacion', p.anticipacion, 'activo', p.activo,
      'proximas', public._preventivo_proximas(p, 3),
      'proximo', (select json_build_object('id', t.id, 'numero', t.numero, 'inicio', t.inicio, 'estado', t.estado,
                                           'asignado', public._nombre_de(t.asignado_a))
                    from public.turnos t
                   where t.preventivo_id = p.id and t.estado in ('pendiente', 'confirmado', 'por_agendar')
                     and t.inicio >= date_trunc('day', now() at time zone 'America/Montevideo') at time zone 'America/Montevideo'
                   order by t.inicio limit 1),
      'ultimo', (select json_build_object('turno_id', t.id, 'inicio', t.inicio, 'resumen', r.resumen)
                   from public.turnos t join public.preventivo_registros r on r.turno_id = t.id
                  where t.preventivo_id = p.id and t.estado = 'realizado'
                  order by t.inicio desc limit 1)
    ) order by p.activo desc, c.nombre, p.hora)
    from public.preventivos p
    join public.clientes c on c.id = p.cliente_id
    left join public.direcciones d on d.id = p.direccion_id
    left join public.planillas pl on pl.id = p.planilla_id
    where p.profesional_id = p_cuenta
  ), '[]'::json);
end $$;


create or replace function public.generar_ticket_preventivo(
  p_cuenta uuid, p_planilla uuid, p_cliente uuid, p_direccion_id uuid, p_inicio timestamptz, p_minutos int,
  p_asignado uuid, p_titulo text default null, p_pedido text default null)
returns json language plpgsql security definer set search_path = public as $$
declare r json; v_titulo text := coalesce(nullif(trim(coalesce(p_titulo, '')), ''), 'Mantenimiento programado'); v_planilla text;
begin
  if not public._coordina(p_cuenta) then raise exception 'No tenés permiso para generar tickets en esta empresa'; end if;
  perform public._exigir_preventivo(p_cuenta);
  if p_cliente is null then raise exception 'Elegí el cliente'; end if;
  if p_planilla is not null then
    select nombre into v_planilla from public.planillas where id = p_planilla and profesional_id = p_cuenta;
    if v_planilla is null then raise exception 'Esa planilla no es de esta empresa'; end if;
  end if;
  r := public.generar_ticket(p_cuenta, null, p_cliente, null, null, p_direccion_id, null, null, null,
         v_titulo, concat_ws(E'\n', v_titulo || coalesce(' · ' || v_planilla, ''), nullif(trim(coalesce(p_pedido, '')), '')),
         p_inicio, p_minutos, p_asignado, false, '[]'::jsonb, 'trabajo');
  if p_planilla is not null then perform public._adjuntar_planilla((r ->> 'id')::uuid, p_planilla); end if;
  return r;
end $$;


create or replace function public.preventivos_tarea_diaria()
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from public.preventivos
            where activo and (generado_hasta is null or generado_hasta < (now() at time zone 'America/Montevideo')::date + anticipacion)
  loop
    begin
      n := n + public._generar_preventivo(r.id);
    exception when others then
      raise notice 'Mantenimiento programado %: %', r.id, sqlerrm;
    end;
  end loop;
  return n;
end $$;


create or replace function public.resultados_preventivos(p_cuenta uuid, p_desde date, p_hasta date, p_cliente uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  v_ini timestamptz := (p_desde::timestamp at time zone 'America/Montevideo');
  v_fin timestamptz := ((p_hasta + 1)::timestamp at time zone 'America/Montevideo');
begin
  if not (public._coordina(p_cuenta) or public.puede(p_cuenta, array['seguimiento'])) then
    raise exception 'No tenés permiso para ver los mantenimientos programados de esta empresa';
  end if;
  if p_hasta < p_desde or p_hasta - p_desde > 400 then raise exception 'Rango de fechas no válido'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'turno_id', t.id, 'numero', t.numero, 'inicio', t.inicio, 'estado', t.estado, 'preventivo_id', t.preventivo_id,
      'cliente_id', t.cliente_id, 'cliente', c.nombre, 'color', c.color, 'direccion', d.direccion,
      'asignado', public._nombre_de(t.asignado_a), 'nombre', r.nombre, 'resumen', r.resumen,
      'observaciones', r.observaciones, 'actualizado_en', r.actualizado_en,
      'fotos', jsonb_array_length(r.fotos), 'firmado', r.firma_ruta is not null, 'sin_firma', r.sin_firma_motivo is not null
    ) order by t.inicio desc)
    from public.preventivo_registros r
    join public.turnos t on t.id = r.turno_id
    left join public.clientes c on c.id = t.cliente_id
    left join public.direcciones d on d.id = t.direccion_id
    where r.profesional_id = p_cuenta and t.inicio >= v_ini and t.inicio < v_fin
      and (p_cliente is null or t.cliente_id = p_cliente)
  ), '[]'::json);
end $$;


notify pgrst, 'reload schema';

-- =====================================================================
-- LISTO.
-- =====================================================================
