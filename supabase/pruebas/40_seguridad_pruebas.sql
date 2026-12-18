-- =====================================================================
--  TaOK! / TaListo!  ·  PRUEBAS de 40_seguridad.sql
--  Lo que se ve sin cuenta, perfiles y horarios por empresa, configuración
--  pública, avisos al celular solo desde el servidor, reserva de los envíos
--  de WhatsApp y permisos de pg_net.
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
create function pg_temp.sin_cuenta() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('role', 'anon', true);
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

insert into auth.users (id, email, raw_user_meta_data) values
  ('40000000-0000-0000-0000-0000000000a1', 'a1@seguridad.test', '{"rol":"profesional","nombre":"Empresa A"}'),
  ('40000000-0000-0000-0000-0000000000a2', 'a2@seguridad.test', '{"rol":"cliente","nombre":"Empleado de A"}'),
  ('40000000-0000-0000-0000-0000000000b1', 'b1@seguridad.test', '{"rol":"profesional","nombre":"Empresa B"}'),
  ('40000000-0000-0000-0000-0000000000c1', 'c1@seguridad.test', '{"rol":"cliente","nombre":"Cliente"}');
insert into public.planes (usuario_id, plan, origen) values ('40000000-0000-0000-0000-0000000000a1', 'business', 'regalo')
on conflict (usuario_id) do update set plan = 'business', vence_en = null;
update public.profesionales set whatsapp = '59899000001' where id = '40000000-0000-0000-0000-0000000000a1';
insert into public.horarios_trabajo (profesional_id, dia, hora_inicio, hora_fin)
values ('40000000-0000-0000-0000-0000000000a1', 1, '08:00', '17:00');
do $$
declare e uuid;
begin
  insert into public.empresas (dueno_id, nombre) values ('40000000-0000-0000-0000-0000000000a1', 'Empresa A') returning id into e;
  insert into public.miembros (empresa_id, usuario_id, estado) values (e, '40000000-0000-0000-0000-0000000000a2', 'activo');
end $$;
insert into public.push_suscripciones (usuario_id, endpoint, p256dh, auth) values
  ('40000000-0000-0000-0000-0000000000a1', 'https://fcm.googleapis.com/fcm/send/prueba-a1', repeat('k', 60), repeat('x', 16)),
  ('40000000-0000-0000-0000-0000000000b1', 'https://fcm.googleapis.com/fcm/send/prueba-b1', repeat('k', 60), repeat('x', 16));

do $$
declare
  a1 uuid := '40000000-0000-0000-0000-0000000000a1'; a2 uuid := '40000000-0000-0000-0000-0000000000a2';
  b1 uuid := '40000000-0000-0000-0000-0000000000b1'; c1 uuid := '40000000-0000-0000-0000-0000000000c1';
  n int; j json; ok boolean;
