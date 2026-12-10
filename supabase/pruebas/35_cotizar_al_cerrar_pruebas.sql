-- =====================================================================
--  TaListo!  ·  PRUEBAS de 35_cotizar_al_cerrar.sql
--  El técnico cierra el ticket y deja qué cotizar: le llega al vendedor del
--  cliente (o a todos los de Presupuestos) con lo que hizo el técnico.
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
create function pg_temp.entrar(u uuid, e uuid, rol text) returns void language plpgsql as $$
declare cod text;
begin
  perform pg_temp.como((select dueno_id from public.empresas where id = e));
  insert into public.invitaciones (empresa_id, roles)
  values (e, array[(select id from public.roles_empresa where empresa_id = e and nombre = rol)]) returning codigo into cod;
  perform pg_temp.yo();
  perform pg_temp.como(u);
  perform public.aceptar_invitacion(cod);
  perform pg_temp.yo();
end $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('35000000-0000-0000-0000-0000000000b1', 'b1@cotizar.test', '{"rol":"profesional","nombre":"Instaluy"}'),
  ('35000000-0000-0000-0000-0000000000a1', 'a1@cotizar.test', '{"rol":"profesional","nombre":"Tito Técnico"}'),
  ('35000000-0000-0000-0000-0000000000f1', 'v1@cotizar.test', '{"rol":"profesional","nombre":"Vero Ventas"}'),
  ('35000000-0000-0000-0000-0000000000f2', 'v2@cotizar.test', '{"rol":"profesional","nombre":"Vicky Ventas"}'),
  ('35000000-0000-0000-0000-0000000000c9', 'c9@cotizar.test', '{"rol":"cliente","nombre":"Carlos Cliente"}');
insert into public.planes (usuario_id, plan, origen) values ('35000000-0000-0000-0000-0000000000b1', 'business', 'regalo')
on conflict (usuario_id) do update set plan = 'business', origen = 'regalo', vence_en = null, max_cuentas = null;
update public.configuracion set business_cuentas_defecto = 5 where id = 1;

do $$
declare b uuid := '35000000-0000-0000-0000-0000000000b1'; e uuid;
begin
  perform pg_temp.como(b);
  e := public.crear_mi_empresa('Instaluy');
  insert into public.clientes (id, profesional_id, nombre, es_empresa) values
    ('35000000-0000-0000-0000-0000000000c1', b, 'Gamma', true),
    ('35000000-0000-0000-0000-0000000000c2', b, 'Otro cliente', true);
  perform pg_temp.yo();
  perform pg_temp.entrar('35000000-0000-0000-0000-0000000000a1', e, 'Producción');
  perform pg_temp.entrar('35000000-0000-0000-0000-0000000000f1', e, 'Ventas');
  perform pg_temp.entrar('35000000-0000-0000-0000-0000000000f2', e, 'Ventas');
  perform pg_temp.como(b);
  insert into public.ordenes (id, profesional_id, empresa_id, numero_ticket, fecha, pedido, estado, asignado_a) values
    ('35000000-0000-0000-0000-0000000000d1', b, '35000000-0000-0000-0000-0000000000c1', '7001', current_date, 'Mantenimiento de cámaras', 'pendiente', '35000000-0000-0000-0000-0000000000a1'),
    ('35000000-0000-0000-0000-0000000000d2', b, '35000000-0000-0000-0000-0000000000c2', '7002', current_date, 'Revisión de alarma', 'pendiente', '35000000-0000-0000-0000-0000000000a1');
  perform pg_temp.yo();
end $$;

-- 1. Cada cliente con su vendedor (solo alguien que hace presupuestos)
do $$
declare b uuid := '35000000-0000-0000-0000-0000000000b1'; v json; ok boolean := false;
begin
  perform pg_temp.como(b);
  v := public.vendedores_de(b);
  assert json_array_length(v) = 3 and (v -> 0 ->> 'principal')::boolean, '1.1 Vendedores: la cuenta principal primero y los dos de Ventas: ' || v::text;
  update public.clientes set vendedor_id = '35000000-0000-0000-0000-0000000000f1' where id = '35000000-0000-0000-0000-0000000000c1';
  begin
    update public.clientes set vendedor_id = '35000000-0000-0000-0000-0000000000a1' where id = '35000000-0000-0000-0000-0000000000c2';
  exception when others then
    ok := sqlerrm like '%no hace presupuestos%';
  end;
  perform pg_temp.yo();
  assert ok, '1.2 Un técnico no puede ser vendedor';
  assert (select vendedor_id = '35000000-0000-0000-0000-0000000000f1' from public.clientes where id = '35000000-0000-0000-0000-0000000000c1'), '1.3 Gamma quedó con Vero';
  perform pg_temp.paso('1. vendedor del cliente');
