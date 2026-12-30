-- =====================================================================
--  TaOK! / TaListo!  ·  43 · INFORME AUTOMÁTICO AL CERRAR EL TICKET (Business)
--  · Al finalizar un mantenimiento con planilla, el informe PDF sale solo
--    para el cliente y para la empresa (administración, gerencia…).
--    No sale del celular del operario: lo manda el servidor.
--  · Cada empresa elige por dónde: mail (el de TaOK! o su propia casilla)
--    y/o su propio número de WhatsApp Business (YCloud).
--  · Arranca APAGADO: no se manda nada hasta que la empresa lo prende.
--  · Queda una cola con cada envío: si falla se reintenta solo, y nunca le
--    llega dos veces lo mismo a la misma persona.
--  · Las contraseñas las guarda y las lee solo el servidor, cifradas.
--  Orden: primero publicar el código, después correr este archivo COMPLETO
--  en Supabase > SQL Editor (después del 42). Se puede correr más de una vez.
-- =====================================================================

begin;

do $$
begin
  if to_regprocedure('public._informe_datos(uuid, uuid)') is null or to_regclass('public.cron_llaves') is null
     or to_regclass('public.cuentas_empresa') is null then
    raise exception 'Primero corré los SQL anteriores (27, 38 y 42)';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Configuración de cada empresa
