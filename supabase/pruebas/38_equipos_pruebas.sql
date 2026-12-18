-- =====================================================================
--  TaOK! / TaListo!  ·  PRUEBAS de 38_equipos.sql
--  Equipos con código, una planilla por equipo en cada ticket, cierre,
--  historial e informe por equipo, link del cliente, QR y aislamiento.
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
create function pg_temp.completas(p_items jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(x ->> 'id', case x ->> 'tipo'
           when 'numero' then '{"valor":"5"}'::jsonb
           when 'check' then '{"estado":"ok"}'::jsonb
           when 'opcion' then jsonb_build_object('valor', x -> 'opciones' ->> 0)
           else '{"valor":"listo"}'::jsonb end), '{}'::jsonb)
    from jsonb_array_elements(p_items) x;
$$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('38000000-0000-0000-0000-0000000000a1', 'a1@equipos.test', '{"rol":"profesional","nombre":"Dueño"}'),
  ('38000000-0000-0000-0000-0000000000a4', 'a4@equipos.test', '{"rol":"profesional","nombre":"Ajeno"}');
insert into public.planes (usuario_id, plan, origen) values ('38000000-0000-0000-0000-0000000000a1', 'business', 'regalo')
on conflict (usuario_id) do update set plan = 'business', vence_en = null;
insert into public.clientes (id, profesional_id, nombre) values
  ('38000000-0000-0000-0000-0000000000c1', '38000000-0000-0000-0000-0000000000a1', 'Supermercado de prueba'),
  ('38000000-0000-0000-0000-0000000000c2', '38000000-0000-0000-0000-0000000000a1', 'Otro cliente');
insert into public.direcciones (id, cliente_id, etiqueta, direccion) values
  ('38000000-0000-0000-0000-0000000000e1', '38000000-0000-0000-0000-0000000000c1', 'Local', '18 de Julio 1000');

do $$
declare
  a1 uuid := '38000000-0000-0000-0000-0000000000a1'; a4 uuid := '38000000-0000-0000-0000-0000000000a4';
  c1 uuid := '38000000-0000-0000-0000-0000000000c1'; c2 uuid := '38000000-0000-0000-0000-0000000000c2';
  v_pla uuid; v_tipo uuid; e1 uuid; e2 uuid; e3 uuid; v_prog uuid; t uuid; r1 uuid; r2 uuid; j json; v_tok text; v_qr text; n int;
