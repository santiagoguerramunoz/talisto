-- =====================================================================
--  TaListo!  ·  PRUEBAS de 36_mantenimiento_preventivo.sql
--  Planillas por empresa, preventivos programados que se crean solos,
--  la planilla que completa el operario y que no deja finalizar a medias.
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
create function pg_temp.hoy() returns date language sql as $$ select (now() at time zone 'America/Montevideo')::date $$;
-- una programación de mentira para probar las fechas
create function pg_temp.prog(frec text, cada int, dias smallint[], dia_mes int, desde date) returns public.preventivos language sql as $$
  select row(gen_random_uuid(), null, null, null, null, 'x', null, null, frec, cada, dias, dia_mes, '09:00'::time, 60, desde,
             null, 7, true, null, null, now(), now())::public.preventivos;
$$;
-- respuestas completas para una planilla (pH alto, una falla, la temperatura no aplica)
create function pg_temp.respuestas(p_items jsonb) returns jsonb language sql as $$
  select jsonb_object_agg(x ->> 'id', case x ->> 'tipo'
           when 'numero' then case x ->> 'titulo' when 'pH' then '{"valor":"8,1"}'::jsonb
                                                  when 'Temperatura del agua' then '{"estado":"na"}'::jsonb
                                                  else '{"valor":"2"}'::jsonb end
           when 'check' then case x ->> 'titulo' when 'Retrolavado del filtro' then '{"estado":"falla","detalle":"válvula trancada"}'::jsonb
                                                 else '{"estado":"ok"}'::jsonb end
           when 'opcion' then jsonb_build_object('valor', x -> 'opciones' ->> 0)
           else '{"valor":"2 kg de cloro"}'::jsonb end)
    from jsonb_array_elements(p_items) x;
$$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('36000000-0000-0000-0000-0000000000a1', 'a1@preventivo.test', '{"rol":"profesional","nombre":"Dueño"}'),
  ('36000000-0000-0000-0000-0000000000a2', 'a2@preventivo.test', '{"rol":"profesional","nombre":"Operario"}'),
  ('36000000-0000-0000-0000-0000000000a3', 'a3@preventivo.test', '{"rol":"profesional","nombre":"Coordina"}'),
  ('36000000-0000-0000-0000-0000000000a4', 'a4@preventivo.test', '{"rol":"profesional","nombre":"Ajeno"}');
insert into public.planes (usuario_id, plan, origen) values ('36000000-0000-0000-0000-0000000000a1', 'business', 'regalo')
on conflict (usuario_id) do update set plan = 'business', vence_en = null;
select pg_temp.como('36000000-0000-0000-0000-0000000000a1');
select public.crear_mi_empresa('Piscinas de prueba');
insert into public.clientes (id, profesional_id, nombre) values ('36000000-0000-0000-0000-0000000000c1', '36000000-0000-0000-0000-0000000000a1', 'Edificio Rambla');
insert into public.direcciones (id, cliente_id, etiqueta, direccion) values ('36000000-0000-0000-0000-0000000000e1', '36000000-0000-0000-0000-0000000000c1', 'Principal', 'Rambla 1234');
select pg_temp.yo();
insert into public.miembros (empresa_id, usuario_id)
select e.id, u from public.empresas e, unnest(array['36000000-0000-0000-0000-0000000000a2', '36000000-0000-0000-0000-0000000000a3']::uuid[]) u
 where e.dueno_id = '36000000-0000-0000-0000-0000000000a1';
insert into public.miembros_roles (miembro_id, rol_id)
select m.id, r.id from public.miembros m join public.roles_empresa r on r.empresa_id = m.empresa_id
 where (m.usuario_id = '36000000-0000-0000-0000-0000000000a2' and r.nombre = 'Producción')
    or (m.usuario_id = '36000000-0000-0000-0000-0000000000a3' and r.nombre = 'Administración');

