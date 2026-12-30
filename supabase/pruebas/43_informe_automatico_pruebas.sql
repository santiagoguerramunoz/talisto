-- =====================================================================
--  TaOK! / TaListo!  ·  PRUEBAS de 43_informe_automatico.sql
--  Permisos, validaciones, quién recibe, cierre del ticket, reintentos,
--  reenvío y aislamiento entre empresas.
--  Se corre en Supabase > SQL Editor (o con psql). NO GUARDA NADA y no manda
--  nada: al final sale el mensaje "PRUEBAS OK" (como error, a propósito).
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
  ('43000000-0000-0000-0000-0000000000a1', 'duena@inf.test', '{"rol":"profesional","nombre":"Dueña"}'),
  ('43000000-0000-0000-0000-0000000000a2', 'otro@inf.test', '{"rol":"profesional","nombre":"Otro"}'),
  ('43000000-0000-0000-0000-0000000000b1', 'gerente@inf.test', '{"rol":"profesional","nombre":"Gerente"}'),
  ('43000000-0000-0000-0000-0000000000b2', 'admi@inf.test', '{"rol":"profesional","nombre":"Admi"}'),
  ('43000000-0000-0000-0000-0000000000b3', 'operario@inf.test', '{"rol":"profesional","nombre":"Operario"}'),
  ('43000000-0000-0000-0000-0000000000b4', 'admi2@equipo.taok.uy', '{"rol":"profesional","nombre":"Admi con usuario"}');
insert into public.planes (usuario_id, plan, origen, max_cuentas) values
  ('43000000-0000-0000-0000-0000000000a1', 'business', 'regalo', 9), ('43000000-0000-0000-0000-0000000000a2', 'business', 'regalo', 9)
on conflict (usuario_id) do update set plan = 'business', origen = 'regalo', max_cuentas = 9, vence_en = null;
select pg_temp.como('43000000-0000-0000-0000-0000000000a1');
select public.crear_mi_empresa('Climatec Prueba');
select pg_temp.yo();
insert into public.miembros (empresa_id, usuario_id, estado)
select e.id, u::uuid, 'activo' from public.empresas e, unnest(array['43000000-0000-0000-0000-0000000000b1','43000000-0000-0000-0000-0000000000b2','43000000-0000-0000-0000-0000000000b3','43000000-0000-0000-0000-0000000000b4']) u
 where e.dueno_id = '43000000-0000-0000-0000-0000000000a1';
insert into public.miembros_roles (miembro_id, rol_id)
select m.id, r.id from public.miembros m join public.roles_empresa r on r.empresa_id = m.empresa_id
 where (m.usuario_id, r.nombre) in (('43000000-0000-0000-0000-0000000000b1', 'Gerencia general'), ('43000000-0000-0000-0000-0000000000b2', 'Administración'),
                                    ('43000000-0000-0000-0000-0000000000b3', 'Producción'), ('43000000-0000-0000-0000-0000000000b4', 'Administración'));
insert into public.cuentas_empresa (usuario_id, empresa_id, usuario) select '43000000-0000-0000-0000-0000000000b4', id, 'admi2' from public.empresas where dueno_id = '43000000-0000-0000-0000-0000000000a1';
insert into public.clientes (id, profesional_id, nombre, telefono, email) values
  ('43000000-0000-0000-0000-0000000000c1', '43000000-0000-0000-0000-0000000000a1', 'Farmacia', '099 123 456', 'Farmacia@Cliente.test '),
  ('43000000-0000-0000-0000-0000000000c2', '43000000-0000-0000-0000-0000000000a1', 'Sin datos', null, null);

create function pg_temp.conf(extra jsonb) returns text language sql as $$
  select format('select public.informe_config_guardar(%L, %L)', '43000000-0000-0000-0000-0000000000a1', (jsonb_build_object('activo', true, 'correo', 'taok', 'emails', '["Extra@inf.test"]'::jsonb,
    'roles', (select jsonb_agg(id) from public.roles_empresa r where nombre in ('Gerencia general', 'Administración') and empresa_id = (select id from public.empresas where dueno_id = '43000000-0000-0000-0000-0000000000a1'))) || extra)::text) $$;
create temp table q (k text, v text); grant all on q to public;
insert into q values ('ok', pg_temp.conf('{}')), ('malmail', pg_temp.conf('{"emails":["no es mail"]}')), ('sinclave', pg_temp.conf('{"correo":"propio","smtp_host":"smtp.gmail.com","smtp_usuario":"x","smtp_de":"x@gmail.com"}')),
  ('host', pg_temp.conf('{"correo":"propio","smtp_host":"127.0.0.1","smtp_usuario":"x","smtp_de":"x@gmail.com"}')), ('nada', pg_temp.conf('{"correo":"no"}')), ('wa', pg_temp.conf('{"whatsapp":true,"wa_numero":"+59899000111"}')),
  ('nadie', pg_temp.conf('{"al_cliente":false,"a_la_empresa":false}'));
