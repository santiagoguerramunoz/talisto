-- =====================================================================
--  TaOK! / TaListo!  ·  32  ·  Correo de órdenes con IA
--  Cada cuenta tiene su propia dirección, por ejemplo instaluy@ordenes.taok.uy.
--  Los clientes B2B (Gamma, etc.) mandan ahí la orden de trabajo: un PDF, una
--  foto o el texto del mail. La IA la lee y la carga como ticket PENDIENTE en la
--  cuenta, sin que nadie la pase a mano, y les llega un aviso a quienes agendan.
--
--  · Se contrata aparte, en cualquier plan (Free, Pro o Business): el precio
--    lo fija el admin en Configuración (por defecto UYU 290 por mes) y se
--    cobra con una suscripción de Mercado Pago propia. El admin lo puede regalar.
--  · De qué cliente B2B es cada orden: por quién la manda (el email del cliente
--    o los remitentes que se cargan en cada uno: ordenes@gamma.com.uy o
--    @gamma.com.uy), si no por el nombre que lee la IA, si no el cliente por
--    defecto de la cuenta (o el único que tenga).
--  · Si se tilda "solo remitentes conocidos", lo que llegue de otros mails
--    queda rechazado (y se avisa).
--  · La IA nunca inventa códigos: lo que no se lee queda vacío para cargarlo a mano.
--  · Un mismo mail nunca se carga dos veces, y un ticket con el mismo número de
--    ticket del mismo cliente B2B no se repite.
--
--  Correr COMPLETO en Supabase > SQL Editor > New query > Run (después del 31).
--  Se puede correr más de una vez.
-- =====================================================================

do $$
begin
  if to_regprocedure('public._avisar(uuid[], uuid, text, text, text, text, jsonb)') is null
     or to_regprocedure('public._con_permiso(uuid, text[])') is null
     or to_regprocedure('public.puede(uuid, text[])') is null then
    raise exception 'Primero corré los SQL 06 (empresas) y 11 (operación).';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Configuración (la edita el admin)
-- ---------------------------------------------------------------------
alter table public.configuracion add column if not exists correo_ordenes_precio   numeric(12,2) not null default 290;
alter table public.configuracion add column if not exists correo_ordenes_tope_mes int           not null default 300;
alter table public.configuracion add column if not exists correo_ordenes_dominio  text          not null default 'ordenes.taok.uy';
alter table public.configuracion drop constraint if exists configuracion_correo_ordenes_check;
alter table public.configuracion add constraint configuracion_correo_ordenes_check check (
  correo_ordenes_precio >= 0 and correo_ordenes_tope_mes >= 0
  and correo_ordenes_dominio ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
);

-- ---------------------------------------------------------------------
-- 2. Con qué mails manda las órdenes cada cliente B2B
--    (una dirección exacta o un dominio entero: @gamma.com.uy)
-- ---------------------------------------------------------------------
alter table public.clientes add column if not exists correo_remitentes text[] not null default '{}';
alter table public.clientes drop constraint if exists clientes_correo_remitentes_check;
alter table public.clientes add constraint clientes_correo_remitentes_check check (cardinality(correo_remitentes) <= 20);

-- ---------------------------------------------------------------------
-- 3. El correo de cada cuenta
-- ---------------------------------------------------------------------
create table if not exists public.correo_ordenes (
  cuenta_id          uuid primary key references public.profesionales(id) on delete cascade,
  alias              text not null,                 -- lo que va antes de la @
  solo_conocidos     boolean not null default false,
  empresa_defecto    uuid references public.clientes(id) on delete set null,
  origen             text check (origen is null or origen in ('mercadopago', 'regalo')),
  vence_en           timestamptz,                   -- regalo sin fecha = sin vencimiento
  nota               text check (nota is null or length(nota) <= 200),
  mp_preapproval_id  text,
  mp_estado          text,
  mp_email           text,
  mp_proximo_cobro   timestamptz,
  creado_en          timestamptz not null default now(),
  actualizado_en     timestamptz not null default now()
);
create unique index if not exists correo_ordenes_alias_idx on public.correo_ordenes (alias);

