-- =====================================================================
--  TaListo!  ·  PRUEBAS de 37_preventivo_informe.sql
--  Fotos de evidencia, materiales usados, firma del cliente para cerrar,
--  informe del ticket e historial de mantenimientos.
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
-- respuestas completas: todo OK y los números en 5
create function pg_temp.completas(p_items jsonb) returns jsonb language sql as $$
  select jsonb_object_agg(x ->> 'id', case x ->> 'tipo'
           when 'numero' then '{"valor":"5"}'::jsonb
           when 'check' then '{"estado":"ok"}'::jsonb
           when 'opcion' then jsonb_build_object('valor', x -> 'opciones' ->> 0)
           else '{"valor":"listo"}'::jsonb end)
    from jsonb_array_elements(p_items) x;
$$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('37000000-0000-0000-0000-0000000000a1', 'a1@informe.test', '{"rol":"profesional","nombre":"Dueño"}'),
  ('37000000-0000-0000-0000-0000000000a2', 'a2@informe.test', '{"rol":"profesional","nombre":"Operario"}'),
  ('37000000-0000-0000-0000-0000000000a3', 'a3@informe.test', '{"rol":"profesional","nombre":"Coordina"}'),
  ('37000000-0000-0000-0000-0000000000a4', 'a4@informe.test', '{"rol":"profesional","nombre":"Ajeno"}');
insert into public.planes (usuario_id, plan, origen) values ('37000000-0000-0000-0000-0000000000a1', 'business', 'regalo')
on conflict (usuario_id) do update set plan = 'business', vence_en = null;
select pg_temp.como('37000000-0000-0000-0000-0000000000a1');
select public.crear_mi_empresa('Alarmas de prueba');
insert into public.clientes (id, profesional_id, nombre, email) values
  ('37000000-0000-0000-0000-0000000000c1', '37000000-0000-0000-0000-0000000000a1', 'Farmacia Centro', 'farmacia@cliente.test'),
  ('37000000-0000-0000-0000-0000000000c2', '37000000-0000-0000-0000-0000000000a1', 'Casa Pérez', null);
insert into public.direcciones (id, cliente_id, etiqueta, direccion) values
  ('37000000-0000-0000-0000-0000000000e1', '37000000-0000-0000-0000-0000000000c1', 'Local', '18 de Julio 1000'),
  ('37000000-0000-0000-0000-0000000000e2', '37000000-0000-0000-0000-0000000000c2', 'Casa', 'Av. Italia 2000');
select pg_temp.yo();
insert into public.miembros (empresa_id, usuario_id)
select e.id, u from public.empresas e, unnest(array['37000000-0000-0000-0000-0000000000a2', '37000000-0000-0000-0000-0000000000a3']::uuid[]) u
 where e.dueno_id = '37000000-0000-0000-0000-0000000000a1';
insert into public.miembros_roles (miembro_id, rol_id)
select m.id, r.id from public.miembros m join public.roles_empresa r on r.empresa_id = m.empresa_id
 where (m.usuario_id = '37000000-0000-0000-0000-0000000000a2' and r.nombre = 'Producción')
    or (m.usuario_id = '37000000-0000-0000-0000-0000000000a3' and r.nombre = 'Administración');

-- Planilla y dos tickets del operario (uno por cliente)
do $$
declare a1 uuid := '37000000-0000-0000-0000-0000000000a1'; pl uuid; r json; r2 json;
begin
  perform pg_temp.como(a1);
  pl := public.guardar_planilla(a1, null, 'Alarma', null, (select items from public.planillas_modelo where slug = 'alarmas'), true);
  perform pg_temp.como('37000000-0000-0000-0000-0000000000a3');
  r := public.generar_ticket_preventivo(a1, pl, '37000000-0000-0000-0000-0000000000c1', '37000000-0000-0000-0000-0000000000e1',
         now() - interval '1 hour', 60, '37000000-0000-0000-0000-0000000000a2', null, 'Revisión mensual');
  r2 := public.generar_ticket_preventivo(a1, pl, '37000000-0000-0000-0000-0000000000c2', '37000000-0000-0000-0000-0000000000e2',
         now() + interval '2 days', 60, '37000000-0000-0000-0000-0000000000a2', null, null);
  perform set_config('pruebas.t1', r ->> 'id', true);
  perform set_config('pruebas.t2', r2 ->> 'id', true);
  perform pg_temp.yo();
end $$;

-- 1. Fotos: el operario las sube a su ticket; nadie más; con la ruta del ticket
do $$
declare a1 uuid := '37000000-0000-0000-0000-0000000000a1'; t1 uuid := current_setting('pruebas.t1')::uuid;
        t2 uuid := current_setting('pruebas.t2')::uuid; base text; f json; item text; ok boolean; ruta text;