-- ---------------------------------------------------------------------
create table if not exists public.informe_config (
  cuenta_id      uuid primary key references public.profesionales(id) on delete cascade,
  activo         boolean not null default false,
  al_cliente     boolean not null default true,
  a_la_empresa   boolean not null default true,
  al_dueno       boolean not null default true,
  roles          uuid[] not null default '{}',        -- roles de la empresa que lo reciben (por mail)
  emails         text[] not null default '{}',        -- otros mails de la empresa
  telefonos      text[] not null default '{}',        -- WhatsApp de la empresa que lo reciben (+598…)
  correo         text not null default 'taok' check (correo in ('no', 'taok', 'propio')),
  responder_a    text,                                 -- a dónde llegan las respuestas (modo taok)
  smtp_host      text,
  smtp_puerto    int check (smtp_puerto in (465, 587)),
  smtp_usuario   text,
  smtp_de        text,
  whatsapp       boolean not null default false,
  wa_numero      text,
  wa_plantilla   text not null default 'informe_mantenimiento',
  wa_idioma      text not null default 'es',
  mensaje        text,                                 -- texto propio para el mail del cliente
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id) on delete set null
);
-- Contraseña del mail y clave de WhatsApp, cifradas por el servidor
create table if not exists public.informe_claves (
  cuenta_id uuid primary key references public.profesionales(id) on delete cascade,
  smtp      text,
  whatsapp  text,
  actualizado_en timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. Cola de envíos
-- ---------------------------------------------------------------------
create table if not exists public.informe_envios (
  id         uuid primary key default gen_random_uuid(),
  turno_id   uuid not null references public.turnos(id) on delete cascade,
  cuenta_id  uuid not null references public.profesionales(id) on delete cascade,
  para       text not null check (para in ('cliente', 'empresa')),
  canal      text not null check (canal in ('correo', 'whatsapp')),
  destino    text not null default '',
  nombre     text,
  estado     text not null default 'pendiente' check (estado in ('pendiente', 'enviando', 'enviado', 'error')),
  intentos   int not null default 0,
  error      text,
  proximo_en timestamptz not null default now(),
  vez        int not null default 1,                   -- cada reenvío a mano suma uno
  creado_en  timestamptz not null default now(),
  enviado_en timestamptz,
  unique (turno_id, canal, destino)
);
create index if not exists informe_envios_cola_idx on public.informe_envios (proximo_en) where estado in ('pendiente', 'enviando');
create index if not exists informe_envios_cuenta_idx on public.informe_envios (cuenta_id, creado_en desc);

alter table public.informe_config enable row level security;
alter table public.informe_claves enable row level security;
alter table public.informe_envios enable row level security;
revoke all on public.informe_config, public.informe_claves, public.informe_envios from public, anon, authenticated;
grant all on public.informe_config, public.informe_claves, public.informe_envios to service_role;

-- ---------------------------------------------------------------------
-- 3. Configurarlo (cuenta principal o quien tiene el permiso Equipo)
-- ---------------------------------------------------------------------
create or replace function public._configura_informe(p_cuenta uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and public.puede(p_cuenta, array['equipo']);
$$;

create or replace function public._es_email(t text)
returns boolean language sql immutable as $$
  select t ~ '^[^@[:space:],;<>"]+@[^@[:space:],;<>"]+\.[^@[:space:],;<>"]{2,}$' and length(t) <= 160;
$$;

-- Personas de la empresa que lo reciben por mail (las cuentas creadas con usuario no tienen mail)
create or replace function public._informe_personas(p_cuenta uuid)
returns table (usuario_id uuid, nombre text, email text) language sql stable security definer set search_path = public as $$
  select distinct on (p.id) p.id, coalesce(nullif(p.nombre, ''), p.email), lower(p.email)
    from public.informe_config c
    join public.perfiles p on (c.al_dueno and p.id = c.cuenta_id) or p.id in (
      select m.usuario_id from public.miembros m
        join public.empresas e on e.id = m.empresa_id and e.dueno_id = c.cuenta_id
        join public.miembros_roles mr on mr.miembro_id = m.id
       where m.estado = 'activo' and mr.rol_id = any (c.roles))
   where c.cuenta_id = p_cuenta and public._es_email(lower(coalesce(p.email, '')))
     and not exists (select 1 from public.cuentas_empresa ce where ce.usuario_id = p.id);
$$;

create or replace function public.informe_config_ver(p_cuenta uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare c public.informe_config; k public.informe_claves;
begin
  if not public._configura_informe(p_cuenta) then raise exception 'Esto lo configura la cuenta principal o quien maneja el equipo'; end if;
  select * into c from public.informe_config where cuenta_id = p_cuenta;
  select * into k from public.informe_claves where cuenta_id = p_cuenta;
  return json_build_object(
    'config', case when c.cuenta_id is not null then to_json(c) end,
    'con_clave_smtp', k.smtp is not null, 'con_clave_whatsapp', k.whatsapp is not null,
    'personas', coalesce((select json_agg(json_build_object('nombre', x.nombre, 'email', x.email) order by x.nombre) from public._informe_personas(p_cuenta) x), '[]'::json),
    'roles', coalesce((
      select json_agg(json_build_object('id', r.id, 'nombre', r.nombre,
          'personas', (select count(*) from public.miembros_roles mr join public.miembros m on m.id = mr.miembro_id and m.estado = 'activo' where mr.rol_id = r.id),
          'sin_mail', (select count(*) from public.miembros_roles mr join public.miembros m on m.id = mr.miembro_id and m.estado = 'activo'
                        join public.cuentas_empresa ce on ce.usuario_id = m.usuario_id where mr.rol_id = r.id)) order by r.orden, r.nombre)
        from public.roles_empresa r join public.empresas e on e.id = r.empresa_id where e.dueno_id = p_cuenta), '[]'::json),
    'negocio', public._negocio_publico(p_cuenta));
end $$;

create or replace function public.informe_config_guardar(p_cuenta uuid, p jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare c public.informe_config; v_emails text[]; v_tels text[]; v_roles uuid[];
begin
  if not public._configura_informe(p_cuenta) then raise exception 'Esto lo configura la cuenta principal o quien maneja el equipo'; end if;
  perform public._exigir_preventivo(p_cuenta);
  select coalesce(array_agg(distinct lower(trim(x))), '{}') into v_emails
    from jsonb_array_elements_text(coalesce(p -> 'emails', '[]'::jsonb)) x where trim(x) <> '';
  if exists (select 1 from unnest(v_emails) x where not public._es_email(x)) then raise exception 'Revisá los mails: hay uno mal escrito'; end if;
  select coalesce(array_agg(distinct trim(x)), '{}') into v_tels
    from jsonb_array_elements_text(coalesce(p -> 'telefonos', '[]'::jsonb)) x where trim(x) <> '';
  if exists (select 1 from unnest(v_tels) x where x !~ '^\+[0-9]{8,15}$') then raise exception 'Revisá los números de WhatsApp: hay uno mal escrito'; end if;
  if cardinality(v_emails) > 10 or cardinality(v_tels) > 10 then raise exception 'Hasta 10 mails y 10 números'; end if;
  select coalesce(array_agg(r.id), '{}') into v_roles from public.roles_empresa r
    join public.empresas e on e.id = r.empresa_id and e.dueno_id = p_cuenta
   where r.id::text in (select jsonb_array_elements_text(coalesce(p -> 'roles', '[]'::jsonb)));

  c.cuenta_id := p_cuenta;
  c.activo := coalesce((p ->> 'activo')::boolean, false);
  c.al_cliente := coalesce((p ->> 'al_cliente')::boolean, true);
  c.a_la_empresa := coalesce((p ->> 'a_la_empresa')::boolean, true);
  c.al_dueno := coalesce((p ->> 'al_dueno')::boolean, true);
  c.correo := coalesce(p ->> 'correo', 'taok');
  c.responder_a := nullif(lower(trim(coalesce(p ->> 'responder_a', ''))), '');
  c.smtp_host := nullif(lower(trim(coalesce(p ->> 'smtp_host', ''))), '');
  c.smtp_puerto := coalesce((p ->> 'smtp_puerto')::int, 465);
  c.smtp_usuario := nullif(trim(coalesce(p ->> 'smtp_usuario', '')), '');
  c.smtp_de := nullif(lower(trim(coalesce(p ->> 'smtp_de', ''))), '');
  c.whatsapp := coalesce((p ->> 'whatsapp')::boolean, false);
  c.wa_numero := nullif(trim(coalesce(p ->> 'wa_numero', '')), '');
  c.wa_plantilla := coalesce(nullif(trim(coalesce(p ->> 'wa_plantilla', '')), ''), 'informe_mantenimiento');
  c.wa_idioma := coalesce(nullif(trim(coalesce(p ->> 'wa_idioma', '')), ''), 'es');
  c.mensaje := nullif(left(trim(coalesce(p ->> 'mensaje', '')), 1000), '');

  if c.correo not in ('no', 'taok', 'propio') then raise exception 'Elegí desde qué mail sale'; end if;
  if c.responder_a is not null and not public._es_email(c.responder_a) then raise exception 'Revisá el mail para las respuestas'; end if;
  if c.smtp_puerto not in (465, 587) then raise exception 'El puerto tiene que ser 465 o 587'; end if;
  if c.correo = 'propio' then
    if c.smtp_host is null or c.smtp_host !~ '^[a-z0-9.-]+\.[a-z]{2,}$' then raise exception 'Revisá el servidor de salida del mail (ej. smtp.gmail.com)'; end if;
    if c.smtp_usuario is null then raise exception 'Poné el usuario del mail'; end if;
    if c.smtp_de is null or not public._es_email(c.smtp_de) then raise exception 'Revisá el mail desde el que sale el informe'; end if;
    if c.activo and not exists (select 1 from public.informe_claves where cuenta_id = p_cuenta and smtp is not null) then raise exception 'Falta la contraseña del mail'; end if;
  end if;
  if c.whatsapp then
    if c.wa_numero is null or c.wa_numero !~ '^\+[0-9]{8,15}$' then raise exception 'Revisá el número de WhatsApp de la empresa'; end if;
    if c.wa_plantilla !~ '^[a-z0-9_]{1,200}$' or c.wa_idioma !~ '^[a-z]{2}(_[A-Z]{2})?$' then raise exception 'Revisá la plantilla de WhatsApp'; end if;
    if c.activo and not exists (select 1 from public.informe_claves where cuenta_id = p_cuenta and whatsapp is not null) then raise exception 'Falta la clave de WhatsApp'; end if;
  end if;
  if c.activo and c.correo = 'no' and not c.whatsapp then raise exception 'Elegí al menos una forma de envío: mail o WhatsApp'; end if;
  if c.activo and not c.al_cliente and not c.a_la_empresa then raise exception 'Elegí a quién le llega: al cliente, a la empresa o a los dos'; end if;

  insert into public.informe_config as x (cuenta_id, activo, al_cliente, a_la_empresa, al_dueno, roles, emails, telefonos, correo, responder_a,
      smtp_host, smtp_puerto, smtp_usuario, smtp_de, whatsapp, wa_numero, wa_plantilla, wa_idioma, mensaje, actualizado_en, actualizado_por)
  values (p_cuenta, c.activo, c.al_cliente, c.a_la_empresa, c.al_dueno, v_roles, v_emails, v_tels, c.correo, c.responder_a,
      c.smtp_host, c.smtp_puerto, c.smtp_usuario, c.smtp_de, c.whatsapp, c.wa_numero, c.wa_plantilla, c.wa_idioma, c.mensaje, now(), auth.uid())
  on conflict (cuenta_id) do update set activo = excluded.activo, al_cliente = excluded.al_cliente, a_la_empresa = excluded.a_la_empresa,
      al_dueno = excluded.al_dueno, roles = excluded.roles, emails = excluded.emails, telefonos = excluded.telefonos, correo = excluded.correo,
      responder_a = excluded.responder_a, smtp_host = excluded.smtp_host, smtp_puerto = excluded.smtp_puerto, smtp_usuario = excluded.smtp_usuario,
      smtp_de = excluded.smtp_de, whatsapp = excluded.whatsapp, wa_numero = excluded.wa_numero, wa_plantilla = excluded.wa_plantilla,
      wa_idioma = excluded.wa_idioma, mensaje = excluded.mensaje, actualizado_en = now(), actualizado_por = auth.uid();
  return public.informe_config_ver(p_cuenta);
end $$;

-- ¿Sale solo? (para que al operario no se le pida mandarlo)
create or replace function public.informe_automatico(p_cuenta uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and public.puede(p_cuenta, array['tickets_trabajar', 'agenda', 'tickets_asignar'])
     and public.plan_de(p_cuenta) = 'business'
     and exists (select 1 from public.informe_config where cuenta_id = p_cuenta and activo and al_cliente);
$$;

-- ---------------------------------------------------------------------
-- 4. Al cerrar el ticket: se anotan los envíos
-- ---------------------------------------------------------------------
-- Teléfono como lo pide WhatsApp: +598…  (Uruguay si no trae código de país)
create or replace function public._tel_internacional(t text)
returns text language sql immutable as $$
  select case
    when t is null then null
    when trim(t) like '+%' and length(d) between 8 and 15 then '+' || d
    when d like '00%' and length(d) between 10 and 17 then '+' || substr(d, 3)
    when d like '598%' and length(d) = 11 then '+' || d
    when d ~ '^0?9[0-9]{7}$' then '+598' || ltrim(d, '0')
  end from (select regexp_replace(coalesce(t, ''), '[^0-9]', '', 'g') as d) x;
$$;

create or replace function public._encolar_informe(p_turno uuid, p_reenviar boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare t public.turnos; c public.informe_config; k public.clientes; n int;
begin
  select * into t from public.turnos where id = p_turno;
  if not found or t.estado <> 'realizado' then return 0; end if;
  select * into c from public.informe_config where cuenta_id = t.profesional_id and activo;
  if not found or public.plan_de(t.profesional_id) <> 'business' then return 0; end if;
  if not exists (select 1 from public.preventivo_registros where turno_id = p_turno and coalesce((resumen ->> 'total')::int, 0) > 0) then return 0; end if;
  select * into k from public.clientes where id = t.cliente_id;

  -- el cliente va primero: si alguien de la empresa tiene el mismo mail, le llega una sola vez
  with destinos as (
    select 1 as orden, 'cliente' as para, 'correo' as canal, case when public._es_email(lower(trim(coalesce(k.email, '')))) then lower(trim(k.email)) else '' end as destino, k.nombre
     where c.al_cliente and c.correo <> 'no' and k.id is not null
    union all
    select 1, 'cliente', 'whatsapp', coalesce(public._tel_internacional(k.telefono), ''), k.nombre where c.al_cliente and c.whatsapp and k.id is not null
    union all
    select 2, 'empresa', 'correo', x.email, x.nombre from public._informe_personas(c.cuenta_id) x where c.a_la_empresa and c.correo <> 'no'
    union all
    select 3, 'empresa', 'correo', e, null from unnest(c.emails) e where c.a_la_empresa and c.correo <> 'no'
    union all
    select 3, 'empresa', 'whatsapp', f, null from unnest(c.telefonos) f where c.a_la_empresa and c.whatsapp
  ), unicos as (select distinct on (canal, destino) * from destinos order by canal, destino, orden)
  insert into public.informe_envios as x (turno_id, cuenta_id, para, canal, destino, nombre, estado, error)
  select p_turno, t.profesional_id, para, canal, destino, nombre, case when destino = '' then 'error' else 'pendiente' end,
         case when destino = '' then case canal when 'correo' then 'El cliente no tiene mail cargado (o está mal escrito)' else 'El cliente no tiene un celular válido cargado' end end
    from unicos
  on conflict (turno_id, canal, destino) do update
     set estado = excluded.estado, error = excluded.error, intentos = 0, vez = x.vez + 1, proximo_en = now(), enviado_en = null, nombre = excluded.nombre
   where p_reenviar and x.estado <> 'enviando';
  get diagnostics n = row_count;
  -- si ahora el cliente tiene dato, se saca el aviso viejo de que faltaba
  delete from public.informe_envios v where v.turno_id = p_turno and v.destino = ''
     and exists (select 1 from public.informe_envios w where w.turno_id = p_turno and w.canal = v.canal and w.para = 'cliente' and w.destino <> '');

  if c.al_cliente and not exists (select 1 from public.informe_envios where turno_id = p_turno and para = 'cliente' and destino <> '') then
    perform public._avisar(array(select public._con_permiso(c.cuenta_id, array['equipo'])), c.cuenta_id, 'informe_error',
      'El informe no se le pudo mandar a ' || coalesce(k.nombre, 'un cliente'),
      'Falta cargarle el mail o el celular en su ficha. Después lo podés reenviar desde Programados > Resultados.', '/panel/clientes/' || coalesce(k.id::text, ''),
      jsonb_build_object('turno', p_turno));
  end if;
  return n;
end $$;

create or replace function public._informe_al_cerrar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- un problema con el envío nunca puede impedir que se cierre el ticket
  begin
    perform public._encolar_informe(new.id);
  exception when others then
    raise warning 'informe automático: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists talisto_informe_al_cerrar on public.turnos;
create trigger talisto_informe_al_cerrar after update of estado on public.turnos
  for each row when (new.estado = 'realizado' and old.estado is distinct from 'realizado')
  execute function public._informe_al_cerrar();

-- ---------------------------------------------------------------------
-- 5. Ver cómo salió y reenviarlo (coordinación)
-- ---------------------------------------------------------------------
create or replace function public.informe_envios_de(p_turno uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare v_cuenta uuid;
begin
  select profesional_id into v_cuenta from public.turnos where id = p_turno;
  if v_cuenta is null or not public._coordina(v_cuenta) then return null; end if;
  return json_build_object(
    'activo', exists (select 1 from public.informe_config where cuenta_id = v_cuenta and activo),
    'envios', coalesce((select json_agg(json_build_object('id', e.id, 'para', e.para, 'canal', e.canal, 'destino', e.destino, 'nombre', e.nombre,
                                 'estado', case when e.estado = 'enviando' then 'pendiente' else e.estado end, 'error', e.error, 'enviado_en', e.enviado_en)
                               order by e.para, e.canal, e.destino)
                          from public.informe_envios e where e.turno_id = p_turno), '[]'::json));
end $$;

create or replace function public.informe_reenviar(p_turno uuid)
returns json language plpgsql security definer set search_path = public as $$
declare t public.turnos;
begin
  select * into t from public.turnos where id = p_turno;
  if not found or not public._coordina(t.profesional_id) then raise exception 'No tenés permiso para mandar este informe'; end if;
  if t.estado <> 'realizado' then raise exception 'El ticket todavía no está cerrado'; end if;
  if not exists (select 1 from public.informe_config where cuenta_id = t.profesional_id and activo) then
    raise exception 'El envío automático está apagado: prendelo en Programados > Informes';
  end if;
  if exists (select 1 from public.informe_envios where turno_id = p_turno and enviado_en > now() - interval '2 minutes') then
    raise exception 'Se acaba de mandar: esperá un par de minutos';
  end if;
  perform public._encolar_informe(p_turno, true);
  return public.informe_envios_de(p_turno);
end $$;

-- ---------------------------------------------------------------------
-- 6. Lo que usa el servidor
-- ---------------------------------------------------------------------
-- Toma los envíos de UN ticket (así el PDF se arma una sola vez). Si el servidor se corta, a los 5 minutos se retoman.
create or replace function public.informe_tomar()
returns json language plpgsql security definer set search_path = public as $$
declare v_turno uuid; v_ids uuid[]; t public.turnos;
begin
  select turno_id into v_turno from public.informe_envios
   where estado in ('pendiente', 'enviando') and proximo_en <= now()
   order by proximo_en for update skip locked limit 1;
  if v_turno is null then return null; end if;
  with x as (
    update public.informe_envios set estado = 'enviando', intentos = intentos + 1, proximo_en = now() + interval '5 minutes'
     where id in (select id from public.informe_envios where turno_id = v_turno and estado in ('pendiente', 'enviando') and proximo_en <= now() for update skip locked)
    returning id)
  select array_agg(id) into v_ids from x;
  select * into t from public.turnos where id = v_turno;
  if t.estado <> 'realizado' then
    -- lo reabrieron antes de que saliera: no se manda (al volver a cerrarlo se anota de nuevo)
    delete from public.informe_envios where id = any (v_ids);
    return json_build_object('salteado', true);
  end if;
  return json_build_object(
    'turno', v_turno, 'cuenta', t.profesional_id,
    'envios', (select json_agg(json_build_object('id', id, 'para', para, 'canal', canal, 'destino', destino, 'nombre', nombre, 'intentos', intentos, 'vez', vez)) from public.informe_envios where id = any (v_ids)),
    'config', (select to_json(c) from public.informe_config c where c.cuenta_id = t.profesional_id),
    'claves', (select json_build_object('smtp', k.smtp, 'whatsapp', k.whatsapp) from public.informe_claves k where k.cuenta_id = t.profesional_id),
    'inf', public._informe_datos(v_turno), 'negocio', public._negocio_publico(t.profesional_id),
    'portal', (select token from public.cliente_portales where cliente_id = t.cliente_id and profesional_id = t.profesional_id and activo));
end $$;

-- p_error null = salió. Reintenta a los 2, 10, 60 y 360 minutos; después queda en error y se avisa.
create or replace function public.informe_resultado(p_id uuid, p_error text default null, p_definitivo boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare e public.informe_envios; v_fin boolean;
begin
  select * into e from public.informe_envios where id = p_id for update;
  if not found then return; end if;
  if p_error is null then
    update public.informe_envios set estado = 'enviado', enviado_en = now(), error = null where id = p_id;
    return;
  end if;
  v_fin := p_definitivo or e.intentos >= 5;
  update public.informe_envios set estado = case when v_fin then 'error' else 'pendiente' end, error = left(p_error, 300),
         proximo_en = now() + make_interval(mins => (array[2, 10, 60, 360, 360])[least(greatest(e.intentos, 1), 5)])
   where id = p_id;
  if v_fin then
    perform public._avisar(array(select public._con_permiso(e.cuenta_id, array['equipo'])), e.cuenta_id, 'informe_error',
      'No salió el informe para ' || coalesce(nullif(e.nombre, ''), e.destino),
      left(p_error, 300), '/panel/preventivos?tab=resultados', jsonb_build_object('turno', e.turno_id));
  end if;
end $$;

-- Cada minuto, si hay algo para mandar, se le avisa a la app (con la misma llave del SQL 27)
create or replace function public.informe_tarea()
returns void language plpgsql security definer set search_path = public as $$
declare v_url text; v_llave text;
begin
  if not exists (select 1 from public.informe_envios where estado in ('pendiente', 'enviando') and proximo_en <= now()) then return; end if;
  select nullif(trim(app_url), '') into v_url from public.configuracion where id = 1;
  select llave into v_llave from public.cron_llaves where nombre = 'match';
  if v_url is not null and v_llave is not null and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform net.http_post(url := rtrim(v_url, '/') || '/api/informes/enviar', body := '{}'::jsonb,
                          headers := jsonb_build_object('content-type', 'application/json', 'authorization', 'Bearer ' || v_llave),
                          timeout_milliseconds := 5000);
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'talisto_informes';
    perform cron.schedule('talisto_informes', '* * * * *', 'select public.informe_tarea()');
  end if;
end $$;

-- El PDF se guarda junto a las fotos del ticket (privado) para poder mandarlo por WhatsApp
do $$
begin
  if to_regclass('storage.buckets') is not null then
    update storage.buckets set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], file_size_limit = 20971520 where id = 'preventivos';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 7. Permisos
-- ---------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['public._configura_informe(uuid)', 'public._informe_personas(uuid)', 'public._encolar_informe(uuid, boolean)',
    'public._informe_al_cerrar()', 'public.informe_tomar()', 'public.informe_resultado(uuid, text, boolean)', 'public.informe_tarea()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array['public.informe_config_ver(uuid)', 'public.informe_config_guardar(uuid, jsonb)', 'public.informe_automatico(uuid)',
    'public.informe_envios_de(uuid)', 'public.informe_reenviar(uuid)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;

-- =====================================================================
-- LISTO. Se configura en la app: Programados > Informes.
-- =====================================================================