-- Direcciones que no se pueden usar (técnicas o que se prestan a confusión)
create or replace function public._alias_correo_valido(a text)
returns boolean language sql immutable as $$
  select coalesce(a, '') ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'
     and position('--' in a) = 0
     and a not in ('admin', 'administrador', 'info', 'soporte', 'ayuda', 'contacto', 'ventas', 'postmaster', 'abuse',
                   'hostmaster', 'webmaster', 'mailer-daemon', 'noreply', 'no-reply', 'root', 'www', 'ordenes',
                   'taok', 'talisto', 'seguridad', 'facturacion', 'pagos', 'test', 'prueba');
$$;

alter table public.correo_ordenes drop constraint if exists correo_ordenes_alias_check;
alter table public.correo_ordenes add constraint correo_ordenes_alias_check check (public._alias_correo_valido(alias));

-- Cada mail que llega (sin el contenido: los datos quedan solo en los tickets)
create table if not exists public.correo_ordenes_mails (
  id            uuid primary key default gen_random_uuid(),
  cuenta_id     uuid not null references public.profesionales(id) on delete cascade,
  proveedor_id  text not null,                      -- id del mail en el servicio que lo recibe
  de            text check (de is null or length(de) <= 200),
  asunto        text check (asunto is null or length(asunto) <= 200),
  estado        text not null default 'leyendo'
                check (estado in ('leyendo', 'cargado', 'sin_ordenes', 'rechazado', 'error')),
  tickets       int not null default 0,
  repetidos     int not null default 0,
  detalle       text check (detalle is null or length(detalle) <= 300),
  creado_en     timestamptz not null default now(),
  unique (cuenta_id, proveedor_id)
);
create index if not exists correo_ordenes_mails_cuenta_idx on public.correo_ordenes_mails (cuenta_id, creado_en desc);

-- De qué mail vino cada ticket
alter table public.ordenes add column if not exists correo_mail_id uuid references public.correo_ordenes_mails(id) on delete set null;

alter table public.correo_ordenes       enable row level security;
alter table public.correo_ordenes_mails enable row level security;
revoke all on public.correo_ordenes, public.correo_ordenes_mails from anon, authenticated;
grant select on public.correo_ordenes, public.correo_ordenes_mails to authenticated;
grant all on public.correo_ordenes, public.correo_ordenes_mails to service_role;

drop policy if exists correo_ordenes_leer on public.correo_ordenes;
create policy correo_ordenes_leer on public.correo_ordenes for select
  using (public.puede(cuenta_id, array['tickets_asignar']) or public.es_admin());
drop policy if exists correo_ordenes_mails_leer on public.correo_ordenes_mails;
create policy correo_ordenes_mails_leer on public.correo_ordenes_mails for select
  using (public.puede(cuenta_id, array['tickets_asignar']) or public.es_admin());

-- ---------------------------------------------------------------------
-- 4. Reglas
-- ---------------------------------------------------------------------
-- ¿Está activo (pago o regalado y sin vencer)?
create or replace function public._correo_vigente(c uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.correo_ordenes x
     where x.cuenta_id = c and x.origen is not null
       and ((x.origen = 'regalo' and x.vence_en is null) or x.vence_en > now())
  );
$$;

