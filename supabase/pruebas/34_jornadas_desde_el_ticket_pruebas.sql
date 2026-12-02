-- =====================================================================
--  TaListo!  ·  PRUEBAS de 34_jornadas_desde_el_ticket.sql
--  Un ticket multi día pasado a otro día desde su formulario deja el
--  registro del día trabajado; no se repite; se recuperan los perdidos.
--
--  Se corre en Supabase > SQL Editor (o con psql). NO GUARDA NADA: al final
--  todo se deshace y sale el mensaje "PRUEBAS OK" (como error, a propósito).
-- =====================================================================
begin;

create function pg_temp.como(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.yo() returns void language plpgsql as $$
begin
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.paso(nombre text) returns void language plpgsql as $$
begin
  perform set_config('pruebas.n', (coalesce(nullif(current_setting('pruebas.n', true), ''), '0')::int + 1)::text, true);
  raise notice 'OK %', nombre;
end $$;
-- una sesión del cronómetro, en hora de Montevideo
create function pg_temp.ses(d date, ini text, fin text) returns jsonb language sql as $$
  select jsonb_build_object('inicio', to_jsonb((d + ini::time) at time zone 'America/Montevideo') #>> '{}',
                            'fin', case when fin is null then null else to_jsonb((d + fin::time) at time zone 'America/Montevideo') #>> '{}' end);
$$;
create function pg_temp.hoy() returns date language sql as $$ select (now() at time zone 'America/Montevideo')::date $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('34000000-0000-0000-0000-0000000000a1', 'a1@jornadas.test', '{"rol":"profesional","nombre":"Santi"}');
insert into public.clientes (id, profesional_id, nombre, es_empresa)
values ('34000000-0000-0000-0000-0000000000c1', '34000000-0000-0000-0000-0000000000a1', 'Gamma', true);
insert into public.ordenes (id, profesional_id, empresa_id, numero_ticket, fecha, pedido, estado)
select ('34000000-0000-0000-0000-0000000000d' || n)::uuid, '34000000-0000-0000-0000-0000000000a1',
       '34000000-0000-0000-0000-0000000000c1', '880' || n, pg_temp.hoy(), 'Instalación grande', 'pendiente'
  from generate_series(1, 3) n;

-- 1. Desde el formulario: Iniciar → Sigue otro día deja el registro de hoy
do $$
declare a uuid := '34000000-0000-0000-0000-0000000000a1'; d1 uuid := '34000000-0000-0000-0000-0000000000d1';
        h date := pg_temp.hoy(); j public.trabajo_jornadas; ag json;
begin
  perform pg_temp.como(a);
  update public.ordenes set estado = 'en_curso', fecha = h, fecha_inicio = h, tiempos = jsonb_build_array(pg_temp.ses(h, '09:00', null)) where id = d1;
  update public.ordenes set estado = 'multidia', fecha = h + 2, nota_estado = 'Cableado listo, faltan las cámaras',
         tiempos = jsonb_build_array(pg_temp.ses(h, '09:00', '12:30')) where id = d1;
  perform pg_temp.yo();
  select * into j from public.trabajo_jornadas where trabajo_id = d1;
  assert j.id is not null and j.fecha = h, '1.1 Quedó el registro del día trabajado';
  assert j.avance = 'Cableado listo, faltan las cámaras' and j.usuario_id = a and j.sigue_fecha = h + 2, '1.2 Con el avance, quién y cuándo sigue';
  assert ((j.desde at time zone 'America/Montevideo')::time = '09:00' and (j.hasta at time zone 'America/Montevideo')::time = '12:30'), '1.3 Con el horario del cronómetro';
  perform pg_temp.como(a);
  ag := public.jornadas_agenda(a, h, h);
  perform pg_temp.yo();
  assert json_array_length(ag) = 1 and ag -> 0 ->> 'estado' = 'sigue', '1.4 Aparece en la agenda de ese día: ' || ag::text;
  perform pg_temp.paso('1. registro desde el formulario');
end $$;

-- 2. Pendiente de coordinar: el registro queda sin fecha y el ticket en la lista de pendientes
do $$
declare a uuid := '34000000-0000-0000-0000-0000000000a1'; d2 uuid := '34000000-0000-0000-0000-0000000000d2';
        h date := pg_temp.hoy(); ag json; pend json;
begin
  perform pg_temp.como(a);
  update public.ordenes set estado = 'en_curso', fecha_inicio = h, tiempos = jsonb_build_array(pg_temp.ses(h, '14:00', null)) where id = d2;
  update public.ordenes set estado = 'multidia', continuar_pendiente = true, tiempos = jsonb_build_array(pg_temp.ses(h, '14:00', '17:00')) where id = d2;
  ag := public.jornadas_agenda(a, h, h);
  pend := public.continuaciones_pendientes(a);
  perform pg_temp.yo();
  assert (select sigue_fecha is null from public.trabajo_jornadas where trabajo_id = d2 and fecha = h), '2.1 Registro sin día para seguir';
  assert exists (select 1 from json_array_elements(ag) x where x ->> 'trabajo_id' = d2::text and x ->> 'estado' = 'pendiente'), '2.2 En la agenda dice pendiente de coordinar';
  assert pend::text like '%' || d2::text || '%', '2.3 Aparece en los pendientes de coordinar';
  perform pg_temp.paso('2. pendiente de coordinar');
end $$;

-- 3. No se repite: retomar y volver a pasarlo el mismo día, o cerrar desde Mis tickets
do $$
declare a uuid := '34000000-0000-0000-0000-0000000000a1'; h date := pg_temp.hoy();
begin
  perform pg_temp.como(a);
  update public.ordenes set estado = 'en_curso', fecha = h,
         tiempos = jsonb_build_array(pg_temp.ses(h, '09:00', '12:30'), pg_temp.ses(h, '15:00', null)) where id = '34000000-0000-0000-0000-0000000000d1';
  update public.ordenes set estado = 'multidia', fecha = h + 3, nota_estado = 'Cámaras puestas',
         tiempos = jsonb_build_array(pg_temp.ses(h, '09:00', '12:30'), pg_temp.ses(h, '15:00', '18:00')) where id = '34000000-0000-0000-0000-0000000000d1';
  perform pg_temp.yo();
  assert (select count(*) = 1 from public.trabajo_jornadas where trabajo_id = '34000000-0000-0000-0000-0000000000d1'), '3.1 Un solo registro para el día';
  assert (select avance = 'Cámaras puestas' and sigue_fecha = h + 3 and (hasta at time zone 'America/Montevideo')::time = '18:00'
            from public.trabajo_jornadas where trabajo_id = '34000000-0000-0000-0000-0000000000d1'), '3.2 Se completó con lo último';
  -- desde Mis tickets (el técnico, que acá es la misma cuenta)
  update public.ordenes set asignado_a = '34000000-0000-0000-0000-0000000000a1' where id = '34000000-0000-0000-0000-0000000000d3';
  perform pg_temp.como(a);
  perform public.iniciar_trabajo('ticket', '34000000-0000-0000-0000-0000000000d3');
  perform public.terminar_trabajo('ticket', '34000000-0000-0000-0000-0000000000d3', 'multidia', 'Primera parte', null, null, null, null, null, h + 1, null, null);
  perform pg_temp.yo();
  assert (select count(*) = 1 from public.trabajo_jornadas where trabajo_id = '34000000-0000-0000-0000-0000000000d3'), '3.3 Desde Mis tickets, también uno solo';
  perform pg_temp.paso('3. sin repetidos');
end $$;

-- 4. Recupera los días perdidos (tickets que se pasaron de día antes de este SQL)
do $$
declare a uuid := '34000000-0000-0000-0000-0000000000a1'; h date := pg_temp.hoy();
begin
  -- como estaban antes: sin registro (se cargan sin pasar por el cambio de estado)
  insert into public.ordenes (id, profesional_id, empresa_id, numero_ticket, fecha, fecha_inicio, pedido, estado, tiempos)
  values ('34000000-0000-0000-0000-0000000000d4', a, '34000000-0000-0000-0000-0000000000c1', '8804', h + 1, h - 2, 'Obra', 'multidia',
          jsonb_build_array(pg_temp.ses(h - 2, '08:00', '12:00'), pg_temp.ses(h - 1, '08:00', '13:00'))),
         ('34000000-0000-0000-0000-0000000000d5', a, '34000000-0000-0000-0000-0000000000c1', '8805', h, h - 3, 'Obra', 'finalizado',
          jsonb_build_array(pg_temp.ses(h - 3, '08:00', '12:00'), pg_temp.ses(h, '08:00', '10:00'))),
         ('34000000-0000-0000-0000-0000000000d6', a, '34000000-0000-0000-0000-0000000000c1', '8806', h, null, 'Un día', 'finalizado',
          jsonb_build_array(pg_temp.ses(h, '08:00', '10:00')));
  perform public._recuperar_jornadas_tickets();
  assert (select count(*) = 2 from public.trabajo_jornadas where trabajo_id = '34000000-0000-0000-0000-0000000000d4'
            and fecha in (h - 2, h - 1)), '4.1 Los dos días trabajados del ticket que sigue';
  assert (select array_agg(fecha) = array[h - 3] from public.trabajo_jornadas where trabajo_id = '34000000-0000-0000-0000-0000000000d5'),
    '4.2 Del ya terminado, el día anterior (el último es el propio ticket)';
  assert not exists (select 1 from public.trabajo_jornadas where trabajo_id = '34000000-0000-0000-0000-0000000000d6'), '4.3 Un ticket de un solo día no lleva registro';
  perform public._recuperar_jornadas_tickets();
  assert (select count(*) = 3 from public.trabajo_jornadas where trabajo_id in ('34000000-0000-0000-0000-0000000000d4', '34000000-0000-0000-0000-0000000000d5')),
    '4.4 Correrlo de nuevo no repite';
  perform pg_temp.paso('4. días recuperados');
end $$;

do $$
begin
  raise exception 'PRUEBAS OK: % de 4 grupos pasaron. (Este mensaje sale como error a propósito: así se deshace todo y no queda nada guardado.)',
    current_setting('pruebas.n');
end $$;
rollback;