-- 1. Planillas: las arma solo la cuenta principal, desde un modelo, y se validan
do $$
declare a1 uuid := '36000000-0000-0000-0000-0000000000a1'; pl uuid; it jsonb; ok boolean;
begin
  perform pg_temp.como(a1);
  pl := public.guardar_planilla(a1, null, 'Piscina estándar', (select id from public.categorias where slug = 'piscinas'),
                                (select items from public.planillas_modelo where slug = 'piscinas'), true);
  perform set_config('pruebas.planilla', pl::text, true);
  select items into it from public.planillas where id = pl;
  assert jsonb_array_length(it) = 10, '1.1 Copió los 10 ítems del modelo';
  assert (select count(distinct x ->> 'id') = 10 from jsonb_array_elements(it) x), '1.2 Cada ítem tiene su id';
  assert (select (x -> 'min')::numeric = 7.2 and x ->> 'unidad' = 'pH' from jsonb_array_elements(it) x where x ->> 'titulo' = 'pH'), '1.3 Con unidad y rango';
  ok := false; begin perform public.guardar_planilla(a1, null, ' piscina ESTÁNDAR ', null, '[{"titulo":"x"}]', true); exception when others then ok := true; end;
  assert ok, '1.4 No repite el nombre';
  ok := false; begin perform public.guardar_planilla(a1, null, 'Mala', null, '[{"tipo":"opcion","titulo":"Nivel","opciones":["Bajo"]}]', true); exception when others then ok := true; end;
  assert ok, '1.5 Opciones: al menos 2';
  ok := false; begin perform public.guardar_planilla(a1, null, 'Mala', null, '[{"tipo":"numero","titulo":"pH","min":8,"max":7}]', true); exception when others then ok := true; end;
  assert ok, '1.6 El mínimo no puede pasar al máximo';
  perform pg_temp.como('36000000-0000-0000-0000-0000000000a3');
  ok := false; begin perform public.guardar_planilla(a1, null, 'Intento', null, '[{"titulo":"x"}]', true); exception when others then ok := true; end;
  assert ok, '1.7 Coordinación no edita planillas';
  assert (select count(*) = 1 from public.planillas), '1.8 Pero las ve para elegir';
  perform pg_temp.yo();
  perform pg_temp.paso('1. planillas');
end $$;

-- 2. Programación semanal: crea los tickets de los próximos días, con la planilla y sin duplicar
do $$
declare a1 uuid := '36000000-0000-0000-0000-0000000000a1'; a2 uuid := '36000000-0000-0000-0000-0000000000a2';
        r json; esperados int; prog uuid;
begin
  perform pg_temp.como('36000000-0000-0000-0000-0000000000a3');
  r := public.guardar_preventivo(a1, null, jsonb_build_object(
    'cliente_id', '36000000-0000-0000-0000-0000000000c1', 'direccion_id', '36000000-0000-0000-0000-0000000000e1',
    'planilla_id', current_setting('pruebas.planilla'), 'asignado_a', a2, 'frecuencia', 'semanal', 'cada', 1, 'dias', jsonb_build_array(6),
    'hora', '10:00', 'minutos', 90, 'desde', pg_temp.hoy(), 'anticipacion', 14, 'notas', 'Dejar el agua clara'));
  prog := (r ->> 'id')::uuid;
  perform set_config('pruebas.prog', prog::text, true);
  select count(*) into esperados from generate_series(pg_temp.hoy(), pg_temp.hoy() + 14, '1 day') g where extract(dow from g) = 6;
  assert (r ->> 'creados')::int = esperados, format('2.1 Un ticket por sábado de los próximos 14 días (%s)', esperados);
  assert (select bool_and(t.asignado_a = a2 and t.estado = 'confirmado' and extract(dow from t.inicio at time zone 'America/Montevideo') = 6
                          and to_char(t.inicio at time zone 'America/Montevideo', 'HH24:MI') = '10:00' and r2.nombre = 'Piscina estándar')
            from public.turnos t join public.preventivo_registros r2 on r2.turno_id = t.id where t.preventivo_id = prog),
    '2.2 Los sábados 10:00, del operario y con la planilla';
  assert public.preventivos_generar(a1) = 0, '2.3 Volver a generar no duplica';
  assert json_array_length(public.mis_preventivos(a1)) = 1, '2.4 Coordinación ve la programación';
  perform pg_temp.yo();
  perform pg_temp.paso('2. programación semanal');
end $$;