-- Una dirección libre a partir del nombre de la cuenta
create or replace function public._alias_sugerido(c uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare base text; prueba text; n int := 1;
begin
  select left(trim(both '-' from public.slugify(coalesce(nullif(p.nombre_publico, ''), pf.nombre, ''))), 34)
    into base
    from public.profesionales p left join public.perfiles pf on pf.id = p.id
   where p.id = c;
  base := trim(both '-' from regexp_replace(coalesce(base, ''), '-{2,}', '-', 'g'));
  if length(base) < 3 then base := 'cuenta-' || left(replace(c::text, '-', ''), 6); end if;
  prueba := base;
  while not public._alias_correo_valido(prueba)
        or exists (select 1 from public.correo_ordenes where alias = prueba and cuenta_id <> c) loop
    n := n + 1;
    prueba := base || '-' || n;
    if n > 50 then prueba := 'cuenta-' || left(replace(gen_random_uuid()::text, '-', ''), 8); exit; end if;
  end loop;
  return prueba;
end $$;

-- Mails usados este mes (los rechazados y los que fallaron no cuentan)
create or replace function public._correo_usados_mes(c uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.correo_ordenes_mails
   where cuenta_id = c and creado_en >= public.inicio_mes_uy() and estado in ('leyendo', 'cargado', 'sin_ordenes');
$$;

-- Un remitente: "Nombre <a@b.com>" → a@b.com
create or replace function public._email_limpio(t text)
returns text language sql immutable as $$
  select lower(trim(coalesce(substring(coalesce(t, '') from '<([^<>@\s]+@[^<>@\s]+)>'), t, '')));
$$;

-- ---------------------------------------------------------------------
-- 5. Para la cuenta
-- ---------------------------------------------------------------------
-- Todo lo del correo de la cuenta: dirección, estado, precio y los últimos mails
create or replace function public.correo_ordenes_mio(p_cuenta uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare x public.correo_ordenes; cfg public.configuracion;
begin
  if not public.puede(p_cuenta, array['tickets_asignar']) then
    raise exception 'No tenés acceso a los tickets de esta cuenta';
  end if;
  select * into cfg from public.configuracion where id = 1;
  select * into x from public.correo_ordenes where cuenta_id = p_cuenta;
  return json_build_object(
    'creado', x.cuenta_id is not null,
    'alias', coalesce(x.alias, public._alias_sugerido(p_cuenta)),
    'dominio', cfg.correo_ordenes_dominio,
    'precio', cfg.correo_ordenes_precio,
    'moneda', coalesce(cfg.moneda, 'UYU'),
    'vigente', public._correo_vigente(p_cuenta),
    'origen', x.origen,
    'vence_en', x.vence_en,
    'mp_estado', x.mp_estado,
    'mp_proximo_cobro', x.mp_proximo_cobro,
    'solo_conocidos', coalesce(x.solo_conocidos, false),
    'empresa_defecto', x.empresa_defecto,
    'es_dueno', p_cuenta = auth.uid(),
    'usados_mes', public._correo_usados_mes(p_cuenta),
    'tope_mes', cfg.correo_ordenes_tope_mes,
    'mails', (select coalesce(json_agg(m order by m.creado_en desc), '[]'::json) from (
                select id, de, asunto, estado, tickets, repetidos, detalle, creado_en
                  from public.correo_ordenes_mails where cuenta_id = p_cuenta
                 order by creado_en desc limit 30) m)
  );
end $$;

-- Guarda la dirección y las opciones (solo la cuenta principal)
create or replace function public.correo_ordenes_guardar(p_cuenta uuid, p_alias text, p_solo_conocidos boolean default false,
                                                         p_empresa_defecto uuid default null)
returns json language plpgsql security definer set search_path = public as $$
declare a text := lower(trim(coalesce(p_alias, '')));
begin
  if p_cuenta is null or p_cuenta <> auth.uid() then
    raise exception 'Solo la cuenta principal puede cambiar el correo de órdenes';
  end if;
  if not public._alias_correo_valido(a) then
    raise exception using errcode = 'TL003',
      message = 'La dirección tiene que tener de 3 a 40 letras sin tildes, números o guiones (sin empezar ni terminar con guion).',
      hint = 'Por ejemplo: instaluy o electricidad-perez.';
  end if;
  if exists (select 1 from public.correo_ordenes where alias = a and cuenta_id <> p_cuenta) then
    raise exception using errcode = 'TL003', message = 'Esa dirección ya la usa otra cuenta. Probá con otra.';
  end if;
  if p_empresa_defecto is not null and not exists (
       select 1 from public.clientes where id = p_empresa_defecto and profesional_id = p_cuenta and es_empresa) then
    raise exception 'El cliente por defecto tiene que ser uno de tus clientes B2B';
  end if;
  insert into public.correo_ordenes (cuenta_id, alias, solo_conocidos, empresa_defecto)
  values (p_cuenta, a, coalesce(p_solo_conocidos, false), p_empresa_defecto)
  on conflict (cuenta_id) do update set
    alias = excluded.alias, solo_conocidos = excluded.solo_conocidos,
    empresa_defecto = excluded.empresa_defecto, actualizado_en = now();
  return public.correo_ordenes_mio(p_cuenta);
exception when unique_violation then
  raise exception using errcode = 'TL003', message = 'Esa dirección ya la usa otra cuenta. Probá con otra.';
end $$;

-- Remitentes de un cliente B2B (direcciones o @dominio)
create or replace function public.correo_remitentes_guardar(p_cliente uuid, p_remitentes text[])
returns text[] language plpgsql security definer set search_path = public as $$
declare c public.clientes; lista text[];
begin
  select * into c from public.clientes where id = p_cliente;
  if not found or not c.es_empresa then raise exception 'Cliente B2B no encontrado'; end if;
  if not public.puede(c.profesional_id, array['tickets_asignar']) then
    raise exception 'No tenés permiso para cambiar los clientes de esta cuenta';
  end if;
  select coalesce(array_agg(distinct r order by r), '{}') into lista
    from (select lower(trim(x)) as r from unnest(coalesce(p_remitentes, '{}')) x) s
   where r ~ '^([^@\s]+@|@)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' and length(r) <= 120;
  -- "gamma.com.uy" se guarda como "@gamma.com.uy"
  select coalesce(array_agg(case when position('@' in r) = 0 then '@' || r else r end), '{}') into lista from unnest(lista) r;
  if cardinality(lista) > 20 then raise exception 'Hasta 20 remitentes por cliente'; end if;
  update public.clientes set correo_remitentes = lista where id = p_cliente;
  return lista;
end $$;

-- ---------------------------------------------------------------------
-- 6. Para el admin
-- ---------------------------------------------------------------------
create or replace function public.correo_ordenes_admin()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_admin() then raise exception 'Solo el administrador puede ver esto'; end if;
  return (select coalesce(json_agg(r order by r.nombre), '[]'::json) from (
    select p.id as cuenta_id, coalesce(nullif(p.nombre_publico, ''), pf.nombre, 'Sin nombre') as nombre,
           x.alias, x.origen, x.vence_en, x.mp_estado, x.mp_proximo_cobro, x.nota,
           public._correo_vigente(p.id) as vigente,
           public._correo_usados_mes(p.id) as usados_mes,
           (select coalesce(sum(m.tickets), 0) from public.correo_ordenes_mails m
             where m.cuenta_id = p.id and m.creado_en >= public.inicio_mes_uy())::int as tickets_mes
      from public.correo_ordenes x
      join public.profesionales p on p.id = x.cuenta_id
      left join public.perfiles pf on pf.id = p.id) r);
end $$;

-- Regala el correo de órdenes (p_hasta null = sin vencimiento) o lo saca (p_quitar)
create or replace function public.correo_ordenes_regalar(p_cuenta uuid, p_hasta timestamptz default null,
                                                         p_quitar boolean default false, p_nota text default null)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin() then raise exception 'Solo el administrador puede regalar el correo de órdenes'; end if;
  if not exists (select 1 from public.profesionales where id = p_cuenta) then raise exception 'Cuenta no encontrada'; end if;
  if coalesce(p_quitar, false) then
    update public.correo_ordenes set origen = null, vence_en = null, nota = null, actualizado_en = now()
     where cuenta_id = p_cuenta and origen = 'regalo';
  else
    insert into public.correo_ordenes (cuenta_id, alias, origen, vence_en, nota)
    values (p_cuenta, public._alias_sugerido(p_cuenta), 'regalo', p_hasta, nullif(left(trim(coalesce(p_nota, '')), 200), ''))
    on conflict (cuenta_id) do update set origen = 'regalo', vence_en = excluded.vence_en,
      nota = excluded.nota, actualizado_en = now();
  end if;
  return json_build_object('vigente', public._correo_vigente(p_cuenta));
end $$;

-- ---------------------------------------------------------------------
-- 7. Para el servidor (solo service_role): llega un mail, se cargan los tickets
-- ---------------------------------------------------------------------
-- Anota el mail y dice si se lee. Si no se lee (correo inactivo, remitente desconocido
-- o tope del mes) queda rechazado y se avisa. Devuelve los clientes B2B para la IA.
create or replace function public.correo_ordenes_recibir(p_alias text, p_proveedor_id text, p_de text, p_asunto text)
returns json language plpgsql security definer set search_path = public as $$
declare
  x public.correo_ordenes; v uuid; remitente text := public._email_limpio(p_de);
  emp uuid; motivo text; tope int; quienes uuid[];
begin
  select * into x from public.correo_ordenes where alias = lower(trim(coalesce(p_alias, '')));
  if not found then return json_build_object('estado', 'sin_cuenta'); end if;

  -- el mismo mail (reintento del servicio) no se procesa dos veces
  select id into v from public.correo_ordenes_mails where cuenta_id = x.cuenta_id and proveedor_id = p_proveedor_id;
  if found then return json_build_object('estado', 'repetido', 'mail', v); end if;

  -- lecturas que quedaron colgadas: no cuentan
  update public.correo_ordenes_mails set estado = 'error', detalle = 'Se cortó la lectura'
   where cuenta_id = x.cuenta_id and estado = 'leyendo' and creado_en < now() - interval '15 minutes';

  -- el cliente B2B por quien manda: dirección exacta primero, después el dominio
  select c.id into emp
    from public.clientes c
   where c.profesional_id = x.cuenta_id and c.es_empresa and remitente <> ''
     and (lower(coalesce(c.email, '')) = remitente
          or remitente = any(c.correo_remitentes)
          or exists (select 1 from unnest(c.correo_remitentes) r where left(r, 1) = '@' and remitente like '%' || r))
   order by (lower(coalesce(c.email, '')) = remitente or remitente = any(c.correo_remitentes)) desc, c.nombre
   limit 1;

  select correo_ordenes_tope_mes into tope from public.configuracion where id = 1;
  if not public._correo_vigente(x.cuenta_id) then
    motivo := 'El correo de órdenes no está activo';
  elsif x.solo_conocidos and emp is null then
    motivo := 'Remitente desconocido: ' || left(coalesce(nullif(remitente, ''), 'sin remitente'), 120);
  elsif public._correo_usados_mes(x.cuenta_id) >= coalesce(tope, 0) then
    motivo := format('Llegaron al tope de %s mails este mes', tope);
  end if;

  insert into public.correo_ordenes_mails (cuenta_id, proveedor_id, de, asunto, estado, detalle)
  values (x.cuenta_id, left(p_proveedor_id, 200), nullif(left(remitente, 200), ''), nullif(left(trim(coalesce(p_asunto, '')), 200), ''),
          case when motivo is null then 'leyendo' else 'rechazado' end, motivo)
  on conflict (cuenta_id, proveedor_id) do nothing
  returning id into v;
  if v is null then return json_build_object('estado', 'repetido'); end if;

  if motivo is not null then
    quienes := array(select public._con_permiso(x.cuenta_id, array['tickets_asignar']));
    perform public._avisar(quienes, x.cuenta_id, 'correo_ordenes', 'Llegó una orden por mail y no se cargó',
      motivo || coalesce(' · De ' || nullif(remitente, ''), ''), '/panel/correo', jsonb_build_object('mail', v));
    return json_build_object('estado', 'rechazado', 'mail', v, 'motivo', motivo);
  end if;

  return json_build_object(
    'estado', 'ok', 'mail', v, 'cuenta', x.cuenta_id,
    'empresa_remitente', emp, 'empresa_defecto', x.empresa_defecto,
    'empresas', (select coalesce(json_agg(json_build_object('id', c.id, 'nombre', c.nombre) order by c.nombre), '[]'::json)
                   from public.clientes c where c.profesional_id = x.cuenta_id and c.es_empresa)
  );
end $$;

-- Carga los tickets que leyó la IA (cada uno ya con su cliente B2B) y avisa
create or replace function public.correo_ordenes_cargar(p_mail uuid, p_ordenes jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare
  m public.correo_ordenes_mails; o jsonb; e public.clientes; hoy date := (now() at time zone 'America/Montevideo')::date;
  nuevos int := 0; rep int := 0; sin_emp int := 0; f date; hi time; hf time; t text; quienes uuid[]; cuerpo text;
begin
  select * into m from public.correo_ordenes_mails where id = p_mail for update;
  if not found or m.estado <> 'leyendo' then return json_build_object('ok', false, 'motivo', 'mail ya procesado'); end if;

  for o in select value from jsonb_array_elements(case when jsonb_typeof(p_ordenes) = 'array' then p_ordenes else '[]'::jsonb end) loop
    select * into e from public.clientes
     where id = public.uuid_o_null(o ->> 'empresa_id') and profesional_id = m.cuenta_id and es_empresa;
    if not found then sin_emp := sin_emp + 1; continue; end if;

    t := nullif(left(trim(coalesce(o ->> 'numero_ticket', '')), 60), '');
    if t is not null and exists (select 1 from public.ordenes
                                  where profesional_id = m.cuenta_id and empresa_id = e.id and numero_ticket = t) then
      rep := rep + 1; continue;
    end if;

    f  := case when coalesce(o ->> 'fecha', '') ~ '^\d{4}-\d{2}-\d{2}$' then (o ->> 'fecha')::date else hoy end;
    hi := case when coalesce(o ->> 'hora_inicio', '') ~ '^([01]\d|2[0-3]):[0-5]\d$' then (o ->> 'hora_inicio')::time end;
    hf := case when hi is not null and coalesce(o ->> 'hora_fin', '') ~ '^([01]\d|2[0-3]):[0-5]\d$'
                    and (o ->> 'hora_fin')::time > hi then (o ->> 'hora_fin')::time end;

    insert into public.ordenes (profesional_id, empresa_id, numero_cliente, numero_ticket, fecha, hora_inicio, hora_fin,
                                cliente_final, direccion, referencia, lat, lng, pedido, acondicionamientos, moes,
                                precio_acondicionamiento, factor_moe, estado, telefono_contacto, codigo_bykom, correo_mail_id)
    values (m.cuenta_id, e.id,
            nullif(left(trim(coalesce(o ->> 'numero_cliente', '')), 60), ''), t, f, hi, hf,
            nullif(left(trim(coalesce(o ->> 'cliente_final', '')), 120), ''),
            nullif(left(trim(coalesce(o ->> 'direccion', '')), 200), ''),
            nullif(left(trim(coalesce(o ->> 'referencia', '')), 200), ''),
            case when jsonb_typeof(o -> 'lat') = 'number' and jsonb_typeof(o -> 'lng') = 'number' then (o ->> 'lat')::double precision end,
            case when jsonb_typeof(o -> 'lat') = 'number' and jsonb_typeof(o -> 'lng') = 'number' then (o ->> 'lng')::double precision end,
            nullif(left(trim(coalesce(o ->> 'pedido', '')), 2000), ''),
            1, 0, e.precio_acondicionamiento, coalesce(e.factor_moe, 1.75), 'pendiente',
            nullif(left(trim(coalesce(o ->> 'telefono', '')), 40), ''),
            nullif(left(trim(coalesce(o ->> 'codigo_bykom', '')), 60), ''),
            m.id);
    nuevos := nuevos + 1;
  end loop;

  update public.correo_ordenes_mails set
    estado = case when nuevos > 0 then 'cargado' else 'sin_ordenes' end,
    tickets = nuevos, repetidos = rep,
    detalle = nullif(concat_ws(' · ',
      case when rep > 0 then rep || case when rep = 1 then ' ya estaba cargado' else ' ya estaban cargados' end end,
      case when sin_emp > 0 then sin_emp || ' sin cliente B2B' end), '')
  where id = p_mail;

  quienes := array(select public._con_permiso(m.cuenta_id, array['tickets_asignar']));
  if nuevos > 0 then
    cuerpo := concat_ws(' · ', nullif(m.de, ''), nullif(m.asunto, ''));
    perform public._avisar(quienes, m.cuenta_id, 'correo_ordenes',
      case when nuevos = 1 then 'Llegó 1 ticket por mail' else 'Llegaron ' || nuevos || ' tickets por mail' end,
      coalesce(nullif(cuerpo, ''), 'Quedaron pendientes para agendar'), '/panel/ordenes', jsonb_build_object('mail', m.id));
  elsif sin_emp > 0 then
    perform public._avisar(quienes, m.cuenta_id, 'correo_ordenes', 'Llegó una orden por mail sin cliente B2B',
      'No supimos de qué cliente es: cargale los remitentes o elegí un cliente por defecto en Correo de órdenes.',
      '/panel/correo', jsonb_build_object('mail', m.id));
  end if;
  return json_build_object('tickets', nuevos, 'repetidos', rep, 'sin_empresa', sin_emp);
end $$;

-- Cómo terminó un mail que no se pudo cargar (no cuenta para el tope si fue un error)
create or replace function public.correo_ordenes_terminar(p_mail uuid, p_estado text, p_detalle text default null)
returns void language plpgsql security definer set search_path = public as $$
declare m public.correo_ordenes_mails;
begin
  if p_estado not in ('sin_ordenes', 'error') then raise exception 'Estado no válido'; end if;
  update public.correo_ordenes_mails set estado = p_estado, detalle = nullif(left(trim(coalesce(p_detalle, '')), 300), '')
   where id = p_mail and estado = 'leyendo'
  returning * into m;
  if found then
    perform public._avisar(array(select public._con_permiso(m.cuenta_id, array['tickets_asignar'])), m.cuenta_id, 'correo_ordenes',
      'Llegó una orden por mail que no pudimos leer',
      concat_ws(' · ', nullif(m.de, ''), nullif(m.asunto, ''), 'Cargala a mano desde Trabajos B2B'),
      '/panel/correo', jsonb_build_object('mail', m.id));
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 8. Permisos de las funciones
-- ---------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public._correo_vigente(uuid)', 'public._alias_sugerido(uuid)', 'public._correo_usados_mes(uuid)',
    'public.correo_ordenes_recibir(text, text, text, text)', 'public.correo_ordenes_cargar(uuid, jsonb)',
    'public.correo_ordenes_terminar(uuid, text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array[
    'public.correo_ordenes_mio(uuid)', 'public.correo_ordenes_guardar(uuid, text, boolean, uuid)',
    'public.correo_remitentes_guardar(uuid, text[])', 'public.correo_ordenes_admin()',
    'public.correo_ordenes_regalar(uuid, timestamptz, boolean, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
grant execute on function public._alias_correo_valido(text) to authenticated, service_role;
grant execute on function public._email_limpio(text) to authenticated, service_role;

-- =====================================================================
-- LISTO. Para revisar: el precio y el dominio del correo de órdenes
-- =====================================================================
select correo_ordenes_precio, correo_ordenes_tope_mes, correo_ordenes_dominio from public.configuracion where id = 1;