end $$;

-- 2. El técnico cierra el ticket y pide cotizar: le llega a la vendedora del cliente con lo que hizo
do $$
declare b uuid := '35000000-0000-0000-0000-0000000000b1'; r json; c public.cotizaciones_pedidas; n public.notificaciones;
begin
  perform pg_temp.como('35000000-0000-0000-0000-0000000000a1');
  perform public.iniciar_trabajo('ticket', '35000000-0000-0000-0000-0000000000d1');
  perform public.terminar_trabajo('ticket', '35000000-0000-0000-0000-0000000000d1', 'finalizado', 'Se hizo mantenimiento preventivo de las 8 cámaras', 0, 0);
  r := public.pedir_cotizacion(b, 'ticket', '35000000-0000-0000-0000-0000000000d1', '[]'::jsonb, 'Se recomienda cotizar una fuente de 12V 8A nueva');
  perform pg_temp.yo();
  select * into c from public.cotizaciones_pedidas where id = (r ->> 'id')::uuid;
  assert c.nota = 'Se recomienda cotizar una fuente de 12V 8A nueva' and c.items = '[]'::jsonb, '2.1 Pedido de solo texto';
  assert c.resolucion = 'Se hizo mantenimiento preventivo de las 8 cámaras' and c.cliente_id = '35000000-0000-0000-0000-0000000000c1', '2.2 Con lo que hizo el técnico';
  assert (select array_agg(usuario_id) = array['35000000-0000-0000-0000-0000000000f1'::uuid] from public.notificaciones
           where datos ->> 'cotizacion' = c.id::text), '2.3 El aviso le llega solo a la vendedora de Gamma';
  select * into n from public.notificaciones where datos ->> 'cotizacion' = c.id::text;
  assert n.cuerpo like 'Cotizar: Se recomienda cotizar una fuente%' and n.cuerpo like '%Lo que se hizo: Se hizo mantenimiento preventivo%',
    '2.4 El aviso trae el pedido y la resolución: ' || n.cuerpo;
  assert n.url = '/panel/finanzas/presupuestos?pedidas=1', '2.5 El aviso lleva a los pedidos de cotización';
  perform pg_temp.paso('2. pedido al cerrar');
end $$;

-- 3. Cliente sin vendedor: le llega a todos los que hacen presupuestos
do $$
declare b uuid := '35000000-0000-0000-0000-0000000000b1'; r json;
begin
  perform pg_temp.como('35000000-0000-0000-0000-0000000000a1');
  perform public.iniciar_trabajo('ticket', '35000000-0000-0000-0000-0000000000d2');
  perform public.terminar_trabajo('ticket', '35000000-0000-0000-0000-0000000000d2', 'finalizado', 'Se revisó la alarma', 0, 0);
  r := public.pedir_cotizacion(b, 'ticket', '35000000-0000-0000-0000-0000000000d2', null, 'Cambiar la batería de la central');
  perform pg_temp.yo();
  assert (select count(*) = 3 from public.notificaciones where datos ->> 'cotizacion' = r ->> 'id'
            and usuario_id in (b, '35000000-0000-0000-0000-0000000000f1', '35000000-0000-0000-0000-0000000000f2')),
    '3.1 Cuenta principal y las dos de Ventas';
  perform pg_temp.paso('3. sin vendedor asignado');
end $$;

-- 4. Validaciones
do $$
declare b uuid := '35000000-0000-0000-0000-0000000000b1'; ok1 boolean := false; ok2 boolean := false;
begin
  perform pg_temp.como('35000000-0000-0000-0000-0000000000a1');
  begin
    perform public.pedir_cotizacion(b, 'ticket', '35000000-0000-0000-0000-0000000000d1', '[]'::jsonb, '   ');
  exception when others then ok1 := sqlerrm like '%qué hay que cotizar%';
  end;
  perform pg_temp.yo();
  perform pg_temp.como('35000000-0000-0000-0000-0000000000c9');
  begin
    perform public.pedir_cotizacion(b, 'ticket', '35000000-0000-0000-0000-0000000000d1', '[]'::jsonb, 'Algo');
  exception when others then ok2 := sqlerrm like '%no está asignado a vos%';
  end;
  perform pg_temp.yo();
  assert ok1, '4.1 Sin texto ni renglones, no';
  assert ok2, '4.2 Alguien de afuera, no';
  perform pg_temp.paso('4. validaciones');
end $$;

do $$
begin
  raise exception 'PRUEBAS OK: % de 4 grupos pasaron. (Este mensaje sale como error a propósito: así se deshace todo y no queda nada guardado.)',
    current_setting('pruebas.n');
end $$;
rollback;