create function pg_temp.q(x text) returns text language sql as $$ select v from q where k = x $$;

-- la cola de verdad no participa de la prueba (al final se deshace)
delete from public.informe_envios;

-- 1. Quién la configura y qué no se acepta
select pg_temp.como('43000000-0000-0000-0000-0000000000b3');
select pg_temp.falla(pg_temp.q('ok'), 'cuenta principal');
select pg_temp.falla($$select public.informe_config_ver('43000000-0000-0000-0000-0000000000a1')$$, 'cuenta principal');
select pg_temp.falla($$select * from public.informe_claves$$, 'permission denied');
select pg_temp.falla($$select * from public.informe_envios$$, 'permission denied');
select pg_temp.falla($$select public.informe_tomar()$$, 'permission denied');
select pg_temp.como('43000000-0000-0000-0000-0000000000a2');
select pg_temp.falla(pg_temp.q('ok'), 'cuenta principal');
select pg_temp.como('43000000-0000-0000-0000-0000000000a1');
select pg_temp.falla(pg_temp.q('malmail'), 'mal escrito');
select pg_temp.falla(pg_temp.q('sinclave'), 'Falta la contraseña');
select pg_temp.falla(pg_temp.q('host'), 'servidor de salida');
select pg_temp.falla(pg_temp.q('nada'), 'al menos una forma');
select pg_temp.falla(pg_temp.q('wa'), 'Falta la clave de WhatsApp');
select pg_temp.falla(pg_temp.q('nadie'), 'a quién le llega');

-- 2. Apagado: al cerrar no se anota nada
select pg_temp.yo();
create function pg_temp.ticket(n uuid, cli uuid, h int, con_planilla boolean default true) returns void language plpgsql as $$
begin
  insert into public.turnos (id, profesional_id, cliente_id, inicio, fin, estado, tipo, titulo, asignado_a)
  values (n, '43000000-0000-0000-0000-0000000000a1', cli, now() + make_interval(hours => h), now() + make_interval(hours => h + 1), 'confirmado', 'trabajo', 'Mantenimiento', '43000000-0000-0000-0000-0000000000b3');
  if con_planilla then
    insert into public.preventivo_registros (turno_id, profesional_id, nombre, items, respuestas, sin_firma_motivo)
    values (n, '43000000-0000-0000-0000-0000000000a1', 'Piscina', '[{"id":"i1","tipo":"check","titulo":"Bomba","obligatorio":true}]', '{"i1":{"estado":"ok"}}', 'no había nadie');
  end if;
end $$;
select pg_temp.ticket('43000000-0000-0000-0000-000000000001', '43000000-0000-0000-0000-0000000000c1', 1);
update public.turnos set estado = 'realizado' where id = '43000000-0000-0000-0000-000000000001';
select pg_temp.ok((select count(*) = 0 from public.informe_envios where cuenta_id = '43000000-0000-0000-0000-0000000000a1'), '2 apagado no anota');

-- 3. Prendido: cliente + dueña + gerencia + administración + extra. El operario no, y la cuenta con usuario tampoco
select pg_temp.como('43000000-0000-0000-0000-0000000000a1');
do $$ begin execute pg_temp.q('ok'); end $$;
select pg_temp.yo();
select pg_temp.ticket('43000000-0000-0000-0000-000000000002', '43000000-0000-0000-0000-0000000000c1', 3);
update public.turnos set estado = 'realizado' where id = '43000000-0000-0000-0000-000000000002';
select pg_temp.ok((select string_agg(destino, ',' order by destino) = 'admi@inf.test,duena@inf.test,extra@inf.test,farmacia@cliente.test,gerente@inf.test'
                     from public.informe_envios where turno_id = '43000000-0000-0000-0000-000000000002'), '3 destinos');
select pg_temp.ok((select para = 'cliente' from public.informe_envios where destino = 'farmacia@cliente.test'), '3 cliente');
-- un trabajo sin planilla no manda informe
select pg_temp.ticket('43000000-0000-0000-0000-000000000003', '43000000-0000-0000-0000-0000000000c1', 5, false);
update public.turnos set estado = 'realizado' where id = '43000000-0000-0000-0000-000000000003';
select pg_temp.ok((select count(*) = 0 from public.informe_envios where turno_id = '43000000-0000-0000-0000-000000000003'), '3 sin planilla');
-- cliente sin mail: queda el aviso y a la empresa le llega igual
select pg_temp.ticket('43000000-0000-0000-0000-000000000004', '43000000-0000-0000-0000-0000000000c2', 7);
update public.turnos set estado = 'realizado' where id = '43000000-0000-0000-0000-000000000004';
select pg_temp.ok((select estado = 'error' from public.informe_envios where turno_id = '43000000-0000-0000-0000-000000000004' and para = 'cliente'), '3 sin mail');
select pg_temp.ok((select count(*) = 4 from public.informe_envios where turno_id = '43000000-0000-0000-0000-000000000004' and para = 'empresa'), '3 empresa igual');
select pg_temp.ok(exists (select 1 from public.notificaciones where tipo = 'informe_error' and usuario_id = '43000000-0000-0000-0000-0000000000a1'), '3 aviso');