begin
  -- 1. Tipos y códigos ---------------------------------------------------
  perform pg_temp.como(a1);
  v_pla := public.guardar_planilla(a1, null, 'Aire acondicionado', null, (select items from public.planillas_modelo where slug = 'aire'));
  if json_array_length(public.tipos_equipo(a1)) < 9 then raise exception 'Faltan los tipos de siempre'; end if;
  select id into v_tipo from public.equipo_tipos where profesional_id = a1 and prefijo = 'AA';
  if (select planilla_id from public.equipo_tipos where id = v_tipo) is distinct from v_pla then raise exception 'El tipo AA no tomó la planilla de aire'; end if;
  e1 := (public.guardar_equipo(a1, null, jsonb_build_object('cliente_id', c1, 'direccion_id', '38000000-0000-0000-0000-0000000000e1', 'tipo_id', v_tipo, 'nombre', 'Aire sala')) ->> 'id')::uuid;
  e2 := (public.guardar_equipo(a1, null, jsonb_build_object('cliente_id', c1, 'tipo_id', v_tipo, 'nombre', 'Aire depósito')) ->> 'id')::uuid;
  if (select array_agg(codigo order by codigo) from public.equipos where id in (e1, e2)) <> array['AA-001', 'AA-002'] then raise exception 'Los códigos no salieron AA-001 y AA-002'; end if;
  begin
    perform public.guardar_equipo(a1, null, jsonb_build_object('cliente_id', c1, 'nombre', 'x', 'codigo', 'AA-001'));
    raise exception 'Dejó repetir el código';
  exception when others then if sqlerrm = 'Dejó repetir el código' then raise; end if;
  end;
  e3 := (public.guardar_equipo(a1, null, jsonb_build_object('cliente_id', c2, 'nombre', 'Piscina')) ->> 'id')::uuid;
  if (select codigo from public.equipos where id = e3) <> 'PIS-001' then raise exception 'La piscina no salió PIS-001'; end if;
  perform pg_temp.paso('1 tipos y códigos');

  -- 2. Programación con dos equipos: una planilla por equipo -------------
  begin
    perform public.guardar_preventivo(a1, null, jsonb_build_object('cliente_id', c1, 'frecuencia', 'semanal', 'dias', '[0,1,2,3,4,5,6]'::jsonb,
      'equipos', jsonb_build_array(e1, e3)));
    raise exception 'Dejó programar un equipo de otro cliente';
  exception when others then if sqlerrm = 'Dejó programar un equipo de otro cliente' then raise; end if;
  end;
  v_prog := (public.guardar_preventivo(a1, null, jsonb_build_object('cliente_id', c1, 'frecuencia', 'semanal', 'dias', '[0,1,2,3,4,5,6]'::jsonb,
    'hora', '23:59', 'anticipacion', 2, 'asignado_a', a1, 'equipos', jsonb_build_array(e1, e2))) ->> 'id')::uuid;
  select id into t from public.turnos where preventivo_id = v_prog order by inicio limit 1;
  if t is null then raise exception 'No creó tickets'; end if;
  if (select count(*) from public.equipo_registros where turno_id = t) <> 2 then raise exception 'El ticket no tiene las 2 planillas'; end if;
  if json_array_length(public.planilla_de_turno(t) -> 'equipos') <> 2 then raise exception 'planilla_de_turno no trae los equipos'; end if;
  perform pg_temp.paso('2 programación con equipos');

  -- 3. Guardar por equipo, resumen de la visita y cierre ---------------------
  select id into r1 from public.equipo_registros where turno_id = t and equipo_id = e1;
  select id into r2 from public.equipo_registros where turno_id = t and equipo_id = e2;
  j := public.guardar_planilla_turno(t, '{}'::jsonb, 'General', null,
         jsonb_build_object(r1, jsonb_build_object('respuestas', pg_temp.completas((select items from public.equipo_registros where id = r1)), 'observaciones', 'ok')));
  if jsonb_array_length((j::jsonb) -> 'faltan') = 0 then raise exception 'El resumen no marca lo que falta del AA-002'; end if;
  if not ((j::jsonb) -> 'faltan' ->> 0 like 'AA-002:%') then raise exception 'Lo que falta no dice de qué equipo es'; end if;
  perform pg_temp.yo();
  begin
    update public.turnos set estado = 'realizado' where id = t;
    raise exception 'Dejó cerrar con la planilla incompleta';
  exception when others then if sqlerrm = 'Dejó cerrar con la planilla incompleta' then raise; end if;
  end;
  perform pg_temp.como(a1);
  perform public.guardar_planilla_turno(t, '{}'::jsonb, 'General', null,
    jsonb_build_object(r1, jsonb_build_object('respuestas', (select respuestas from public.equipo_registros where id = r1)),
                       r2, jsonb_build_object('respuestas', pg_temp.completas((select items from public.equipo_registros where id = r2)))));
  if (public.agregar_foto_preventivo(t, a1::text || '/' || t::text || '/f.jpg', null, 'equipo', r1) ->> 'registro')::uuid is distinct from r1 then
    raise exception 'La foto no quedó con su equipo';
  end if;
  perform public.firmar_preventivo(t, a1::text || '/' || t::text || '/firma.png', 'Cliente de prueba');
  perform pg_temp.yo();
  update public.turnos set estado = 'realizado', cerrado_en = now() where id = t;
  perform pg_temp.paso('3 planilla por equipo y cierre');

  -- 4. Historial e informe por equipo --------------------------------------
  perform pg_temp.como(a1);
  j := public.historial_preventivo(a1, current_date - 10, current_date + 10, null, e1);
  if (select count(*) from json_array_elements(j) x where x ->> 'estado' = 'realizado') <> 1 then raise exception 'El historial del equipo no trae el mantenimiento'; end if;
  j := public.informe_preventivo(t, r1);
  if json_array_length(j -> 'equipos') <> 1 or json_array_length(j -> 'fotos') <> 1 then raise exception 'El informe del equipo no filtra bien'; end if;
  if json_array_length(public.informe_preventivo(t) -> 'equipos') <> 2 then raise exception 'El informe de la visita no trae los 2 equipos'; end if;
  perform pg_temp.paso('4 historial e informe');

  -- 5. Link del cliente y QR --------------------------------------------------
  v_tok := public.portal_link(a1, c1) ->> 'token';
  if length(v_tok) <> 32 then raise exception 'El link no tiene el largo esperado'; end if;
  perform pg_temp.yo();   -- el servidor de la app
  j := public.portal_cliente(v_tok);
  if json_array_length(j -> 'equipos') <> 2 or json_array_length(j -> 'visitas') <> 2 then raise exception 'El portal no trae equipos y visitas'; end if;
  if public.portal_informe(v_tok, t, r1) is null then raise exception 'El portal no da el informe'; end if;
  if public.portal_cliente('noexiste-noexiste-noexiste') is not null then raise exception 'Un link inventado anda'; end if;
  select qr into v_qr from public.equipos where id = e1;
  if public.portal_equipo_qr(v_tok, v_qr) is distinct from e1 then raise exception 'El QR no se reconoce con el link'; end if;
  if public.portal_equipo_qr(v_tok, (select qr from public.equipos where id = e3)) is not null then raise exception 'El link ve equipos de otro cliente'; end if;
  perform pg_temp.como(a1);
  if (public.portal_link(a1, c1, true) ->> 'token') = v_tok then raise exception 'El link nuevo es igual al anterior'; end if;
  perform pg_temp.yo();
  if public.portal_cliente(v_tok) is not null then raise exception 'El link viejo sigue andando'; end if;
  perform set_config('role', 'anon', true);
  if (public.equipo_publico(v_qr) ->> 'codigo') <> 'AA-001' then raise exception 'La etiqueta no muestra el código'; end if;
  begin
    perform public.portal_cliente(v_tok);
    raise exception 'Cualquiera puede leer el portal sin pasar por el servidor';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.yo();
  perform pg_temp.paso('5 link del cliente y QR');

  -- 6. Aislamiento ---------------------------------------------------------------
  perform pg_temp.como(a4);
  if public.equipo_por_qr(v_qr) is not null then raise exception 'Otra cuenta ve el equipo por el QR'; end if;
  select count(*) into n from public.equipos;
  if n <> 0 then raise exception 'Otra cuenta ve equipos ajenos'; end if;
  begin
    perform public.guardar_equipo(a1, null, jsonb_build_object('cliente_id', c1, 'nombre', 'x'));
    raise exception 'Otra cuenta carga equipos ajenos';
  exception when others then if sqlerrm = 'Otra cuenta carga equipos ajenos' then raise; end if;
  end;
  begin
    perform count(*) from public.cliente_portales;
    raise exception 'Se ven los links de los clientes';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.yo();
  perform pg_temp.paso('6 aislamiento');

  -- 7. Borrar: con historial queda dado de baja; sin historial se borra -------
  perform pg_temp.como(a1);
  if (public.borrar_equipo(e1) ->> 'dado_de_baja')::boolean is not true then raise exception 'Borró un equipo con historial'; end if;
  if (public.borrar_equipo(e3) ->> 'borrado')::boolean is not true then raise exception 'No borró un equipo sin historial'; end if;
  perform pg_temp.yo();
  perform pg_temp.paso('7 borrar equipos');

  raise exception 'PRUEBAS OK (% grupos). No se guardó nada.', current_setting('pruebas.n');
end $$;

rollback;