-- 3. El operario completa la planilla; no puede finalizar a medias; las alertas cuentan
do $$
declare a2 uuid := '36000000-0000-0000-0000-0000000000a2'; t1 uuid; it jsonb; res jsonb; ok boolean; msg text;
begin
  select t.id, r.items into t1, it from public.turnos t join public.preventivo_registros r on r.turno_id = t.id
   where t.preventivo_id = current_setting('pruebas.prog')::uuid order by t.inicio limit 1;
  perform set_config('pruebas.t1', t1::text, true);
  perform pg_temp.como(a2);
  assert (select count(*) > 0 from public.preventivo_registros where turno_id = t1), '3.1 El operario ve la planilla de su ticket';
  assert (public.planilla_de_turno(t1) ->> 'puede_editar')::boolean, '3.2 Y la puede completar';
  perform public.iniciar_trabajo('turno', t1);
  ok := false;
  begin perform public.terminar_trabajo('turno', t1, 'finalizado', 'Todo ok');
  exception when others then ok := true; msg := sqlerrm; end;
  assert ok and msg like 'Completá la planilla%', '3.3 No finaliza con la planilla vacía';
  res := public.guardar_planilla_turno(t1, pg_temp.respuestas(it) || '{"inventado":{"valor":1}}'::jsonb, 'Agua verdosa');
  assert jsonb_array_length(res -> 'faltan') = 0 and (res ->> 'completos')::int = 10, '3.4 Completa';
  assert (res ->> 'alertas')::int = 3, '3.5 Tres alertas: pH alto, alcalinidad baja y la falla';
  assert not exists (select 1 from public.preventivo_registros where turno_id = t1 and respuestas ? 'inventado'), '3.6 Lo que no es de la planilla no se guarda';
  if to_regprocedure('public.sin_firma_preventivo(uuid, text)') is not null then   -- desde el 37 también pide la firma
    execute 'select public.sin_firma_preventivo($1, $2)' using t1, 'No había nadie';
  end if;
  perform public.terminar_trabajo('turno', t1, 'finalizado', 'Mantenimiento hecho');
  ok := false; begin perform public.guardar_planilla_turno(t1, '{}'::jsonb, null); exception when others then ok := true; end;
  assert ok, '3.7 Cerrado, el operario ya no la cambia';
  perform pg_temp.como('36000000-0000-0000-0000-0000000000a3');
  assert (public.planilla_de_turno(t1) ->> 'puede_editar')::boolean, '3.8 Coordinación sí la puede corregir';
  perform pg_temp.yo();
  assert (select estado = 'realizado' from public.turnos where id = t1), '3.9 El ticket quedó terminado';
  perform pg_temp.paso('3. planilla del operario');
end $$;

-- 4. Qué días toca
do $$
begin
  assert (select array_agg(d order by d) from (select g::date d from generate_series('2027-01-01'::date, '2027-05-31', '1 day') g) x
           where public._preventivo_toca(pg_temp.prog('mensual', 1, '{}', 31, '2027-01-01'), d))
         = array['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']::date[], '4.1 El 31 de cada mes (o el último día)';
  assert (select array_agg(d order by d) from (select g::date d from generate_series('2027-01-01'::date, '2027-02-28', '1 day') g) x
           where public._preventivo_toca(pg_temp.prog('dias', 15, '{}', null, '2027-01-01'), d))
         = array['2027-01-01', '2027-01-16', '2027-01-31', '2027-02-15']::date[], '4.2 Cada 15 días';
  assert (select array_agg(d order by d) from (select g::date d from generate_series('2027-01-01'::date, '2027-02-28', '1 day') g) x
           where public._preventivo_toca(pg_temp.prog('semanal', 2, '{6}', null, '2027-01-06'), d))
         = array['2027-01-09', '2027-01-23', '2027-02-06', '2027-02-20']::date[], '4.3 Cada 2 sábados';
  assert (select array_agg(d order by d) from (select g::date d from generate_series('2027-01-01'::date, '2027-04-30', '1 day') g) x
           where public._preventivo_toca(pg_temp.prog('mensual', 2, '{}', 15, '2027-01-01'), d))
         = array['2027-01-15', '2027-03-15']::date[], '4.4 El 15, cada 2 meses';
  perform pg_temp.paso('4. fechas');
end $$;

-- 5. Editar la programación rehace los tickets futuros que nadie tocó; el hecho queda
do $$
declare a1 uuid := '36000000-0000-0000-0000-0000000000a1'; prog uuid := current_setting('pruebas.prog')::uuid; r json;
begin
  perform pg_temp.como('36000000-0000-0000-0000-0000000000a3');
  r := public.guardar_preventivo(a1, prog, jsonb_build_object(
    'cliente_id', '36000000-0000-0000-0000-0000000000c1', 'direccion_id', '36000000-0000-0000-0000-0000000000e1',
    'planilla_id', current_setting('pruebas.planilla'), 'asignado_a', '36000000-0000-0000-0000-0000000000a2',
    'frecuencia', 'semanal', 'cada', 1, 'dias', jsonb_build_array(6), 'hora', '08:30', 'minutos', 90,
    'desde', pg_temp.hoy(), 'anticipacion', 14));
  perform pg_temp.yo();
  assert (r ->> 'reemplazados')::int >= 1, '5.1 Rehizo los que no se habían empezado';
  assert exists (select 1 from public.turnos where id = current_setting('pruebas.t1')::uuid and estado = 'realizado'), '5.2 El hecho sigue';
  assert (select bool_and(to_char(inicio at time zone 'America/Montevideo', 'HH24:MI') = '08:30') from public.turnos
           where preventivo_id = prog and estado = 'confirmado'), '5.3 Los nuevos con la hora nueva';
  perform pg_temp.paso('5. editar');
end $$;

-- 6. Tarea diaria (sin sesión): crea lo que falta y avisa; si choca con otro trabajo queda por agendar
do $$
declare a1 uuid := '36000000-0000-0000-0000-0000000000a1'; a2 uuid := '36000000-0000-0000-0000-0000000000a2';
        prog uuid := current_setting('pruebas.prog')::uuid; sab date; avisos int; n int;
