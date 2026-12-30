-- =====================================================================
--  TaOK! / TaListo!  ·  PRUEBAS de 44_contacto_clientes.sql
--  Producción no recibe teléfono ni mail; Encargado y la cuenta principal sí.
--  NO GUARDA NADA: al final sale el mensaje "PRUEBAS OK" (como error, a propósito).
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
  begin execute q;
  exception when others then
    if sqlerrm not ilike '%' || parte || '%' then raise exception 'Falló distinto: % (esperaba %)', sqlerrm, parte; end if;
    return;
  end;
  raise exception 'Tenía que fallar: %', q;
end $$;
create function pg_temp.ok(b boolean, t text) returns void language plpgsql as $$
begin if b is distinct from true then raise exception 'FALLÓ: %', t; end if; end $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('44000000-0000-0000-0000-0000000000a1', 'duena@cont.test', '{"rol":"profesional","nombre":"Dueña"}'),
  ('44000000-0000-0000-0000-0000000000b1', 'op@cont.test', '{"rol":"profesional","nombre":"Operario"}'),
  ('44000000-0000-0000-0000-0000000000b2', 'enc@cont.test', '{"rol":"profesional","nombre":"Encargado"}');
insert into public.planes (usuario_id, plan, origen, max_cuentas) values ('44000000-0000-0000-0000-0000000000a1', 'business', 'regalo', 9)
on conflict (usuario_id) do update set plan = 'business', origen = 'regalo', max_cuentas = 9, vence_en = null;
select pg_temp.como('44000000-0000-0000-0000-0000000000a1');
select public.crear_mi_empresa('Contacto Prueba');
select pg_temp.yo();
insert into public.miembros (empresa_id, usuario_id, estado) select e.id, u::uuid, 'activo' from public.empresas e, unnest(array['44000000-0000-0000-0000-0000000000b1','44000000-0000-0000-0000-0000000000b2']) u where e.dueno_id = '44000000-0000-0000-0000-0000000000a1';
insert into public.miembros_roles (miembro_id, rol_id) select m.id, r.id from public.miembros m join public.roles_empresa r on r.empresa_id = m.empresa_id
 where (m.usuario_id, r.nombre) in (('44000000-0000-0000-0000-0000000000b1', 'Producción'), ('44000000-0000-0000-0000-0000000000b2', 'Encargado'));
insert into public.clientes (id, profesional_id, nombre, telefono, email, es_empresa) values ('44000000-0000-0000-0000-0000000000c1', '44000000-0000-0000-0000-0000000000a1', 'Farmacia', '099123456', 'f@cliente.test', true);
insert into public.turnos (id, profesional_id, cliente_id, inicio, fin, estado, tipo, titulo, asignado_a)
select ('44000000-0000-0000-0000-00000000000' || n)::uuid, '44000000-0000-0000-0000-0000000000a1', '44000000-0000-0000-0000-0000000000c1', now(), now() + interval '1 hour', 'confirmado', 'trabajo', 'Mantenimiento', ('44000000-0000-0000-0000-0000000000b' || n)::uuid from generate_series(1, 2) n;
insert into public.ordenes (profesional_id, empresa_id, fecha, telefono_contacto, asignado_a, estado)
select '44000000-0000-0000-0000-0000000000a1', '44000000-0000-0000-0000-0000000000c1', (now() at time zone 'America/Montevideo')::date, '099765432', ('44000000-0000-0000-0000-0000000000b' || n)::uuid, 'pendiente' from generate_series(1, 2) n;
insert into public.preventivo_registros (turno_id, profesional_id, nombre, items)
select id, profesional_id, 'Piscina', '[{"id":"i1","tipo":"check","titulo":"Bomba"}]' from public.turnos where profesional_id = '44000000-0000-0000-0000-0000000000a1';
create function pg_temp.mios() returns text language sql as $$ select public.mis_trabajos('44000000-0000-0000-0000-0000000000a1', current_date - 1, current_date + 1)::text $$;

-- 1. Producción: ve el trabajo, sin contacto
select pg_temp.como('44000000-0000-0000-0000-0000000000b1');
select pg_temp.ok(pg_temp.mios() like '%Farmacia%', '1 ve el trabajo');
select pg_temp.ok(pg_temp.mios() not like '%099123456%' and pg_temp.mios() not like '%099765432%', '1 sin teléfonos');
select pg_temp.ok(public.informe_preventivo('44000000-0000-0000-0000-000000000001')::text not similar to '%(099123456|f@cliente.test)%', '1 informe sin contacto');
select pg_temp.ok(public.informe_preventivo('44000000-0000-0000-0000-000000000001') -> 'cliente' ->> 'nombre' = 'Farmacia', '1 informe con nombre');
select pg_temp.ok((select count(*) = 0 from public.clientes), '1 no lee la lista de clientes');
select pg_temp.falla($$select public.informe_preventivo('44000000-0000-0000-0000-000000000002')$$, 'acceso');
-- 2. Encargado y cuenta principal: con contacto
select pg_temp.como('44000000-0000-0000-0000-0000000000b2');
select pg_temp.ok(pg_temp.mios() like '%099123456%' and pg_temp.mios() like '%099765432%', '2 encargado con teléfonos');
select pg_temp.ok(public.informe_preventivo('44000000-0000-0000-0000-000000000002')::text like '%f@cliente.test%', '2 informe con contacto');
select pg_temp.como('44000000-0000-0000-0000-0000000000a1');
select pg_temp.ok(public.informe_preventivo('44000000-0000-0000-0000-000000000001')::text like '%099123456%', '2 cuenta principal');
select pg_temp.yo();
do $$ begin raise exception 'PRUEBAS OK (2 grupos). No se guardó nada.'; end $$;
rollback;