-- 4. La cola: se toma por ticket, no se repite, se reintenta y al final avisa
create temp table tomado as select public.informe_tomar() as j;
select pg_temp.ok((select json_array_length(j -> 'envios') = 5 and j -> 'inf' ->> 'nombre' = 'Piscina' from tomado), '4 tomar');
select pg_temp.ok((select (public.informe_tomar() ->> 'turno') = '43000000-0000-0000-0000-000000000004'), '4 sigue con el otro');
select pg_temp.ok(public.informe_tomar() is null, '4 no se repite');
select public.informe_resultado(id) from public.informe_envios where destino = 'farmacia@cliente.test';
select public.informe_resultado(id, 'se cortó') from public.informe_envios where destino = 'extra@inf.test';
select public.informe_resultado(id, 'contraseña mal', true) from public.informe_envios where destino = 'gerente@inf.test';
select pg_temp.ok((select bool_and(estado = case destino when 'farmacia@cliente.test' then 'enviado' when 'extra@inf.test' then 'pendiente' when 'gerente@inf.test' then 'error' end)
                     from public.informe_envios where destino in ('farmacia@cliente.test', 'extra@inf.test', 'gerente@inf.test')), '4 resultados');
select pg_temp.ok((select bool_and(proximo_en > now()) from public.informe_envios where destino = 'extra@inf.test'), '4 reintenta más tarde');
-- cerrarlo otra vez no lo manda de nuevo
update public.turnos set estado = 'confirmado' where id = '43000000-0000-0000-0000-000000000002';
update public.turnos set estado = 'realizado' where id = '43000000-0000-0000-0000-000000000002';
select pg_temp.ok((select estado = 'enviado' from public.informe_envios where turno_id = '43000000-0000-0000-0000-000000000002' and para = 'cliente'), '4 no se repite al reabrir');

-- 5. Ver y reenviar: coordinación sí, operario no, otra empresa no
select pg_temp.como('43000000-0000-0000-0000-0000000000b3');
select pg_temp.ok(public.informe_automatico('43000000-0000-0000-0000-0000000000a1'), '5 el operario sabe que sale solo');
select pg_temp.ok(public.informe_envios_de('43000000-0000-0000-0000-000000000002') is null, '5 operario no ve destinos');
select pg_temp.falla($$select public.informe_reenviar('43000000-0000-0000-0000-000000000002')$$, 'permiso');
select pg_temp.como('43000000-0000-0000-0000-0000000000a2');
select pg_temp.ok(not public.informe_automatico('43000000-0000-0000-0000-0000000000a1'), '5 otra empresa');
select pg_temp.falla($$select public.informe_reenviar('43000000-0000-0000-0000-000000000002')$$, 'permiso');
select pg_temp.como('43000000-0000-0000-0000-0000000000b2');
select pg_temp.falla($$select public.informe_reenviar('43000000-0000-0000-0000-000000000002')$$, 'Se acaba de mandar');
select pg_temp.yo();
update public.informe_envios set enviado_en = now() - interval '1 hour', estado = 'enviado' where turno_id = '43000000-0000-0000-0000-000000000002';
update public.clientes set email = 'nuevo@cliente.test' where id = '43000000-0000-0000-0000-0000000000c2';
update public.informe_envios set estado = 'enviado', enviado_en = now() - interval '1 hour' where turno_id = '43000000-0000-0000-0000-000000000004' and destino <> '';
select pg_temp.como('43000000-0000-0000-0000-0000000000b2');
select public.informe_reenviar('43000000-0000-0000-0000-000000000002');
select public.informe_reenviar('43000000-0000-0000-0000-000000000004');
select pg_temp.yo();
select pg_temp.ok((select bool_and(estado = 'pendiente' and vez >= 2) from public.informe_envios where turno_id = '43000000-0000-0000-0000-000000000002'), '5 reenviar');
select pg_temp.ok((select count(*) = 0 from public.informe_envios where turno_id = '43000000-0000-0000-0000-000000000004' and destino = ''), '5 ya tiene mail');
select pg_temp.ok(exists (select 1 from public.informe_envios where destino = 'nuevo@cliente.test' and estado = 'pendiente'), '5 al mail nuevo');

-- 6. Teléfonos para WhatsApp
select pg_temp.ok(public._tel_internacional('099 123 456') = '+59899123456' and public._tel_internacional('+54 9 11 5555-1234') = '+5491155551234'
  and public._tel_internacional('598 99 123 456') = '+59899123456' and public._tel_internacional('2901 1234') is null, '6 teléfonos');

do $$ begin raise exception 'PRUEBAS OK (6 grupos). No se guardó nada.'; end $$;
rollback;