begin
  sab := (pg_temp.hoy() + 35) + (6 - extract(dow from pg_temp.hoy() + 35)::int);   -- un sábado dentro de 5 a 6 semanas
  insert into public.turnos (profesional_id, titulo, inicio, fin, asignado_a, estado)
  values (a1, 'Otro trabajo', (sab + time '08:00') at time zone 'America/Montevideo', (sab + time '09:00') at time zone 'America/Montevideo', a2, 'confirmado');
  select count(*) into avisos from public.notificaciones where usuario_id = a2;
  update public.preventivos set anticipacion = 45 where id = prog;
  n := public.preventivos_tarea_diaria();
  assert n >= 3, '6.1 La tarea diaria creó los que faltaban';
  assert (select count(*) from public.notificaciones where usuario_id = a2) > avisos, '6.2 Y le avisó al operario';
  assert exists (select 1 from public.turnos where preventivo_id = prog and preventivo_fecha = sab and estado = 'por_agendar'
                   and nota_estado like 'Chocaba%'), '6.3 El que chocaba quedó por agendar';
  assert public.preventivos_tarea_diaria() = 0, '6.4 Correrla de nuevo no repite';
  perform pg_temp.paso('6. tarea diaria');
end $$;

-- 7. Ticket suelto con planilla; no se cambia la planilla de uno ya completado
do $$
declare a1 uuid := '36000000-0000-0000-0000-0000000000a1'; r json; ok boolean;
begin
  perform pg_temp.como('36000000-0000-0000-0000-0000000000a3');
  r := public.generar_ticket_preventivo(a1, current_setting('pruebas.planilla')::uuid, '36000000-0000-0000-0000-0000000000c1',
         '36000000-0000-0000-0000-0000000000e1', now() + interval '3 days 2 hours', 60, '36000000-0000-0000-0000-0000000000a2', null, 'Revisar bomba');
  assert r ->> 'estado' = 'confirmado', '7.1 Agendado';
  assert exists (select 1 from public.preventivo_registros where turno_id = (r ->> 'id')::uuid and nombre = 'Piscina estándar'), '7.2 Con la planilla';
  assert (public.adjuntar_planilla((r ->> 'id')::uuid, null) ->> 'ok')::boolean, '7.3 Se le puede sacar mientras está vacía';
  ok := false; begin perform public.adjuntar_planilla(current_setting('pruebas.t1')::uuid, null); exception when others then ok := true; end;
  assert ok, '7.4 Con valores cargados no se cambia';
  perform pg_temp.yo();
  perform pg_temp.paso('7. ticket suelto');
end $$;

-- 8. Aislamiento, plan Business y borrar
do $$
declare a1 uuid := '36000000-0000-0000-0000-0000000000a1'; ok boolean; r json; prog uuid := current_setting('pruebas.prog')::uuid;
begin
  perform pg_temp.como('36000000-0000-0000-0000-0000000000a4');
  ok := false; begin perform public.mis_preventivos(a1); exception when others then ok := true; end;
  assert ok, '8.1 Otra cuenta no ve los preventivos';
  assert (select count(*) = 0 from public.preventivo_registros) and (select count(*) = 0 from public.planillas), '8.2 Ni planillas ni registros';
  perform pg_temp.yo();
  update public.planes set plan = 'pro' where usuario_id = a1;
  perform pg_temp.como(a1);
  ok := false; begin perform public.guardar_preventivo(a1, null, '{"cliente_id":"36000000-0000-0000-0000-0000000000c1","frecuencia":"dias","cada":7}');
  exception when others then ok := sqlstate = 'TL001'; end;
  assert ok, '8.3 Sin Business no se programa';
  perform pg_temp.yo();
  update public.planes set plan = 'business' where usuario_id = a1;
  perform pg_temp.como(a1);
  ok := false; begin perform public.borrar_planilla(current_setting('pruebas.planilla')::uuid); exception when others then ok := true; end;
  assert ok, '8.4 No se borra una planilla en uso';
  r := public.borrar_preventivo(prog);
  perform pg_temp.yo();
  assert (r ->> 'borrados')::int > 0, '8.5 Al borrar la programación se van los tickets futuros sin tocar';
  assert exists (select 1 from public.turnos where id = current_setting('pruebas.t1')::uuid and preventivo_id is null), '8.6 El hecho queda, con su planilla';
  assert exists (select 1 from public.preventivo_registros where turno_id = current_setting('pruebas.t1')::uuid), '8.7 (la planilla también)';
  perform pg_temp.paso('8. aislamiento y borrar');
end $$;

do $$
begin
  raise exception 'PRUEBAS OK: % de 8 grupos pasaron. (Este mensaje sale como error a propósito: así se deshace todo y no queda nada guardado.)',
    current_setting('pruebas.n');
end $$;
rollback;
