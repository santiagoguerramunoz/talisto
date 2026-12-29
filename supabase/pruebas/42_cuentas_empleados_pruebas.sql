-- =====================================================================
--  TaOK! / TaListo!  ·  PRUEBAS de 42_cuentas_empleados.sql
--  Quién puede crear cuentas, plan, cupo, usuario repetido, contraseña,
--  permisos de la cuenta nueva y aislamiento entre empresas.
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
create function pg_temp.falla(q text, parte text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    if sqlerrm not ilike '%' || parte || '%' then raise exception 'Falló distinto: % (esperaba %)', sqlerrm, parte; end if;
    return;
  end;
  raise exception 'Tenía que fallar: %', q;
end $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('42000000-0000-0000-0000-0000000000a1', 'a1@cuentas.test', '{"rol":"profesional","nombre":"Dueña"}'),
  ('42000000-0000-0000-0000-0000000000a2', 'a2@cuentas.test', '{"rol":"profesional","nombre":"Otro dueño"}'),
  ('42000000-0000-0000-0000-0000000000e1', 'juan.perez@equipo.taok.uy', '{"rol":"profesional","nombre":"Juan Pérez"}'),
  ('42000000-0000-0000-0000-0000000000e2', 'ana@equipo.taok.uy', '{"rol":"profesional","nombre":"Ana"}'),
  ('42000000-0000-0000-0000-0000000000e3', 'invitado@cuentas.test', '{"rol":"profesional","nombre":"Invitado"}');
insert into public.planes (usuario_id, plan, origen, max_cuentas) values
  ('42000000-0000-0000-0000-0000000000a1', 'business', 'regalo', 2), ('42000000-0000-0000-0000-0000000000a2', 'business', 'regalo', 5)
on conflict (usuario_id) do update set plan = 'business', vence_en = null, max_cuentas = excluded.max_cuentas;

do $$
declare
  a1 uuid := '42000000-0000-0000-0000-0000000000a1'; a2 uuid := '42000000-0000-0000-0000-0000000000a2';
  e1 uuid := '42000000-0000-0000-0000-0000000000e1'; e2 uuid := '42000000-0000-0000-0000-0000000000e2'; e3 uuid := '42000000-0000-0000-0000-0000000000e3';
  emp uuid; emp2 uuid; rol uuid; rol2 uuid; m1 uuid; m3 uuid; j json; cli uuid;
begin
  perform pg_temp.como(a2); emp2 := public.crear_mi_empresa('Otra');
  select id into rol2 from public.roles_empresa where empresa_id = emp2 and nombre = 'Producción';
  perform pg_temp.como(a1); emp := public.crear_mi_empresa('Instalaciones');
  select id into rol from public.roles_empresa where empresa_id = emp and nombre = 'Producción';
  insert into public.clientes (profesional_id, nombre) values (a1, 'Cliente reservado') returning id into cli;

  -- Quién puede y con qué datos
  perform public.revisar_cuenta_equipo(emp, 'juan.perez', array[rol]);
  perform pg_temp.falla(format('select public.revisar_cuenta_equipo(%L, %L, array[%L]::uuid[])', emp, 'Juan Pérez', rol), '4 a 30');
  perform pg_temp.falla(format('select public.revisar_cuenta_equipo(%L, %L, array[]::uuid[])', emp, 'juan.perez'), 'al menos un rol');
  perform pg_temp.falla(format('select public.revisar_cuenta_equipo(%L, %L, array[%L]::uuid[])', emp, 'juan.perez', rol2), 'no son de esta empresa');
  perform pg_temp.falla(format('select public.revisar_cuenta_equipo(%L, %L, array[%L]::uuid[])', emp2, 'juan.perez', rol2), 'No tenés permiso');
  -- El alta es solo del servidor, y la tabla no se lee
  perform pg_temp.falla(format('select public.alta_cuenta_equipo(%L, %L, %L, array[%L]::uuid[], %L)', emp, e1, 'juan.perez', rol, a1), 'permission denied');
  perform pg_temp.falla('select * from public.cuentas_empresa', 'permission denied');

  perform pg_temp.yo();
  m1 := public.alta_cuenta_equipo(emp, e1, 'juan.perez', array[rol], a1);
  if (select activo from public.profesionales where id = e1) then raise exception 'La cuenta de la empresa no tiene que aparecer en Match'; end if;
  perform pg_temp.como(a1);
  perform pg_temp.falla(format('select public.revisar_cuenta_equipo(%L, %L, array[%L]::uuid[])', emp, 'juan.perez', rol), 'ya está en uso');
  if public.usuarios_equipo(emp) ->> e1::text is distinct from 'juan.perez' then raise exception 'No se ve el usuario'; end if;
  if public.cuenta_gestionable(m1) <> e1 then raise exception 'La dueña tiene que poder cambiar la contraseña'; end if;

  -- La cuenta nueva: trabaja en la empresa con su rol y nada más
  perform pg_temp.como(e1);
  j := public.mi_cuenta_empresa();
  if j ->> 'empresa_id' <> emp::text then raise exception 'mi_cuenta_empresa mal: %', j; end if;
  if (public.mis_empresas() -> 0 ->> 'activa')::boolean is not true then raise exception 'Tendría que poder entrar'; end if;
  if exists (select 1 from public.clientes where id = cli) then raise exception 'Producción no puede ver los clientes'; end if;
  perform pg_temp.falla(format('select public.cuenta_gestionable(%L)', m1), 'No podés cambiar');
  perform pg_temp.falla(format('select public.usuarios_equipo(%L)', emp), 'No tenés permiso');
  perform pg_temp.falla(format('select public.revisar_cuenta_equipo(%L, %L, array[%L]::uuid[])', emp, 'otra.cuenta', rol), 'No tenés permiso');

  -- Otra empresa no toca esta cuenta
  perform pg_temp.como(a2);
  perform pg_temp.falla(format('select public.cuenta_gestionable(%L)', m1), 'No podés cambiar');
  perform pg_temp.falla(format('select public.usuarios_equipo(%L)', emp), 'No tenés permiso');

  -- A un invitado con cuenta propia no se le cambia la contraseña
  perform pg_temp.yo();
  insert into public.miembros (empresa_id, usuario_id) values (emp, e3) returning id into m3;
  perform pg_temp.como(a1);
  perform pg_temp.falla(format('select public.cuenta_gestionable(%L)', m3), 'No podés cambiar');
  -- Cupo lleno (2)
  perform pg_temp.falla(format('select public.revisar_cuenta_equipo(%L, %L, array[%L]::uuid[])', emp, 'ana.lopez', rol), 'máximo de su plan');
  perform pg_temp.yo();
  perform pg_temp.falla(format('select public.alta_cuenta_equipo(%L, %L, %L, array[%L]::uuid[], %L)', emp, e2, 'ana.lopez', rol, a1), 'máximo de su plan');

  -- Bloqueada: no entra. Quitada: tampoco, ni se le cambia la contraseña
  perform pg_temp.como(a1); update public.miembros set estado = 'bloqueado' where id = m1;
  perform pg_temp.como(e1);
  if public.mis_empresas() -> 0 ->> 'estado' <> 'bloqueado' then raise exception 'Tendría que figurar bloqueada'; end if;
  perform pg_temp.como(a1); delete from public.miembros where id = m1;
  perform pg_temp.falla(format('select public.cuenta_gestionable(%L)', m1), 'No podés cambiar');
  perform pg_temp.falla(format('select public.revisar_cuenta_equipo(%L, %L, array[%L]::uuid[])', emp, 'juan.perez', rol), 'ya está en uso');
  perform pg_temp.como(e1);
  if json_array_length(public.mis_empresas()) <> 0 or public.mi_cuenta_empresa() is null then raise exception 'La cuenta quitada tiene que quedar sin empresa'; end if;

  -- Con Pro solo se invita
  perform pg_temp.yo(); update public.planes set plan = 'pro' where usuario_id = a1;
  perform pg_temp.como(a1);
  perform pg_temp.falla(format('select public.revisar_cuenta_equipo(%L, %L, array[%L]::uuid[])', emp, 'ana.lopez', rol), 'plan Business');
  perform pg_temp.yo();
  raise exception 'PRUEBAS OK (42: cuentas de empleados)';
end $$;
rollback;