begin
  base := a1::text || '/' || t1::text || '/';
  select x ->> 'id' into item from public.preventivo_registros r, jsonb_array_elements(r.items) x where r.turno_id = t1 limit 1;
  perform pg_temp.como('37000000-0000-0000-0000-0000000000a2');
  assert public._archivo_preventivo(base || 'foto1.jpg', true), '1.1 Puede subir archivos a la carpeta de su ticket';
  assert not public._archivo_preventivo(a1::text || '/' || gen_random_uuid() || '/x.jpg', false), '1.2 Ni ver carpetas que no son tickets';
  assert not public._archivo_preventivo(base || 'sub/x.jpg', true), '1.3 Ni subcarpetas';
  f := public.agregar_foto_preventivo(t1, base || 'foto1.jpg', item, '  Panel antes  ');
  assert f ->> 'item' = item and f ->> 'nota' = 'Panel antes' and f ->> 'id' is not null, '1.4 Foto del ítem con su nota';
  f := public.agregar_foto_preventivo(t1, base || 'foto2.jpg', 'no-existe', null);
  assert f ->> 'item' is null, '1.5 Un ítem que no existe queda como foto general';
  ok := false; begin perform public.agregar_foto_preventivo(t1, a1::text || '/' || t2::text || '/x.jpg'); exception when others then ok := true; end;
  assert ok, '1.6 No acepta la ruta de otro ticket';
  ok := false; begin perform public.agregar_foto_preventivo(t1, base || '../x.jpg'); exception when others then ok := true; end;
  assert ok, '1.7 Ni rutas con ..';
  ruta := public.quitar_foto_preventivo(t1, f ->> 'id');
  assert ruta = base || 'foto2.jpg', '1.8 Quitar devuelve la ruta para borrar el archivo';
  assert (select jsonb_array_length(fotos) = 1 from public.preventivo_registros where turno_id = t1), '1.9 Queda una foto';
  perform public.nota_foto_preventivo(t1, (select fotos -> 0 ->> 'id' from public.preventivo_registros where turno_id = t1), 'Panel limpio');
  assert (select fotos -> 0 ->> 'nota' = 'Panel limpio' from public.preventivo_registros where turno_id = t1), '1.10 Se le cambia la nota';
  perform pg_temp.como('37000000-0000-0000-0000-0000000000a4');
  assert not public._archivo_preventivo(base || 'foto1.jpg', false), '1.11 Otra cuenta no ve las fotos';
  ok := false; begin perform public.agregar_foto_preventivo(t1, base || 'foto3.jpg'); exception when others then ok := true; end;
  assert ok, '1.12 Ni las agrega';
  perform pg_temp.yo();
  perform pg_temp.paso('1. fotos');
end $$;

-- 2. Materiales usados: se limpian y no se pierden si la app vieja guarda sin ellos
do $$
declare t1 uuid := current_setting('pruebas.t1')::uuid; it jsonb; m jsonb;
begin
  select items into it from public.preventivo_registros where turno_id = t1;
  perform pg_temp.como('37000000-0000-0000-0000-0000000000a2');
  perform public.guardar_planilla_turno(t1, pg_temp.completas(it), 'Se cambió la batería',
    '[{"item":"  Batería   12V 7Ah ","cantidad":"1","unidad":"u"},{"item":"Cable UTP","cantidad":"3,5","unidad":"m"},{"item":"  "},"x"]');
  select materiales into m from public.preventivo_registros where turno_id = t1;
  assert jsonb_array_length(m) = 2, '2.1 Dos materiales (los vacíos no)';
  assert m -> 0 ->> 'item' = 'Batería 12V 7Ah' and (m -> 1 ->> 'cantidad')::numeric = 3.5 and m -> 1 ->> 'unidad' = 'm', '2.2 Limpios, con coma decimal';
  perform public.guardar_planilla_turno(t1, pg_temp.completas(it), 'Se cambió la batería');
  assert (select jsonb_array_length(materiales) = 2 from public.preventivo_registros where turno_id = t1), '2.3 Guardar sin materiales no los borra';
  perform pg_temp.yo();
  perform pg_temp.paso('2. materiales');
end $$;