begin
  -- 1. Sin cuenta ----------------------------------------------------------
  perform pg_temp.sin_cuenta();
  begin
    perform count(*) from public.profesionales;
    raise exception 'Sin cuenta se leen los perfiles profesionales';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.horarios_trabajo;
    raise exception 'Sin cuenta se leen los horarios';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.configuracion;
    raise exception 'Sin cuenta se lee la configuración entera';
  exception when insufficient_privilege then null;
  end;
  j := public.config_publica();
  if j ->> 'precio_visita' is null and not (j::jsonb ? 'precio_visita') then raise exception 'config_publica no trae el precio de la visita'; end if;
  if j::jsonb ? 'comision_visita' or j::jsonb ? 'actualizado_por' or j::jsonb ? 'trabajo_comision_pct' then
    raise exception 'config_publica muestra datos internos sin cuenta';
  end if;
  perform pg_temp.yo();
  perform pg_temp.paso('1 sin cuenta no se ven perfiles, horarios ni la configuración interna');

  -- 2. Cliente con cuenta ---------------------------------------------------
  perform pg_temp.como(c1);
  select count(*) into n from public.profesionales where id <> c1;
  if n <> 0 then raise exception 'Un cliente ve % perfiles profesionales ajenos', n; end if;
  select count(*) into n from public.horarios_trabajo;
  if n <> 0 then raise exception 'Un cliente ve horarios ajenos'; end if;
  select count(*) into n from public.configuracion;
  if n <> 0 then raise exception 'Un cliente ve la tabla de configuración'; end if;
  if public.config_publica()::jsonb ? 'comision_visita' then raise exception 'Un cliente ve las comisiones'; end if;
  perform pg_temp.yo();
  perform pg_temp.paso('2 un cliente no ve perfiles, horarios ni comisiones');

  -- 3. Profesional, empleado y otra empresa ------------------------------------
  perform pg_temp.como(a1);
  select count(*) into n from public.profesionales where id = a1;
  if n <> 1 then raise exception 'El profesional no ve su propio perfil'; end if;
  if not (public.config_publica()::jsonb ? 'comision_visita') then raise exception 'El profesional no ve las condiciones de Match'; end if;
  perform pg_temp.como(a2);
  select count(*) into n from public.profesionales where id = a1;
  if n <> 1 then raise exception 'El empleado no ve el perfil de su empresa'; end if;
  select count(*) into n from public.horarios_trabajo where profesional_id = a1;
  if n <> 1 then raise exception 'El empleado no ve los horarios de su empresa'; end if;
  if not (public.config_publica()::jsonb ? 'comision_visita') then raise exception 'El empleado no ve las condiciones de Match'; end if;
  perform pg_temp.como(b1);
  select count(*) into n from public.profesionales where id = a1;
  if n <> 0 then raise exception 'Otra empresa ve el perfil de A'; end if;
  select count(*) into n from public.horarios_trabajo where profesional_id = a1;
  if n <> 0 then raise exception 'Otra empresa ve los horarios de A'; end if;
  perform pg_temp.yo();
  perform pg_temp.paso('3 cada uno ve su perfil y el de su empresa, no el de otras');

  -- 4. Administrador ----------------------------------------------------------
  update public.perfiles set es_admin = true where id = b1;
  perform pg_temp.como(b1);
  select count(*) into n from public.configuracion;
  if n <> 1 then raise exception 'El administrador no ve la configuración'; end if;
  select count(*) into n from public.profesionales;
  if n < 2 then raise exception 'El administrador no ve todos los perfiles'; end if;
  perform pg_temp.yo();
  update public.perfiles set es_admin = false where id = b1;
  perform pg_temp.paso('4 el administrador ve todo');

  -- 5. Avisos al celular --------------------------------------------------------
  if has_function_privilege('authenticated', 'public.avisos_para_push()', 'execute')
     or has_function_privilege('authenticated', 'public.avisos_para_push_de(uuid)', 'execute')
     or has_function_privilege('anon', 'public.avisos_para_push_de(uuid)', 'execute') then
    raise exception 'Los datos de los celulares se pueden pedir desde el navegador';
  end if;
  if not has_function_privilege('service_role', 'public.avisos_para_push_de(uuid)', 'execute') then
    raise exception 'El servidor no puede pedir los avisos';
  end if;
  perform pg_temp.como(b1);
  perform public.quitar_suscripcion_push('https://fcm.googleapis.com/fcm/send/prueba-a1');
  perform public.quitar_suscripcion_push('https://fcm.googleapis.com/fcm/send/prueba-b1');
  perform pg_temp.yo();
  if not exists (select 1 from public.push_suscripciones where endpoint = 'https://fcm.googleapis.com/fcm/send/prueba-a1') then
    raise exception 'Un usuario borró la suscripción de otro';
  end if;
  if exists (select 1 from public.push_suscripciones where endpoint = 'https://fcm.googleapis.com/fcm/send/prueba-b1') then
    raise exception 'Un usuario no pudo borrar su propia suscripción';
  end if;
  insert into public.notificaciones (usuario_id, creado_por, tipo, titulo) values (a1, b1, 'prueba', 'Aviso de prueba');
  j := public.avisos_para_push_de(b1);
  if json_array_length(j) <> 1 or json_array_length(j -> 0 -> 'subs') <> 1 then raise exception 'avisos_para_push_de no devolvió el aviso con su celular: %', j; end if;
  if json_array_length(public.avisos_para_push_de(b1)) <> 0 then raise exception 'El mismo aviso salió dos veces'; end if;
  perform pg_temp.paso('5 avisos al celular solo desde el servidor y suscripciones propias');

  -- 6. Reserva de los envíos de WhatsApp -------------------------------------------
  insert into public.wa_salida (usuario_id, texto) values (c1, 'Mensaje de prueba');
  select count(*) into n from public.wa_tomar_salida(30) t where t.texto = 'Mensaje de prueba';
  if n <> 1 then raise exception 'No se tomó el mensaje pendiente'; end if;
  select count(*) into n from public.wa_tomar_salida(30) t where t.texto = 'Mensaje de prueba';
  if n <> 0 then raise exception 'Una segunda llamada volvió a tomar el mismo mensaje'; end if;
  update public.wa_salida set tomado_en = now() - interval '6 minutes' where texto = 'Mensaje de prueba';
  select count(*) into n from public.wa_tomar_salida(30) t where t.texto = 'Mensaje de prueba';
  if n <> 1 then raise exception 'El mensaje no se reintentó después de la reserva'; end if;
  if position('Authorization' in (select prosrc from pg_proc where oid = 'public._wa_despertar()'::regprocedure)) = 0 then
    raise exception 'La base despierta los envíos sin su llave';
  end if;
  perform pg_temp.paso('6 cada envío de WhatsApp se toma una sola vez');

  -- 7. pg_net -------------------------------------------------------------------
  if to_regnamespace('net') is not null then
    select bool_or(has_function_privilege(r, p.oid, 'execute')) into ok
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace, unnest(array['anon', 'authenticated']) r
     where s.nspname = 'net';
    if ok then
      raise notice 'AVISO: anon o authenticated todavía pueden usar pg_net (los permisos los dio otro usuario de Supabase)';
    end if;
  end if;
  perform pg_temp.paso('7 permisos de pg_net revisados');

  raise exception 'PRUEBAS OK (% grupos). No se guardó nada.', current_setting('pruebas.n');
end $$;
rollback;