-- 3. Firma del cliente: sin firma (o sin motivo) no se cierra
do $$
declare a1 uuid := '37000000-0000-0000-0000-0000000000a1'; t1 uuid := current_setting('pruebas.t1')::uuid; ok boolean; msg text; r json;
begin
  perform pg_temp.como('37000000-0000-0000-0000-0000000000a2');
  perform public.iniciar_trabajo('turno', t1);
  ok := false;
  begin perform public.terminar_trabajo('turno', t1, 'finalizado', 'Mantenimiento completo'); exception when others then ok := true; msg := sqlerrm; end;
  assert ok and msg like 'Falta la firma%', '3.1 Planilla completa pero sin firma: no cierra';
  ok := false; begin perform public.firmar_preventivo(t1, a1::text || '/' || t1::text || '/firma.png', ' '); exception when others then ok := true; end;
  assert ok, '3.2 La firma pide aclaración';
  ok := false; begin perform public.sin_firma_preventivo(t1, 'no'); exception when others then ok := true; end;
  assert ok, '3.3 Sin firma pide un motivo';
  perform public.sin_firma_preventivo(t1, 'No había nadie en el local');
  r := public.firmar_preventivo(t1, a1::text || '/' || t1::text || '/firma.png', '  María   Gómez ', '1.234.567-8');
  assert r ->> 'firma_nombre' = 'María Gómez', '3.4 Firma con aclaración';
  assert (select sin_firma_motivo is null and firma_documento = '1.234.567-8' and firmado_en is not null
            from public.preventivo_registros where turno_id = t1), '3.5 La firma reemplaza al motivo';
  perform public.terminar_trabajo('turno', t1, 'finalizado', 'Mantenimiento completo');
  ok := false; begin perform public.agregar_foto_preventivo(t1, a1::text || '/' || t1::text || '/tarde.jpg'); exception when others then ok := true; end;
  assert ok, '3.6 Cerrado, el operario ya no agrega fotos';
  assert not public._archivo_preventivo(a1::text || '/' || t1::text || '/tarde.jpg', true), '3.7 Ni sube archivos';
  assert public._archivo_preventivo(a1::text || '/' || t1::text || '/firma.png', false), '3.8 Pero los sigue viendo';
  perform pg_temp.como('37000000-0000-0000-0000-0000000000a3');
  perform public.agregar_foto_preventivo(t1, a1::text || '/' || t1::text || '/oficina.jpg', null, 'Agregada por oficina');
  perform pg_temp.yo();
  assert (select estado = 'realizado' from public.turnos where id = t1), '3.9 Cerrado';
  perform pg_temp.paso('3. firma');
end $$;

-- 4. Informe para el cliente e historial
do $$
declare a1 uuid := '37000000-0000-0000-0000-0000000000a1'; t1 uuid := current_setting('pruebas.t1')::uuid; i json; h json; ok boolean;
begin
  perform pg_temp.como('37000000-0000-0000-0000-0000000000a2');
  i := public.informe_preventivo(t1);
  assert i -> 'cliente' ->> 'nombre' = 'Farmacia Centro' and i -> 'cliente' ->> 'email' = 'farmacia@cliente.test', '4.1 Con el cliente';
  assert i ->> 'direccion' like '%18 de Julio%' and i ->> 'resolucion' = 'Mantenimiento completo', '4.2 Dirección y detalle técnico';
  assert json_array_length(i -> 'materiales') = 2 and json_array_length(i -> 'fotos') = 2, '4.3 Materiales y fotos';
  assert i ->> 'firma_nombre' = 'María Gómez' and json_array_length(i -> 'stock_usado') = 0, '4.4 Firma; sin stock';
  assert (public.planilla_de_turno(t1) ->> 'firma_nombre') = 'María Gómez', '4.5 La planilla también trae la firma';
  perform pg_temp.como('37000000-0000-0000-0000-0000000000a3');
  h := public.historial_preventivo(a1, pg_temp.hoy() - 30, pg_temp.hoy() + 30, null);
  assert json_array_length(h) = 2, '4.6 Historial de la empresa: 2 mantenimientos';
  h := public.historial_preventivo(a1, pg_temp.hoy() - 30, pg_temp.hoy() + 30, '37000000-0000-0000-0000-0000000000c1');
  assert json_array_length(h) = 1 and h -> 0 ->> 'firma_nombre' = 'María Gómez' and (h -> 0 ->> 'fotos')::int = 2
         and json_array_length(h -> 0 -> 'materiales') = 2, '4.7 Del cliente, con firma, fotos y materiales';
  assert (public.resultados_preventivos(a1, pg_temp.hoy() - 30, pg_temp.hoy() + 30, null) -> 0 ->> 'firmado') is not null, '4.8 Resultados dice si firmó';
  perform pg_temp.como('37000000-0000-0000-0000-0000000000a2');
  ok := false; begin perform public.historial_preventivo(a1, pg_temp.hoy() - 30, pg_temp.hoy(), null); exception when others then ok := true; end;
  assert ok, '4.9 El operario no ve el historial de toda la empresa';
  perform pg_temp.como('37000000-0000-0000-0000-0000000000a4');
  ok := false; begin perform public.informe_preventivo(t1); exception when others then ok := true; end;
  assert ok, '4.10 Otra cuenta no ve el informe';
  ok := false; begin perform public.historial_preventivo(a1, pg_temp.hoy() - 30, pg_temp.hoy(), null); exception when others then ok := true; end;
  assert ok, '4.11 Ni el historial';
  perform pg_temp.yo();
  perform pg_temp.paso('4. informe e historial');
end $$;

do $$
begin
  raise exception 'PRUEBAS OK: % de 4 grupos pasaron. (Este mensaje sale como error a propósito: así se deshace todo y no queda nada guardado.)',
    current_setting('pruebas.n');
end $$;
rollback;
