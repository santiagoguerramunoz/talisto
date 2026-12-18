-- =====================================================================
--  TaOK! / TaListo!  ·  38 · EQUIPOS CON NÚMERO, PORTAL DEL CLIENTE Y QR
--  · Cada cosa que se mantiene es un EQUIPO con su código: CCTV-001,
--    PIS-003, AA-012… (el prefijo sale del tipo de equipo y cada empresa
--    lo puede cambiar). Un cliente tiene varios equipos, cada uno en su
--    dirección, con su planilla y su historial.
--  · Una visita (ticket) puede revisar varios equipos: una planilla por
--    equipo. La firma, las fotos generales y los materiales siguen siendo
--    de la visita.
--  · Link privado del cliente (/c/…) para ver sus equipos, el historial,
--    los informes PDF y los gráficos, sin crearse una cuenta.
--  · Etiqueta con QR por equipo (/e/…): el técnico lo abre en la app y
--    cualquiera ve solo el código y quién lo mantiene.
--  · Lo que ya estaba cargado pasa solo: un equipo por cada cliente,
--    dirección y planilla, y cada ticket queda con su equipo. Antes se
--    guarda una copia de los registros en _respaldo_registros_38.
--  Correr COMPLETO en Supabase > SQL Editor > New query > Run
--  (después del 37). Se puede correr más de una vez.
-- =====================================================================

do $$
begin
  if to_regclass('public.preventivo_registros') is null or to_regprocedure('public.informe_preventivo(uuid)') is null
     and to_regprocedure('public.informe_preventivo(uuid, uuid)') is null then
    raise exception 'Primero corré 36_mantenimiento_preventivo.sql y 37_preventivo_informe.sql';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 0. Copia de seguridad de las planillas cargadas hasta hoy (solo la primera vez)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public._respaldo_registros_38') is null then
    create table public._respaldo_registros_38 as select now() as respaldado_en, r.* from public.preventivo_registros r;
    alter table public._respaldo_registros_38 enable row level security;
    revoke all on public._respaldo_registros_38 from public, anon, authenticated;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------
-- Textos al azar sin letras que se confunden (para links y QR)
create or replace function public._token(n int)
returns text language sql volatile as $$
  select string_agg(substr('abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 56), 1), '' order by i)
    from (select decode(replace(gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex') as b) x,
         lateral (select i from generate_series(0, 47) i where i % 16 not in (6, 8) limit greatest(1, least(n, 40))) s;
$$;

-- Tipos de equipo de cada empresa (Cámaras CCTV → CCTV-001)
create table if not exists public.equipo_tipos (
  id              uuid primary key default gen_random_uuid(),
  profesional_id  uuid not null references public.profesionales(id) on delete cascade,
  nombre          text not null check (length(trim(nombre)) between 1 and 60),
  prefijo         text not null check (prefijo ~ '^[A-Z0-9]{1,6}$'),
  planilla_id     uuid references public.planillas(id) on delete set null,   -- la planilla que usa por defecto
  orden           int not null default 0,
  siguiente       int not null default 1 check (siguiente >= 1),
  creado_en       timestamptz not null default now(),
  unique (profesional_id, prefijo)
);
create index if not exists equipo_tipos_cuenta_idx on public.equipo_tipos (profesional_id);

-- Los equipos (lo que se mantiene)
--   datos: [{ k, v }] (frigorías, litros, cantidad de cámaras…)
create table if not exists public.equipos (
  id              uuid primary key default gen_random_uuid(),
  profesional_id  uuid not null references public.profesionales(id) on delete cascade,
  cliente_id      uuid not null references public.clientes(id) on delete cascade,
  direccion_id    uuid references public.direcciones(id) on delete set null,
  tipo_id         uuid references public.equipo_tipos(id) on delete set null,
  codigo          text not null check (codigo ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  nombre          text not null check (length(trim(nombre)) between 1 and 120),
  ubicacion       text check (ubicacion is null or length(ubicacion) <= 120),
  marca           text check (marca is null or length(marca) <= 80),
  modelo          text check (modelo is null or length(modelo) <= 80),
  serie           text check (serie is null or length(serie) <= 80),
  instalado_en    date,
  datos           jsonb not null default '[]'::jsonb check (jsonb_typeof(datos) = 'array' and jsonb_array_length(datos) <= 20),
  notas           text check (notas is null or length(notas) <= 1000),
  planilla_id     uuid references public.planillas(id) on delete set null,   -- si tiene una propia (si no, la del tipo)
  activo          boolean not null default true,
  qr              text not null unique default public._token(10),
  migracion       text unique,                                                -- clave del pase automático (SQL 38)
  creado_por      uuid references public.perfiles(id) on delete set null,
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now(),
  unique (profesional_id, codigo)
);
create index if not exists equipos_cliente_idx on public.equipos (cliente_id);
create index if not exists equipos_cuenta_idx on public.equipos (profesional_id);

-- Qué equipos revisa cada programación
create table if not exists public.preventivo_equipos (
  preventivo_id  uuid not null references public.preventivos(id) on delete cascade,
  equipo_id      uuid not null references public.equipos(id) on delete cascade,
  orden          smallint not null default 0,
  primary key (preventivo_id, equipo_id)
);
create index if not exists preventivo_equipos_equipo_idx on public.preventivo_equipos (equipo_id);

-- La planilla de cada equipo en cada ticket (la visita sigue en preventivo_registros:
-- firma, fotos, materiales y observaciones generales)
create table if not exists public.equipo_registros (
  id               uuid primary key default gen_random_uuid(),
  turno_id         uuid not null references public.turnos(id) on delete cascade,
  equipo_id        uuid references public.equipos(id) on delete set null,
  profesional_id   uuid not null references public.profesionales(id) on delete cascade,
  planilla_id      uuid references public.planillas(id) on delete set null,
  codigo           text not null,               -- copia: el historial no cambia si después se edita el equipo
  equipo_nombre    text not null,
  nombre           text not null,               -- nombre de la planilla
  items            jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  respuestas       jsonb not null default '{}'::jsonb check (jsonb_typeof(respuestas) = 'object'),
  resumen          jsonb not null default '{}'::jsonb,
  observaciones    text check (observaciones is null or length(observaciones) <= 2000),
  orden            smallint not null default 0,
  actualizado_por  uuid references public.perfiles(id) on delete set null,
  actualizado_en   timestamptz,
  creado_en        timestamptz not null default now(),
  unique (turno_id, equipo_id)
);
create index if not exists equipo_registros_equipo_idx on public.equipo_registros (equipo_id);
create index if not exists equipo_registros_cuenta_idx on public.equipo_registros (profesional_id);

drop trigger if exists talisto_equipo_registro_resumen on public.equipo_registros;
create trigger talisto_equipo_registro_resumen before insert or update of items, respuestas on public.equipo_registros
  for each row execute function public._registro_resumen();

-- Link privado de cada cliente (uno por cliente; se puede renovar o apagar)
create table if not exists public.cliente_portales (
  cliente_id      uuid primary key references public.clientes(id) on delete cascade,
  profesional_id  uuid not null references public.profesionales(id) on delete cascade,
  token           text not null unique,
  activo          boolean not null default true,
  creado_por      uuid references public.perfiles(id) on delete set null,
  creado_en       timestamptz not null default now(),
  ultimo_acceso   timestamptz,
  accesos         int not null default 0
);

-- ---------------------------------------------------------------------
-- 2. Tipos y códigos
-- ---------------------------------------------------------------------
create or replace function public._tipos_base()
returns table (prefijo text, nombre text, clave text, orden int) language sql immutable as $$
  values ('CCTV', 'Cámaras (CCTV)', 'cámar|camar|cctv|dvr|nvr', 1),
         ('ALM',  'Alarma', 'alarm', 2),
         ('PIS',  'Piscina', 'piscin|pileta', 3),
         ('AA',   'Aire acondicionado', 'aire|split|clima', 4),
         ('TAB',  'Tablero eléctrico', 'tablero|eléctric|electric', 5),
         ('POR',  'Portón automático', 'port[oó]n|portones', 6),
         ('REF',  'Refrigeración', 'refrig|cámara de frío|frio|frío', 7),
         ('BOM',  'Bomba / tanque', 'bomba|tanque|sanitari', 8),
         ('GEN',  'Otro equipo', '', 9);
$$;

-- Crea los tipos de siempre la primera vez (con la planilla que les corresponde, si ya existe)
create or replace function public._asegurar_tipos(p_cuenta uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.equipo_tipos where profesional_id = p_cuenta) then return; end if;
  insert into public.equipo_tipos (profesional_id, prefijo, nombre, orden, planilla_id)
  select p_cuenta, b.prefijo, b.nombre, b.orden,
         case when b.clave <> '' then
           (select pl.id from public.planillas pl
             where pl.profesional_id = p_cuenta and pl.activa and lower(pl.nombre) ~ b.clave
             order by pl.nombre limit 1) end
    from public._tipos_base() b
  on conflict (profesional_id, prefijo) do nothing;
end $$;

-- El tipo que mejor le queda a un nombre (de planilla o de equipo)
create or replace function public._tipo_por_texto(p_cuenta uuid, p_texto text)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  select t.id into v from public._tipos_base() b
    join public.equipo_tipos t on t.profesional_id = p_cuenta and t.prefijo = b.prefijo
   where b.clave <> '' and lower(coalesce(p_texto, '')) ~ b.clave
   order by b.orden limit 1;
  if v is null then
    select id into v from public.equipo_tipos where profesional_id = p_cuenta and prefijo = 'GEN';
  end if;
  if v is null then
    select id into v from public.equipo_tipos where profesional_id = p_cuenta order by orden, prefijo limit 1;
  end if;
  return v;
end $$;

-- El próximo código libre de un tipo: AA-001, AA-002…
create or replace function public._siguiente_codigo(p_tipo uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_pre text; v_n int; v_cuenta uuid; v_cod text; i int := 0;
begin
  loop
    update public.equipo_tipos set siguiente = siguiente + 1 where id = p_tipo
    returning prefijo, siguiente - 1, profesional_id into v_pre, v_n, v_cuenta;
    if v_pre is null then raise exception 'Ese tipo de equipo ya no existe'; end if;
    v_cod := v_pre || '-' || lpad(v_n::text, 3, '0');
    exit when not exists (select 1 from public.equipos where profesional_id = v_cuenta and codigo = v_cod);
    i := i + 1;
    if i > 5000 then raise exception 'No encontramos un código libre para ese tipo'; end if;
  end loop;
  return v_cod;
end $$;

-- ---------------------------------------------------------------------
-- 3. La planilla de cada equipo dentro del ticket
-- ---------------------------------------------------------------------
-- El resumen de la visita = la suma de los equipos (así siguen andando los avisos,
-- los chips de "Planilla 7/10" y el control al cerrar el ticket)
create or replace function public._resumen_turno(p_turno uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.equipo_registros where turno_id = p_turno) then
    update public.preventivo_registros r set resumen = (
      select jsonb_build_object(
        'total',     coalesce(sum((e.resumen ->> 'total')::int), 0),
        'completos', coalesce(sum((e.resumen ->> 'completos')::int), 0),
        'alertas',   coalesce(sum((e.resumen ->> 'alertas')::int), 0),
        'equipos',   count(*),
        'faltan',    coalesce((select jsonb_agg(e2.codigo || ': ' || f order by e2.orden, e2.codigo, n)
                                 from public.equipo_registros e2,
                                      jsonb_array_elements_text(coalesce(e2.resumen -> 'faltan', '[]'::jsonb)) with ordinality as x(f, n)
                                where e2.turno_id = p_turno), '[]'::jsonb))
        from public.equipo_registros e where e.turno_id = p_turno)
     where r.turno_id = p_turno;
  else
    update public.preventivo_registros set resumen = public._resumen_planilla(items, respuestas) where turno_id = p_turno;
  end if;
end $$;

create or replace function public._equipo_registro_cambio()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public._resumen_turno(coalesce(new.turno_id, old.turno_id));
  return null;
end $$;
drop trigger if exists talisto_equipo_registro_cambio on public.equipo_registros;
create trigger talisto_equipo_registro_cambio after insert or update of items, respuestas, resumen, codigo, orden or delete on public.equipo_registros
  for each row execute function public._equipo_registro_cambio();

-- Nombre corto de la visita: "AA-001 · Aire acondicionado", "AA-001, AA-002 y PIS-001" o "AA-001, AA-002, AA-003 y 4 equipos más"
create or replace function public._nombre_visita(p_turno uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare cods text[]; v_nom text; n int;
begin
  select array_agg(codigo order by orden, codigo), min(nombre), count(*) into cods, v_nom, n
    from public.equipo_registros where turno_id = p_turno;
  if coalesce(n, 0) = 0 then return null; end if;
  if n = 1 then return cods[1] || ' · ' || v_nom; end if;
  if n <= 4 then return array_to_string(cods[1:n - 1], ', ') || ' y ' || cods[n]; end if;
  return array_to_string(cods[1:3], ', ') || ' y ' || (n - 3) || ' equipos más';
end $$;

-- Pone (o actualiza) los equipos de un ticket. Los que ya tienen algo cargado no se tocan.
--   Planilla de cada equipo: la suya > la de la programación > la del tipo
create or replace function public._adjuntar_equipos(p_turno uuid, p_equipos uuid[], p_planilla uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_cuenta uuid; e record; pl public.planillas; v_pla uuid;
begin
  select profesional_id into v_cuenta from public.turnos where id = p_turno;
  if v_cuenta is null then raise exception 'Ese ticket ya no existe'; end if;
  p_equipos := coalesce(p_equipos, '{}');

  insert into public.preventivo_registros (turno_id, profesional_id, planilla_id, nombre, items)
  values (p_turno, v_cuenta, null, 'Mantenimiento', '[]'::jsonb)
  on conflict (turno_id) do nothing;

  delete from public.equipo_registros
   where turno_id = p_turno and respuestas = '{}'::jsonb and (equipo_id is null or not (equipo_id = any(p_equipos)));

  for e in
    select eq.*, u.ord from unnest(p_equipos) with ordinality as u(id, ord)
      join public.equipos eq on eq.id = u.id and eq.profesional_id = v_cuenta
  loop
    v_pla := coalesce(e.planilla_id, p_planilla, (select planilla_id from public.equipo_tipos where id = e.tipo_id));
    pl := null;
    if v_pla is not null then
      select * into pl from public.planillas where id = v_pla and profesional_id = v_cuenta;
    end if;
    insert into public.equipo_registros (turno_id, equipo_id, profesional_id, planilla_id, codigo, equipo_nombre, nombre, items, orden)
    values (p_turno, e.id, v_cuenta, pl.id, e.codigo, e.nombre, coalesce(pl.nombre, 'Sin planilla'), coalesce(pl.items, '[]'::jsonb), e.ord)
    on conflict (turno_id, equipo_id) do update
      set planilla_id = excluded.planilla_id, codigo = excluded.codigo, equipo_nombre = excluded.equipo_nombre,
          nombre = excluded.nombre, items = excluded.items, orden = excluded.orden
      where public.equipo_registros.respuestas = '{}'::jsonb;
  end loop;

  update public.preventivo_registros set nombre = coalesce(public._nombre_visita(p_turno), nombre) where turno_id = p_turno;
  perform public._resumen_turno(p_turno);
end $$;

-- ---------------------------------------------------------------------
-- 4. Pase automático de lo que ya estaba cargado
-- ---------------------------------------------------------------------
create or replace function public._migrar_equipos_38()
returns json language plpgsql security definer set search_path = public as $$
declare
  r record; v_eq uuid; v_tipo uuid; v_clave text; v_cod text; v_nombre text; v_pla uuid;
  n_eq int := 0; n_prog int := 0; n_tick int := 0;
begin
  -- a) Una programación = un equipo (cliente + dirección + planilla)
  for r in
    select p.*, pl.nombre as planilla_nombre
      from public.preventivos p left join public.planillas pl on pl.id = p.planilla_id
     where p.planilla_id is not null
       and not exists (select 1 from public.preventivo_equipos pe where pe.preventivo_id = p.id)
     order by p.creado_en
  loop
    perform public._asegurar_tipos(r.profesional_id);
    v_clave := concat_ws(':', r.profesional_id, r.cliente_id, coalesce(r.direccion_id::text, '-'), r.planilla_id);
    select id into v_eq from public.equipos where migracion = v_clave;
    if v_eq is null then
      v_tipo := public._tipo_por_texto(r.profesional_id, r.planilla_nombre);
      v_cod := public._siguiente_codigo(v_tipo);
      insert into public.equipos (profesional_id, cliente_id, direccion_id, tipo_id, codigo, nombre, planilla_id, migracion, creado_por)
      values (r.profesional_id, r.cliente_id, r.direccion_id, v_tipo, v_cod, coalesce(r.planilla_nombre, 'Equipo'), r.planilla_id, v_clave, r.creado_por)
      returning id into v_eq;
      n_eq := n_eq + 1;
    end if;
    insert into public.preventivo_equipos (preventivo_id, equipo_id, orden) values (r.id, v_eq, 1) on conflict do nothing;
    n_prog := n_prog + 1;
  end loop;

  -- b) Cada ticket con planilla pasa a tener su equipo
  for r in
    select pr.*, t.cliente_id, t.direccion_id, t.preventivo_id
      from public.preventivo_registros pr join public.turnos t on t.id = pr.turno_id
     where jsonb_array_length(pr.items) > 0
       and not exists (select 1 from public.equipo_registros er where er.turno_id = pr.turno_id)
       and t.cliente_id is not null
  loop
    perform public._asegurar_tipos(r.profesional_id);
    v_eq := null;
    -- el de su programación, si la tiene
    if r.preventivo_id is not null then
      select pe.equipo_id into v_eq from public.preventivo_equipos pe where pe.preventivo_id = r.preventivo_id order by pe.orden limit 1;
    end if;
    if v_eq is null then
      v_clave := concat_ws(':', r.profesional_id, r.cliente_id, coalesce(r.direccion_id::text, '-'), coalesce(r.planilla_id::text, md5(r.nombre)));
      select id into v_eq from public.equipos where migracion = v_clave;
      if v_eq is null then
        v_tipo := public._tipo_por_texto(r.profesional_id, r.nombre);
        v_cod := public._siguiente_codigo(v_tipo);
        v_pla := case when exists (select 1 from public.planillas where id = r.planilla_id) then r.planilla_id end;
        insert into public.equipos (profesional_id, cliente_id, direccion_id, tipo_id, codigo, nombre, planilla_id, migracion)
        values (r.profesional_id, r.cliente_id, r.direccion_id, v_tipo, v_cod, coalesce(nullif(trim(r.nombre), ''), 'Equipo'), v_pla, v_clave)
        returning id into v_eq;
        n_eq := n_eq + 1;
      end if;
    end if;
    select codigo, nombre into v_cod, v_nombre from public.equipos where id = v_eq;
    insert into public.equipo_registros (turno_id, equipo_id, profesional_id, planilla_id, codigo, equipo_nombre, nombre, items, respuestas,
                                         orden, actualizado_por, actualizado_en, creado_en)
    values (r.turno_id, v_eq, r.profesional_id,
            case when exists (select 1 from public.planillas where id = r.planilla_id) then r.planilla_id end,
            v_cod, v_nombre, r.nombre, r.items, r.respuestas, 1, r.actualizado_por, r.actualizado_en, r.creado_en)
    on conflict (turno_id, equipo_id) do nothing;
    -- las fotos de un control quedan con su equipo
    update public.preventivo_registros p
       set fotos = coalesce((select jsonb_agg(case when x ? 'item' then x || jsonb_build_object('registro', er.id) else x end order by n)
                               from jsonb_array_elements(p.fotos) with ordinality as f(x, n),
                                    public.equipo_registros er
                              where er.turno_id = p.turno_id and er.equipo_id = v_eq), p.fotos),
           items = '[]'::jsonb, respuestas = '{}'::jsonb, planilla_id = null
     where p.turno_id = r.turno_id;
    update public.preventivo_registros set nombre = coalesce(public._nombre_visita(r.turno_id), nombre) where turno_id = r.turno_id;
    perform public._resumen_turno(r.turno_id);
    n_tick := n_tick + 1;
  end loop;
  return json_build_object('equipos_creados', n_eq, 'programaciones', n_prog, 'tickets', n_tick);
end $$;

-- ---------------------------------------------------------------------
-- 5. Programaciones y tickets (versiones nuevas de las del 36)
-- ---------------------------------------------------------------------
-- Las planillas: si se edita una, los tickets sin empezar (también los de cada equipo) toman la nueva
create or replace function public.guardar_planilla(p_cuenta uuid, p_id uuid, p_nombre text, p_categoria smallint, p_items jsonb, p_activa boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_items jsonb; v_id uuid := p_id; v_nombre text := left(trim(coalesce(p_nombre, '')), 80);
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  if p_cuenta is distinct from uid then raise exception 'Las planillas las arma la cuenta principal de la empresa'; end if;
  perform public._exigir_preventivo(p_cuenta);
  if v_nombre = '' then raise exception 'Ponele nombre a la planilla'; end if;
  if p_categoria is not null and not exists (select 1 from public.categorias where id = p_categoria) then p_categoria := null; end if;
  v_items := public._normalizar_items(p_items);
  if exists (select 1 from public.planillas where profesional_id = p_cuenta and lower(trim(nombre)) = lower(v_nombre) and id is distinct from v_id) then
    raise exception 'Ya tenés una planilla con ese nombre';
  end if;
  if v_id is null then
    if (select count(*) from public.planillas where profesional_id = p_cuenta) >= 100 then
      raise exception 'Llegaste a 100 planillas: borrá alguna que no uses';
    end if;
    insert into public.planillas (profesional_id, nombre, categoria_id, items, activa)
    values (p_cuenta, v_nombre, p_categoria, v_items, coalesce(p_activa, true))
    returning id into v_id;
  else
    update public.planillas set nombre = v_nombre, categoria_id = p_categoria, items = v_items,
                                activa = coalesce(p_activa, activa), actualizado_en = now()
     where id = v_id and profesional_id = p_cuenta;
    if not found then raise exception 'Esa planilla no es de esta cuenta'; end if;
    update public.preventivo_registros r set items = v_items, nombre = v_nombre
      from public.turnos t
     where r.planilla_id = v_id and t.id = r.turno_id and r.respuestas = '{}'::jsonb
       and t.estado in ('pendiente', 'confirmado', 'por_agendar');
    update public.equipo_registros r set items = v_items, nombre = v_nombre
      from public.turnos t
     where r.planilla_id = v_id and t.id = r.turno_id and r.respuestas = '{}'::jsonb
       and t.estado in ('pendiente', 'confirmado', 'por_agendar');
  end if;
  return v_id;
end $$;

-- Crea los tickets que faltan de una programación (con sus equipos)
create or replace function public._generar_preventivo(p_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  p public.preventivos; hoy date := (now() at time zone 'America/Montevideo')::date;
  d date; tope date; ini timestamptz; nuevo uuid; num int; n int := 0; dir uuid; v_titulo text; v_notas text; asig uuid;
  v_planilla text; para uuid[]; v_equipos uuid[]; v_codigos text;
begin
  select * into p from public.preventivos where id = p_id for update;
  if not found or not p.activo or public.plan_de(p.profesional_id) <> 'business' then return 0; end if;
  tope := hoy + p.anticipacion;
  if p.hasta is not null then tope := least(tope, p.hasta); end if;
  d := greatest(p.desde, hoy, coalesce(p.generado_hasta + 1, p.desde));
  if d > tope then return 0; end if;

  dir := case when p.direccion_id is not null and exists (select 1 from public.direcciones where id = p.direccion_id and cliente_id = p.cliente_id)
              then p.direccion_id end;
  asig := case when p.asignado_a is null then null
               when p.asignado_a = p.profesional_id or public._es_del_equipo(p.profesional_id, p.asignado_a) then p.asignado_a end;
  select coalesce(array_agg(e.id order by pe.orden, e.codigo), '{}'), string_agg(e.codigo, ', ' order by pe.orden, e.codigo)
    into v_equipos, v_codigos
    from public.preventivo_equipos pe join public.equipos e on e.id = pe.equipo_id
   where pe.preventivo_id = p.id and e.activo;
  select nombre into v_planilla from public.planillas where id = p.planilla_id;
  v_titulo := p.titulo;
  v_notas := concat_ws(E'\n', p.titulo || coalesce(' · ' || v_codigos, ' · ' || v_planilla, ''), nullif(trim(coalesce(p.notas, '')), ''));

  while d <= tope loop
    if public._preventivo_toca(p, d) then
      ini := (d + p.hora) at time zone 'America/Montevideo';
      nuevo := null;
      begin
        insert into public.turnos (profesional_id, cliente_id, direccion_id, titulo, inicio, fin, tipo, estado, notas, asignado_a,
                                   preventivo_id, preventivo_fecha)
        values (p.profesional_id, p.cliente_id, dir, v_titulo, ini, ini + make_interval(mins => p.minutos), 'trabajo', 'confirmado',
                v_notas, asig, p.id, d)
        returning id, numero into nuevo, num;
      exception
        when unique_violation then nuevo := null;
        when exclusion_violation then
          begin
            insert into public.turnos (profesional_id, cliente_id, direccion_id, titulo, inicio, fin, tipo, estado, notas, nota_estado,
                                       preventivo_id, preventivo_fecha)
            values (p.profesional_id, p.cliente_id, dir, v_titulo, ini, ini + make_interval(mins => p.minutos), 'trabajo', 'por_agendar',
                    v_notas, 'Chocaba con otro trabajo a esa hora: elegí otro horario u otra persona', p.id, d)
            returning id, numero into nuevo, num;
            select array_agg(x) into para from public._con_permiso(p.profesional_id, array['agenda', 'tickets_asignar']) x;
            perform public._avisar(para, p.profesional_id, 'ticket_por_agendar', 'Ticket Nº ' || lpad(num::text, 4, '0') || ' para agendar',
              concat_ws(' · ', (select nombre from public.clientes where id = p.cliente_id), 'Mantenimiento del ' || to_char(d, 'DD/MM'),
                        'chocaba con otro trabajo'),
              '/panel/equipo', jsonb_build_object('turno', nuevo));
          exception when unique_violation then nuevo := null;
          end;
      end;
      if nuevo is not null then
        n := n + 1;
        if cardinality(v_equipos) > 0 then
          perform public._adjuntar_equipos(nuevo, v_equipos, p.planilla_id);
        elsif p.planilla_id is not null then
          perform public._adjuntar_planilla(nuevo, p.planilla_id);
        end if;
        if auth.uid() is null and asig is not null then
          perform public._avisar(array[asig], p.profesional_id, 'trabajo_asignado',
            'Nuevo trabajo: ' || coalesce(public._titulo_trabajo('turno', nuevo), v_titulo),
            concat_ws(' · ', to_char(ini at time zone 'America/Montevideo', 'DD/MM HH24:MI'), public._lugar_trabajo('turno', nuevo)),
            '/panel?trabajo=turno:' || nuevo, jsonb_build_object('trabajo', 'turno', 'id', nuevo));
        end if;
      end if;
    end if;
    d := d + 1;
  end loop;

  update public.preventivos set generado_hasta = greatest(coalesce(generado_hasta, tope), tope) where id = p.id;
  return n;
end $$;

-- Borra los tickets futuros que nadie tocó (tampoco en la planilla de ningún equipo)
create or replace function public._limpiar_futuros_preventivo(p_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare t record; n int := 0;
begin
  for t in
    select tu.id from public.turnos tu
     where tu.preventivo_id = p_id and tu.inicio >= now()
       and tu.estado in ('pendiente', 'confirmado', 'por_agendar')
       and coalesce(tu.tiempos, '[]'::jsonb) = '[]'::jsonb
       and not exists (select 1 from public.preventivo_registros r
                        where r.turno_id = tu.id and (r.respuestas <> '{}'::jsonb or jsonb_array_length(r.fotos) > 0 or r.firma_ruta is not null))
       and not exists (select 1 from public.equipo_registros er where er.turno_id = tu.id and er.respuestas <> '{}'::jsonb)
  loop
    begin
      delete from public.turnos where id = t.id;
      n := n + 1;
    exception when others then
      null;
    end;
  end loop;
  return n;
end $$;

-- Crear o editar una programación. Nuevo: p.equipos = [id, …] (si no viene, quedan los que tenía)
create or replace function public.guardar_preventivo(p_cuenta uuid, p_id uuid, p jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); v_id uuid := p_id; viejo public.preventivos;
  v_cli uuid := public.uuid_o_null(p ->> 'cliente_id'); v_dir uuid := public.uuid_o_null(p ->> 'direccion_id');
  v_pla uuid := public.uuid_o_null(p ->> 'planilla_id'); v_asig uuid := public.uuid_o_null(p ->> 'asignado_a');
  v_frec text := coalesce(p ->> 'frecuencia', 'semanal'); v_cada int := coalesce(public._num(p -> 'cada')::int, 1);
  v_dias smallint[]; v_dia_mes int := public._num(p -> 'dia_mes')::int;
  v_hora time; v_min int := coalesce(public._num(p -> 'minutos')::int, 60);
  v_desde date; v_hasta date; v_ant int := coalesce(public._num(p -> 'anticipacion')::int, 7);
  v_activo boolean := coalesce((p ->> 'activo')::boolean, true);
  v_titulo text := coalesce(nullif(left(trim(coalesce(p ->> 'titulo', '')), 160), ''), 'Mantenimiento programado');
  v_notas text := nullif(left(trim(coalesce(p ->> 'notas', '')), 2000), '');
  v_con_eq boolean := p ? 'equipos'; v_eqs uuid[]; v_eq_viejos uuid[];
  borrados int := 0; creados int := 0;
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  if not public._coordina(p_cuenta) then raise exception 'No tenés permiso para programar tickets en esta empresa'; end if;
  perform public._exigir_preventivo(p_cuenta);

  if v_cli is null or not exists (select 1 from public.clientes where id = v_cli and profesional_id = p_cuenta) then
    raise exception 'Elegí el cliente';
  end if;
  if v_dir is not null and not exists (select 1 from public.direcciones where id = v_dir and cliente_id = v_cli) then
    raise exception 'Esa dirección no es de ese cliente';
  end if;
  if v_pla is not null and not exists (select 1 from public.planillas where id = v_pla and profesional_id = p_cuenta) then
    raise exception 'Esa planilla no es de esta empresa';
  end if;
  if v_asig is not null and v_asig <> p_cuenta and not public._es_del_equipo(p_cuenta, v_asig) then
    raise exception 'Esa persona no es del equipo';
  end if;
  if v_con_eq then
    select coalesce(array_agg(u.id order by u.n), '{}') into v_eqs
      from (select distinct on (public.uuid_o_null(x)) public.uuid_o_null(x) as id, n
              from jsonb_array_elements_text(case when jsonb_typeof(p -> 'equipos') = 'array' then p -> 'equipos' else '[]'::jsonb end)
                   with ordinality as e(x, n)
             where public.uuid_o_null(x) is not null
             order by public.uuid_o_null(x), n) u;
    if cardinality(v_eqs) > 30 then raise exception 'Una programación puede revisar hasta 30 equipos'; end if;
    if exists (select 1 from unnest(v_eqs) u(id)
                where not exists (select 1 from public.equipos e where e.id = u.id and e.profesional_id = p_cuenta and e.cliente_id = v_cli)) then
      raise exception 'Algún equipo elegido no es de ese cliente';
    end if;
  end if;
  if v_frec not in ('semanal', 'mensual', 'dias') then raise exception 'Elegí cada cuánto se repite'; end if;
  if v_cada < 1 or v_cada > 60 then raise exception 'El intervalo va de 1 a 60'; end if;
  if v_frec = 'semanal' then
    select coalesce(array_agg(distinct x::smallint order by x::smallint), '{}') into v_dias
      from jsonb_array_elements_text(coalesce(p -> 'dias', '[]'::jsonb)) x where x ~ '^[0-6]$';
    if cardinality(v_dias) = 0 then raise exception 'Elegí al menos un día de la semana'; end if;
    if v_cada > 12 then raise exception 'Cada semana va de 1 a 12'; end if;
  else
    v_dias := '{}';
  end if;
  if v_frec = 'mensual' then
    if v_dia_mes is null or v_dia_mes < 1 or v_dia_mes > 31 then raise exception 'Elegí el día del mes'; end if;
    if v_cada > 12 then raise exception 'Cada mes va de 1 a 12'; end if;
  else
    v_dia_mes := null;
  end if;
  begin
    v_hora := coalesce(nullif(p ->> 'hora', '')::time, '09:00');
    v_desde := coalesce(nullif(p ->> 'desde', '')::date, (now() at time zone 'America/Montevideo')::date);
    v_hasta := nullif(p ->> 'hasta', '')::date;
  exception when others then
    raise exception 'Revisá la hora y las fechas';
  end;
  if v_hasta is not null and v_hasta < v_desde then raise exception 'La fecha de fin tiene que ser después del comienzo'; end if;
  if v_min < 15 or v_min > 720 then raise exception 'La duración va de 15 minutos a 12 horas'; end if;
  if v_ant < 0 or v_ant > 60 then raise exception 'La anticipación va de 0 a 60 días'; end if;

  if v_id is null then
    if (select count(*) from public.preventivos where profesional_id = p_cuenta) >= 500 then
      raise exception 'Llegaste al máximo de programaciones';
    end if;
    insert into public.preventivos (profesional_id, cliente_id, direccion_id, planilla_id, titulo, notas, asignado_a, frecuencia, cada,
                                    dias, dia_mes, hora, minutos, desde, hasta, anticipacion, activo, creado_por)
    values (p_cuenta, v_cli, v_dir, v_pla, v_titulo, v_notas, v_asig, v_frec, v_cada, v_dias, v_dia_mes, v_hora, v_min,
            v_desde, v_hasta, v_ant, v_activo, uid)
    returning id into v_id;
    if v_con_eq then
      insert into public.preventivo_equipos (preventivo_id, equipo_id, orden)
      select v_id, u.id, u.n from unnest(v_eqs) with ordinality as u(id, n);
    end if;
  else
    select * into viejo from public.preventivos where id = v_id and profesional_id = p_cuenta for update;
    if not found then raise exception 'Esa programación no es de esta empresa'; end if;
    select coalesce(array_agg(equipo_id order by orden, equipo_id), '{}') into v_eq_viejos from public.preventivo_equipos where preventivo_id = v_id;
    update public.preventivos set cliente_id = v_cli, direccion_id = v_dir, planilla_id = v_pla, titulo = v_titulo, notas = v_notas,
           asignado_a = v_asig, frecuencia = v_frec, cada = v_cada, dias = v_dias, dia_mes = v_dia_mes, hora = v_hora, minutos = v_min,
           desde = v_desde, hasta = v_hasta, anticipacion = v_ant, activo = v_activo, actualizado_en = now()
     where id = v_id;
    if v_con_eq then
      delete from public.preventivo_equipos where preventivo_id = v_id;
      insert into public.preventivo_equipos (preventivo_id, equipo_id, orden)
      select v_id, u.id, u.n from unnest(v_eqs) with ordinality as u(id, n);
    elsif viejo.cliente_id is distinct from v_cli then
      delete from public.preventivo_equipos where preventivo_id = v_id;   -- eran de otro cliente
    end if;
    if (viejo.cliente_id, viejo.direccion_id, viejo.planilla_id, viejo.titulo, viejo.notas, viejo.asignado_a, viejo.frecuencia, viejo.cada,
        viejo.dias, viejo.dia_mes, viejo.hora, viejo.minutos, viejo.desde, viejo.hasta, viejo.activo)
       is distinct from
       (v_cli, v_dir, v_pla, v_titulo, v_notas, v_asig, v_frec, v_cada, v_dias, v_dia_mes, v_hora, v_min, v_desde, v_hasta, v_activo)
       or (v_con_eq and (select array_agg(x order by x) from unnest(v_eqs) x) is distinct from (select array_agg(x order by x) from unnest(v_eq_viejos) x))
    then
      borrados := public._limpiar_futuros_preventivo(v_id);
      update public.preventivos set generado_hasta = null where id = v_id;
    end if;
  end if;

  creados := public._generar_preventivo(v_id);
  return json_build_object('id', v_id, 'creados', creados, 'reemplazados', borrados);
end $$;

-- Las programaciones de la empresa (ahora con sus equipos)
create or replace function public.mis_preventivos(p_cuenta uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public._coordina(p_cuenta) then raise exception 'No tenés permiso para ver los mantenimientos de esta empresa'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', p.id, 'cliente_id', p.cliente_id, 'cliente', c.nombre, 'color', c.color, 'es_empresa', c.es_empresa,
      'direccion_id', p.direccion_id, 'direccion', d.direccion, 'planilla_id', p.planilla_id, 'planilla', pl.nombre,
      'titulo', p.titulo, 'notas', p.notas, 'asignado_a', p.asignado_a, 'asignado', public._nombre_de(p.asignado_a),
      'frecuencia', p.frecuencia, 'cada', p.cada, 'dias', p.dias, 'dia_mes', p.dia_mes, 'hora', to_char(p.hora, 'HH24:MI'),
      'minutos', p.minutos, 'desde', p.desde, 'hasta', p.hasta, 'anticipacion', p.anticipacion, 'activo', p.activo,
      'equipos', coalesce((select json_agg(json_build_object('id', e.id, 'codigo', e.codigo, 'nombre', e.nombre, 'activo', e.activo)
                                           order by pe.orden, e.codigo)
                             from public.preventivo_equipos pe join public.equipos e on e.id = pe.equipo_id
                            where pe.preventivo_id = p.id), '[]'::json),
      'proximas', public._preventivo_proximas(p, 3),
      'proximo', (select json_build_object('id', t.id, 'numero', t.numero, 'inicio', t.inicio, 'estado', t.estado,
                                           'asignado', public._nombre_de(t.asignado_a))
                    from public.turnos t
                   where t.preventivo_id = p.id and t.estado in ('pendiente', 'confirmado', 'por_agendar')
                     and t.inicio >= date_trunc('day', now() at time zone 'America/Montevideo') at time zone 'America/Montevideo'
                   order by t.inicio limit 1),
      'ultimo', (select json_build_object('turno_id', t.id, 'inicio', t.inicio, 'resumen', r.resumen)
                   from public.turnos t join public.preventivo_registros r on r.turno_id = t.id
                  where t.preventivo_id = p.id and t.estado = 'realizado'
                  order by t.inicio desc limit 1)
    ) order by p.activo desc, c.nombre, p.hora)
    from public.preventivos p
    join public.clientes c on c.id = p.cliente_id
    left join public.direcciones d on d.id = p.direccion_id
    left join public.planillas pl on pl.id = p.planilla_id
    where p.profesional_id = p_cuenta
  ), '[]'::json);
end $$;

-- Un ticket de mantenimiento suelto (una vez), ahora con equipos
drop function if exists public.generar_ticket_preventivo(uuid, uuid, uuid, uuid, timestamptz, int, uuid, text, text);
create or replace function public.generar_ticket_preventivo(
  p_cuenta uuid, p_planilla uuid, p_cliente uuid, p_direccion_id uuid, p_inicio timestamptz, p_minutos int,
  p_asignado uuid, p_titulo text default null, p_pedido text default null, p_equipos uuid[] default null)
returns json language plpgsql security definer set search_path = public as $$
declare r json; v_titulo text := coalesce(nullif(trim(coalesce(p_titulo, '')), ''), 'Mantenimiento'); v_planilla text; v_codigos text;
begin
  if not public._coordina(p_cuenta) then raise exception 'No tenés permiso para generar tickets en esta empresa'; end if;
  perform public._exigir_preventivo(p_cuenta);
  if p_cliente is null then raise exception 'Elegí el cliente'; end if;
  if p_planilla is not null then
    select nombre into v_planilla from public.planillas where id = p_planilla and profesional_id = p_cuenta;
    if v_planilla is null then raise exception 'Esa planilla no es de esta empresa'; end if;
  end if;
  if cardinality(coalesce(p_equipos, '{}')) > 30 then raise exception 'Un ticket puede revisar hasta 30 equipos'; end if;
  if exists (select 1 from unnest(coalesce(p_equipos, '{}')) u(id)
              where not exists (select 1 from public.equipos e where e.id = u.id and e.profesional_id = p_cuenta and e.cliente_id = p_cliente)) then
    raise exception 'Algún equipo elegido no es de ese cliente';
  end if;
  select string_agg(e.codigo, ', ' order by u.n) into v_codigos
    from unnest(coalesce(p_equipos, '{}')) with ordinality as u(id, n) join public.equipos e on e.id = u.id;
  r := public.generar_ticket(p_cuenta, null, p_cliente, null, null, p_direccion_id, null, null, null,
         v_titulo, concat_ws(E'\n', v_titulo || coalesce(' · ' || v_codigos, ' · ' || v_planilla, ''), nullif(trim(coalesce(p_pedido, '')), '')),
         p_inicio, p_minutos, p_asignado, false, '[]'::jsonb, 'trabajo');
  if cardinality(coalesce(p_equipos, '{}')) > 0 then
    perform public._adjuntar_equipos((r ->> 'id')::uuid, p_equipos, p_planilla);
  elsif p_planilla is not null then
    perform public._adjuntar_planilla((r ->> 'id')::uuid, p_planilla);
  end if;
  return r;
end $$;

-- Cambiar los equipos de un ticket que ya existe (coordinación)
create or replace function public.equipos_del_ticket(p_turno uuid, p_equipos uuid[])
returns json language plpgsql security definer set search_path = public as $$
declare t public.turnos;
begin
  select * into t from public.turnos where id = p_turno;
  if not found or not public._coordina(t.profesional_id) then raise exception 'No tenés permiso para cambiar este ticket'; end if;
  perform public._exigir_preventivo(t.profesional_id);
  if t.estado in ('realizado', 'cancelado') then raise exception 'El ticket ya está cerrado'; end if;
  if cardinality(coalesce(p_equipos, '{}')) > 30 then raise exception 'Un ticket puede revisar hasta 30 equipos'; end if;
  if exists (select 1 from unnest(coalesce(p_equipos, '{}')) u(id)
              where not exists (select 1 from public.equipos e where e.id = u.id and e.profesional_id = t.profesional_id
                                  and e.cliente_id is not distinct from t.cliente_id)) then
    raise exception 'Algún equipo elegido no es de ese cliente';
  end if;
  perform public._adjuntar_equipos(p_turno, p_equipos, null);
  return json_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------
-- 6. La planilla del ticket (con una por equipo)
-- ---------------------------------------------------------------------
create or replace function public._equipos_json(p_turno uuid, p_registro uuid default null)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object(
           'id', er.id, 'equipo_id', er.equipo_id, 'codigo', er.codigo, 'equipo', coalesce(e.nombre, er.equipo_nombre),
           'tipo', et.nombre, 'ubicacion', e.ubicacion, 'marca', e.marca, 'modelo', e.modelo, 'serie', e.serie,
           'nombre', er.nombre, 'items', er.items, 'respuestas', er.respuestas, 'resumen', er.resumen,
           'observaciones', er.observaciones) order by er.orden, er.codigo), '[]'::json)
    from public.equipo_registros er
    left join public.equipos e on e.id = er.equipo_id
    left join public.equipo_tipos et on et.id = e.tipo_id
   where er.turno_id = p_turno and (p_registro is null or er.id = p_registro);
$$;

create or replace function public.planilla_de_turno(p_turno uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare t public.turnos; r public.preventivo_registros;
begin
  if auth.uid() is null then raise exception 'Tenés que iniciar sesión'; end if;
  select * into t from public.turnos where id = p_turno;
  if not found then raise exception 'Ese ticket ya no existe'; end if;
  if not public._ve_preventivo(p_turno) then raise exception 'No tenés acceso a este ticket'; end if;
  select * into r from public.preventivo_registros where turno_id = p_turno;
  if not found then return null; end if;
  return json_build_object(
    'turno_id', t.id, 'cuenta', t.profesional_id, 'numero', t.numero, 'inicio', t.inicio, 'estado', t.estado,
    'cliente_id', t.cliente_id, 'cliente', (select nombre from public.clientes where id = t.cliente_id),
    'direccion', public._lugar_trabajo('turno', t.id), 'asignado', public._nombre_de(t.asignado_a),
    'nombre', r.nombre, 'items', r.items, 'respuestas', r.respuestas, 'observaciones', r.observaciones, 'resumen', r.resumen,
    'equipos', public._equipos_json(t.id),
    'materiales', r.materiales, 'fotos', r.fotos, 'stock_usado', public._stock_usado_turno(t.id),
    'firma_ruta', r.firma_ruta, 'firma_nombre', r.firma_nombre, 'firma_documento', r.firma_documento,
    'firmado_en', r.firmado_en, 'sin_firma_motivo', r.sin_firma_motivo,
    'actualizado_en', r.actualizado_en, 'actualizado_por', public._nombre_de(r.actualizado_por),
    'cerrado_en', t.cerrado_en, 'resolucion', t.resolucion, 'puede_editar', public._edita_preventivo(t.id),
    'puede_cambiar_equipos', public._coordina(t.profesional_id) and t.estado not in ('realizado', 'cancelado'));
end $$;

-- Guardar la planilla. Nuevo: p_equipos = { "<id del registro del equipo>": { respuestas, observaciones } }
drop function if exists public.guardar_planilla_turno(uuid, jsonb, text, jsonb);
create or replace function public.guardar_planilla_turno(p_turno uuid, p_respuestas jsonb, p_observaciones text default null,
                                                         p_materiales jsonb default null, p_equipos jsonb default null)
returns json language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t public.turnos; r public.preventivo_registros; coord boolean; asignado boolean; v_res jsonb;
        v_con_eq boolean; k text; v jsonb;
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  select * into t from public.turnos where id = p_turno for update;
  if not found then raise exception 'Ese ticket ya no existe'; end if;
  coord := public._coordina(t.profesional_id);
  asignado := t.asignado_a = uid and (uid = t.profesional_id or public.puede(t.profesional_id, array['tickets_trabajar']));
  if not (coord or asignado) then raise exception 'Este ticket no está asignado a vos'; end if;
  if t.estado = 'cancelado' or (t.estado = 'realizado' and not coord) then
    raise exception 'El ticket ya está cerrado: solo coordinación puede corregir la planilla';
  end if;
  select * into r from public.preventivo_registros where turno_id = p_turno for update;
  if not found then raise exception 'Este ticket no tiene planilla'; end if;
  v_con_eq := exists (select 1 from public.equipo_registros where turno_id = p_turno);

  if v_con_eq and p_equipos is not null and jsonb_typeof(p_equipos) = 'object' then
    for k, v in select key, value from jsonb_each(p_equipos) loop
      update public.equipo_registros er
         set respuestas = public._limpiar_respuestas(er.items, v -> 'respuestas'),
             observaciones = nullif(left(trim(coalesce(v ->> 'observaciones', '')), 2000), ''),
             actualizado_por = uid, actualizado_en = now()
       where er.id = public.uuid_o_null(k) and er.turno_id = p_turno;
    end loop;
  end if;

  if v_con_eq then
    update public.preventivo_registros
       set observaciones = nullif(left(trim(coalesce(p_observaciones, '')), 2000), ''),
           materiales = case when p_materiales is null then materiales else public._limpiar_materiales(p_materiales) end,
           actualizado_por = uid, actualizado_en = now()
     where turno_id = p_turno;
    perform public._resumen_turno(p_turno);
  else
    update public.preventivo_registros
       set respuestas = public._limpiar_respuestas(r.items, p_respuestas),
           observaciones = nullif(left(trim(coalesce(p_observaciones, '')), 2000), ''),
           materiales = case when p_materiales is null then materiales else public._limpiar_materiales(p_materiales) end,
           actualizado_por = uid, actualizado_en = now()
     where turno_id = p_turno;
  end if;
  select resumen into v_res from public.preventivo_registros where turno_id = p_turno;
  return v_res;
end $$;

-- Fotos: ahora pueden ser de un equipo (p_registro) y de un control de ese equipo (p_item)
drop function if exists public.agregar_foto_preventivo(uuid, text, text, text);
create or replace function public.agregar_foto_preventivo(p_turno uuid, p_ruta text, p_item text default null, p_nota text default null,
                                                          p_registro uuid default null)
returns json language plpgsql security definer set search_path = public as $$
declare r public.preventivo_registros; v_foto jsonb; v_items jsonb;
begin
  if not public._edita_preventivo(p_turno) then raise exception 'No podés agregar fotos a este ticket'; end if;
  if not public._ruta_del_turno(p_turno, p_ruta) then raise exception 'La foto no es de este ticket'; end if;
  select * into r from public.preventivo_registros where turno_id = p_turno for update;
  if not found then raise exception 'Este ticket no tiene planilla'; end if;
  if jsonb_array_length(r.fotos) >= 40 then raise exception 'Llegaste a 40 fotos en este ticket'; end if;
  if p_registro is not null then
    select items into v_items from public.equipo_registros where id = p_registro and turno_id = p_turno;
    if v_items is null then raise exception 'Ese equipo no es de este ticket'; end if;
  else
    v_items := r.items;
  end if;
  if p_item is not null and not exists (select 1 from jsonb_array_elements(v_items) x where x ->> 'id' = p_item) then
    p_item := null;
  end if;
  v_foto := jsonb_strip_nulls(jsonb_build_object(
    'id', substr(md5(random()::text || clock_timestamp()::text), 1, 10), 'ruta', p_ruta, 'item', p_item, 'registro', p_registro,
    'nota', nullif(left(trim(coalesce(p_nota, '')), 200), ''), 'por', auth.uid(), 'en', now()));
  update public.preventivo_registros set fotos = fotos || jsonb_build_array(v_foto), actualizado_por = auth.uid(), actualizado_en = now()
   where turno_id = p_turno;
  return v_foto::json;
end $$;

-- ---------------------------------------------------------------------
-- 7. Informe e historial (por visita o por equipo)
-- ---------------------------------------------------------------------
-- Datos del negocio para el informe (sin pedir sesión: solo la usan otras funciones)
create or replace function public._negocio_publico(p_cuenta uuid)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('nombre', p.nombre_publico, 'razon_social', a.razon_social, 'rut', a.rut,
                           'telefono', coalesce(a.telefono, p.whatsapp), 'email', a.email, 'direccion', a.direccion,
                           'logo_url', a.logo_url)
    from public.profesionales p left join public.ajustes a on a.profesional_id = p.id where p.id = p_cuenta;
$$;

-- Todo lo del informe. p_registro: solo ese equipo (y sus fotos)
create or replace function public._informe_datos(p_turno uuid, p_registro uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare t public.turnos; r public.preventivo_registros; c public.clientes; v_eq json;
begin
  select * into t from public.turnos where id = p_turno;
  if not found then raise exception 'Ese ticket ya no existe'; end if;
  select * into r from public.preventivo_registros where turno_id = p_turno;
  if not found then raise exception 'Este ticket no tiene planilla'; end if;
  if p_registro is not null and not exists (select 1 from public.equipo_registros where id = p_registro and turno_id = p_turno) then
    raise exception 'Ese equipo no es de este ticket';
  end if;
  select * into c from public.clientes where id = t.cliente_id;
  v_eq := public._equipos_json(t.id, p_registro);
  return json_build_object(
    'cuenta', t.profesional_id, 'turno_id', t.id, 'numero', t.numero, 'estado', t.estado,
    'inicio', t.inicio, 'fin', t.fin, 'tiempos', t.tiempos, 'cerrado_en', t.cerrado_en, 'resolucion', t.resolucion,
    'titulo', t.titulo, 'asignado', public._nombre_de(t.asignado_a), 'cerrado_por', public._nombre_de(t.cerrado_por),
    'cliente', json_build_object('nombre', c.nombre, 'telefono', c.telefono, 'email', c.email, 'es_empresa', c.es_empresa),
    'direccion', public._lugar_trabajo('turno', t.id),
    'nombre', case when p_registro is not null then (select codigo || ' · ' || nombre from public.equipo_registros where id = p_registro) else r.nombre end,
    'items', r.items, 'respuestas', r.respuestas, 'resumen', r.resumen, 'observaciones', r.observaciones,
    'equipos', v_eq, 'solo_equipo', p_registro is not null,
    'materiales', case when p_registro is null then r.materiales else '[]'::jsonb end,
    'stock_usado', case when p_registro is null then public._stock_usado_turno(t.id) else '[]'::jsonb end,
    'fotos', case when p_registro is null then r.fotos
                  else coalesce((select jsonb_agg(x order by n) from jsonb_array_elements(r.fotos) with ordinality as f(x, n)
                                  where x ->> 'registro' = p_registro::text), '[]'::jsonb) end,
    'firma_ruta', r.firma_ruta, 'firma_nombre', r.firma_nombre, 'firma_documento', r.firma_documento,
    'firmado_en', r.firmado_en, 'sin_firma_motivo', r.sin_firma_motivo);
end $$;

drop function if exists public.informe_preventivo(uuid);
create or replace function public.informe_preventivo(p_turno uuid, p_registro uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Tenés que iniciar sesión'; end if;
  if not exists (select 1 from public.turnos where id = p_turno) then raise exception 'Ese ticket ya no existe'; end if;
  if not public._ve_preventivo(p_turno) then raise exception 'No tenés acceso a este ticket'; end if;
  return public._informe_datos(p_turno, p_registro);
end $$;

-- Historial: una fila por equipo revisado (y las visitas viejas sin equipo, como estaban)
create or replace function public._historial_filas(p_cuenta uuid, v_ini timestamptz, v_fin timestamptz, p_cliente uuid, p_equipo uuid)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x.fila order by x.inicio desc, x.orden), '[]'::json) from (
    select t.inicio, er.orden, json_build_object(
      'registro_id', er.id, 'equipo_id', er.equipo_id, 'codigo', er.codigo, 'equipo', coalesce(e.nombre, er.equipo_nombre),
      'tipo', et.nombre, 'ubicacion', e.ubicacion,
      'turno_id', t.id, 'numero', t.numero, 'inicio', t.inicio, 'estado', t.estado, 'cerrado_en', t.cerrado_en,
      'cliente_id', t.cliente_id, 'cliente', c.nombre, 'color', c.color, 'direccion', d.direccion,
      'asignado', public._nombre_de(t.asignado_a), 'planilla_id', er.planilla_id, 'nombre', er.nombre,
      'items', er.items, 'respuestas', er.respuestas, 'resumen', er.resumen,
      'observaciones', er.observaciones, 'observaciones_visita', r.observaciones,
      'resolucion', t.resolucion, 'materiales', r.materiales, 'stock_usado', public._stock_usado_turno(t.id),
      'fotos', (select count(*) from jsonb_array_elements(r.fotos) f where f ->> 'registro' = er.id::text),
      'fotos_visita', jsonb_array_length(r.fotos),
      'firma_nombre', r.firma_nombre, 'firmado_en', r.firmado_en, 'sin_firma_motivo', r.sin_firma_motivo) as fila
      from public.equipo_registros er
      join public.turnos t on t.id = er.turno_id
      join public.preventivo_registros r on r.turno_id = t.id
      left join public.equipos e on e.id = er.equipo_id
      left join public.equipo_tipos et on et.id = e.tipo_id
      left join public.clientes c on c.id = t.cliente_id
      left join public.direcciones d on d.id = t.direccion_id
     where er.profesional_id = p_cuenta and t.inicio >= v_ini and t.inicio < v_fin
       and (p_cliente is null or t.cliente_id = p_cliente)
       and (p_equipo is null or er.equipo_id = p_equipo)
    union all
    select t.inicio, 0, json_build_object(
      'registro_id', null, 'equipo_id', null, 'codigo', null, 'equipo', null, 'tipo', null, 'ubicacion', null,
      'turno_id', t.id, 'numero', t.numero, 'inicio', t.inicio, 'estado', t.estado, 'cerrado_en', t.cerrado_en,
      'cliente_id', t.cliente_id, 'cliente', c.nombre, 'color', c.color, 'direccion', d.direccion,
      'asignado', public._nombre_de(t.asignado_a), 'planilla_id', r.planilla_id, 'nombre', r.nombre,
      'items', r.items, 'respuestas', r.respuestas, 'resumen', r.resumen, 'observaciones', r.observaciones, 'observaciones_visita', null,
      'resolucion', t.resolucion, 'materiales', r.materiales, 'stock_usado', public._stock_usado_turno(t.id), 'fotos', jsonb_array_length(r.fotos),
      'fotos_visita', jsonb_array_length(r.fotos),
      'firma_nombre', r.firma_nombre, 'firmado_en', r.firmado_en, 'sin_firma_motivo', r.sin_firma_motivo)
      from public.preventivo_registros r
      join public.turnos t on t.id = r.turno_id
      left join public.clientes c on c.id = t.cliente_id
      left join public.direcciones d on d.id = t.direccion_id
     where p_equipo is null and r.profesional_id = p_cuenta and t.inicio >= v_ini and t.inicio < v_fin
       and (p_cliente is null or t.cliente_id = p_cliente)
       and jsonb_array_length(r.items) > 0
       and not exists (select 1 from public.equipo_registros er where er.turno_id = t.id)
  ) x;
$$;

drop function if exists public.historial_preventivo(uuid, date, date, uuid);
create or replace function public.historial_preventivo(p_cuenta uuid, p_desde date, p_hasta date, p_cliente uuid default null, p_equipo uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not (public._coordina(p_cuenta) or public.puede(p_cuenta, array['seguimiento', 'clientes'])) then
    raise exception 'No tenés permiso para ver los mantenimientos de esta empresa';
  end if;
  if p_hasta < p_desde or p_hasta - p_desde > 1100 then raise exception 'Rango de fechas no válido'; end if;
  return public._historial_filas(p_cuenta, p_desde::timestamp at time zone 'America/Montevideo',
                                 (p_hasta + 1)::timestamp at time zone 'America/Montevideo', p_cliente, p_equipo);
end $$;

-- Resultados (sin cambios de forma): ahora dice qué equipos revisa cada visita
create or replace function public.resultados_preventivos(p_cuenta uuid, p_desde date, p_hasta date, p_cliente uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  v_ini timestamptz := (p_desde::timestamp at time zone 'America/Montevideo');
  v_fin timestamptz := ((p_hasta + 1)::timestamp at time zone 'America/Montevideo');
begin
  if not (public._coordina(p_cuenta) or public.puede(p_cuenta, array['seguimiento'])) then
    raise exception 'No tenés permiso para ver los mantenimientos de esta empresa';
  end if;
  if p_hasta < p_desde or p_hasta - p_desde > 400 then raise exception 'Rango de fechas no válido'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'turno_id', t.id, 'numero', t.numero, 'inicio', t.inicio, 'estado', t.estado, 'preventivo_id', t.preventivo_id,
      'cliente_id', t.cliente_id, 'cliente', c.nombre, 'color', c.color, 'direccion', d.direccion,
      'asignado', public._nombre_de(t.asignado_a), 'nombre', r.nombre, 'resumen', r.resumen,
      'observaciones', r.observaciones, 'actualizado_en', r.actualizado_en,
      'fotos', jsonb_array_length(r.fotos), 'firmado', r.firma_ruta is not null, 'sin_firma', r.sin_firma_motivo is not null,
      'equipos', (select json_agg(json_build_object('id', er.id, 'codigo', er.codigo, 'resumen', er.resumen) order by er.orden, er.codigo)
                    from public.equipo_registros er where er.turno_id = t.id)
    ) order by t.inicio desc)
    from public.preventivo_registros r
    join public.turnos t on t.id = r.turno_id
    left join public.clientes c on c.id = t.cliente_id
    left join public.direcciones d on d.id = t.direccion_id
    where r.profesional_id = p_cuenta and t.inicio >= v_ini and t.inicio < v_fin
      and (p_cliente is null or t.cliente_id = p_cliente)
  ), '[]'::json);
end $$;

-- ---------------------------------------------------------------------
-- 8. Equipos y tipos (lo que usa la app)
-- ---------------------------------------------------------------------
create or replace function public._ve_equipos(p_cuenta uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and (public._coordina(p_cuenta) or public.puede(p_cuenta, array['seguimiento', 'clientes']));
$$;

create or replace function public._edita_equipos(p_cuenta uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (public._coordina(p_cuenta) or public.puede(p_cuenta, array['clientes']));
$$;

create or replace function public.tipos_equipo(p_cuenta uuid)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public._ve_equipos(p_cuenta) then raise exception 'No tenés permiso para ver los equipos de esta empresa'; end if;
  if public.plan_de(p_cuenta) = 'business' then perform public._asegurar_tipos(p_cuenta); end if;
  return coalesce((
    select json_agg(json_build_object('id', t.id, 'nombre', t.nombre, 'prefijo', t.prefijo, 'planilla_id', t.planilla_id,
                                      'planilla', pl.nombre, 'orden', t.orden,
                                      'equipos', (select count(*) from public.equipos e where e.tipo_id = t.id))
                    order by t.orden, t.prefijo)
      from public.equipo_tipos t left join public.planillas pl on pl.id = t.planilla_id
     where t.profesional_id = p_cuenta), '[]'::json);
end $$;

-- Crear o editar un tipo (la cuenta principal, como las planillas)
create or replace function public.guardar_tipo_equipo(p_cuenta uuid, p_id uuid, p_nombre text, p_prefijo text, p_planilla uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_id uuid := p_id; v_nombre text := left(trim(coalesce(p_nombre, '')), 60);
        v_pre text := upper(regexp_replace(coalesce(p_prefijo, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if uid is null or p_cuenta is distinct from uid then raise exception 'Los tipos de equipo los arma la cuenta principal de la empresa'; end if;
  perform public._exigir_preventivo(p_cuenta);
  if v_nombre = '' then raise exception 'Ponele nombre al tipo de equipo'; end if;
  if v_pre !~ '^[A-Z0-9]{1,6}$' then raise exception 'El prefijo va de 1 a 6 letras o números (ej. AA, CCTV, PIS)'; end if;
  if p_planilla is not null and not exists (select 1 from public.planillas where id = p_planilla and profesional_id = p_cuenta) then
    raise exception 'Esa planilla no es de esta empresa';
  end if;
  if exists (select 1 from public.equipo_tipos where profesional_id = p_cuenta and prefijo = v_pre and id is distinct from v_id) then
    raise exception 'Ya tenés un tipo con el prefijo %', v_pre;
  end if;
  if v_id is null then
    if (select count(*) from public.equipo_tipos where profesional_id = p_cuenta) >= 60 then raise exception 'Llegaste a 60 tipos de equipo'; end if;
    insert into public.equipo_tipos (profesional_id, nombre, prefijo, planilla_id, orden)
    values (p_cuenta, v_nombre, v_pre, p_planilla, coalesce((select max(orden) + 1 from public.equipo_tipos where profesional_id = p_cuenta), 1))
    returning id into v_id;
  else
    update public.equipo_tipos set nombre = v_nombre, prefijo = v_pre, planilla_id = p_planilla
     where id = v_id and profesional_id = p_cuenta;
    if not found then raise exception 'Ese tipo no es de esta empresa'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.borrar_tipo_equipo(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_cuenta uuid; n int;
begin
  select profesional_id into v_cuenta from public.equipo_tipos where id = p_id;
  if v_cuenta is null or v_cuenta is distinct from auth.uid() then raise exception 'Ese tipo no es de esta empresa'; end if;
  select count(*) into n from public.equipos where tipo_id = p_id;
  if n > 0 then raise exception 'Lo usan % equipo%: cambiales el tipo antes de borrarlo', n, case when n = 1 then '' else 's' end; end if;
  delete from public.equipo_tipos where id = p_id;
end $$;

-- Crear o editar un equipo
--   p: { cliente_id, direccion_id, tipo_id, codigo?, nombre, ubicacion, marca, modelo, serie, instalado_en, datos, notas, planilla_id, activo }
create or replace function public.guardar_equipo(p_cuenta uuid, p_id uuid, p jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); v_id uuid := p_id; viejo public.equipos;
  v_cli uuid := public.uuid_o_null(p ->> 'cliente_id'); v_dir uuid := public.uuid_o_null(p ->> 'direccion_id');
  v_tipo uuid := public.uuid_o_null(p ->> 'tipo_id'); v_pla uuid := public.uuid_o_null(p ->> 'planilla_id');
  v_cod text := nullif(upper(regexp_replace(trim(coalesce(p ->> 'codigo', '')), '\s+', '-', 'g')), '');
  v_nombre text := nullif(left(regexp_replace(trim(coalesce(p ->> 'nombre', '')), '\s+', ' ', 'g'), 120), '');
  v_ubic text := nullif(left(trim(coalesce(p ->> 'ubicacion', '')), 120), '');
  v_marca text := nullif(left(trim(coalesce(p ->> 'marca', '')), 80), '');
  v_modelo text := nullif(left(trim(coalesce(p ->> 'modelo', '')), 80), '');
  v_serie text := nullif(left(trim(coalesce(p ->> 'serie', '')), 80), '');
  v_notas text := nullif(left(trim(coalesce(p ->> 'notas', '')), 1000), '');
  v_inst date; v_datos jsonb; v_activo boolean := coalesce((p ->> 'activo')::boolean, true);
begin
  if not public._edita_equipos(p_cuenta) then raise exception 'No tenés permiso para cargar equipos en esta empresa'; end if;
  perform public._exigir_preventivo(p_cuenta);
  perform public._asegurar_tipos(p_cuenta);
  if v_cli is null or not exists (select 1 from public.clientes where id = v_cli and profesional_id = p_cuenta) then
    raise exception 'Elegí el cliente';
  end if;
  if v_dir is not null and not exists (select 1 from public.direcciones where id = v_dir and cliente_id = v_cli) then
    raise exception 'Esa dirección no es de ese cliente';
  end if;
  if v_tipo is not null and not exists (select 1 from public.equipo_tipos where id = v_tipo and profesional_id = p_cuenta) then
    raise exception 'Ese tipo de equipo no es de esta empresa';
  end if;
  if v_pla is not null and not exists (select 1 from public.planillas where id = v_pla and profesional_id = p_cuenta) then
    raise exception 'Esa planilla no es de esta empresa';
  end if;
  if v_tipo is null then v_tipo := public._tipo_por_texto(p_cuenta, v_nombre); end if;
  if v_nombre is null then v_nombre := (select nombre from public.equipo_tipos where id = v_tipo); end if;
  if v_cod is not null and v_cod !~ '^[A-Z0-9][A-Z0-9-]{0,19}$' then
    raise exception 'El código va con letras, números y guiones (ej. AA-012), hasta 20';
  end if;
  begin
    v_inst := nullif(p ->> 'instalado_en', '')::date;
  exception when others then raise exception 'Revisá la fecha de instalación';
  end;
  select coalesce(jsonb_agg(jsonb_build_object('k', left(trim(x ->> 'k'), 40), 'v', left(trim(coalesce(x ->> 'v', '')), 120)) order by n), '[]'::jsonb)
    into v_datos
    from (select x, n from jsonb_array_elements(case when jsonb_typeof(p -> 'datos') = 'array' then p -> 'datos' else '[]'::jsonb end)
                 with ordinality as e(x, n)
           where jsonb_typeof(x) = 'object' and trim(coalesce(x ->> 'k', '')) <> '' order by n limit 20) y;

  if v_id is null then
    if (select count(*) from public.equipos where profesional_id = p_cuenta) >= 5000 then raise exception 'Llegaste al máximo de equipos'; end if;
    if v_cod is null then v_cod := public._siguiente_codigo(v_tipo);
    elsif exists (select 1 from public.equipos where profesional_id = p_cuenta and codigo = v_cod) then
      raise exception 'Ya tenés un equipo con el código %', v_cod;
    end if;
    insert into public.equipos (profesional_id, cliente_id, direccion_id, tipo_id, codigo, nombre, ubicacion, marca, modelo, serie,
                                instalado_en, datos, notas, planilla_id, activo, creado_por)
    values (p_cuenta, v_cli, v_dir, v_tipo, v_cod, v_nombre, v_ubic, v_marca, v_modelo, v_serie, v_inst, v_datos, v_notas, v_pla, v_activo, uid)
    returning id into v_id;
  else
    select * into viejo from public.equipos where id = v_id and profesional_id = p_cuenta for update;
    if not found then raise exception 'Ese equipo no es de esta empresa'; end if;
    v_cod := coalesce(v_cod, viejo.codigo);
    if v_cod <> viejo.codigo and exists (select 1 from public.equipos where profesional_id = p_cuenta and codigo = v_cod) then
      raise exception 'Ya tenés un equipo con el código %', v_cod;
    end if;
    if viejo.cliente_id <> v_cli then
      delete from public.preventivo_equipos where equipo_id = v_id;   -- pasó a otro cliente: sale de sus programaciones
    end if;
    update public.equipos set cliente_id = v_cli, direccion_id = v_dir, tipo_id = v_tipo, codigo = v_cod, nombre = v_nombre,
           ubicacion = v_ubic, marca = v_marca, modelo = v_modelo, serie = v_serie, instalado_en = v_inst, datos = v_datos,
           notas = v_notas, planilla_id = v_pla, activo = v_activo, actualizado_en = now()
     where id = v_id;
    -- los tickets que todavía no se empezaron toman el código y el nombre nuevos
    update public.equipo_registros er set codigo = v_cod, equipo_nombre = v_nombre
      from public.turnos t
     where er.equipo_id = v_id and t.id = er.turno_id and er.respuestas = '{}'::jsonb
       and t.estado in ('pendiente', 'confirmado', 'por_agendar');
  end if;
  return (select json_build_object('id', id, 'codigo', codigo, 'qr', qr) from public.equipos where id = v_id);
end $$;

-- Borrar un equipo: si ya tiene mantenimientos queda dado de baja (el historial no se pierde)
create or replace function public.borrar_equipo(p_id uuid)
returns json language plpgsql security definer set search_path = public as $$
declare e public.equipos;
begin
  select * into e from public.equipos where id = p_id;
  if not found or not public._edita_equipos(e.profesional_id) then raise exception 'Ese equipo no es de esta empresa'; end if;
  if exists (select 1 from public.equipo_registros er where er.equipo_id = p_id and er.respuestas <> '{}'::jsonb) then
    update public.equipos set activo = false, actualizado_en = now() where id = p_id;
    delete from public.equipo_registros er using public.turnos t
     where er.equipo_id = p_id and t.id = er.turno_id and er.respuestas = '{}'::jsonb and t.estado in ('pendiente', 'confirmado', 'por_agendar');
    return json_build_object('borrado', false, 'dado_de_baja', true);
  end if;
  delete from public.equipo_registros where equipo_id = p_id;
  delete from public.equipos where id = p_id;
  return json_build_object('borrado', true, 'dado_de_baja', false);
end $$;

-- Los equipos de un cliente (o de toda la empresa), con el último mantenimiento y el próximo
create or replace function public.equipos_cliente(p_cuenta uuid, p_cliente uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public._ve_equipos(p_cuenta) then raise exception 'No tenés permiso para ver los equipos de esta empresa'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', e.id, 'cliente_id', e.cliente_id, 'cliente', c.nombre, 'direccion_id', e.direccion_id, 'direccion', d.direccion,
      'tipo_id', e.tipo_id, 'tipo', t.nombre, 'prefijo', t.prefijo, 'codigo', e.codigo, 'nombre', e.nombre,
      'ubicacion', e.ubicacion, 'marca', e.marca, 'modelo', e.modelo, 'serie', e.serie, 'instalado_en', e.instalado_en,
      'datos', e.datos, 'notas', e.notas, 'planilla_id', e.planilla_id,
      'planilla', coalesce(pl.nombre, (select nombre from public.planillas where id = t.planilla_id)),
      'planilla_propia', e.planilla_id is not null, 'activo', e.activo, 'qr', e.qr,
      'programaciones', (select count(*) from public.preventivo_equipos pe join public.preventivos p on p.id = pe.preventivo_id
                          where pe.equipo_id = e.id and p.activo),
      'ultimo', (select json_build_object('turno_id', tu.id, 'registro_id', er.id, 'inicio', tu.inicio, 'resumen', er.resumen)
                   from public.equipo_registros er join public.turnos tu on tu.id = er.turno_id
                  where er.equipo_id = e.id and tu.estado = 'realizado' order by tu.inicio desc limit 1),
      'proximo', (select json_build_object('turno_id', tu.id, 'inicio', tu.inicio, 'numero', tu.numero)
                    from public.equipo_registros er join public.turnos tu on tu.id = er.turno_id
                   where er.equipo_id = e.id and tu.estado in ('pendiente', 'confirmado', 'por_agendar', 'en_curso')
                     and tu.inicio >= date_trunc('day', now() at time zone 'America/Montevideo') at time zone 'America/Montevideo'
                   order by tu.inicio limit 1)
    ) order by e.activo desc, c.nombre, t.orden, e.codigo)
    from public.equipos e
    join public.clientes c on c.id = e.cliente_id
    left join public.direcciones d on d.id = e.direccion_id
    left join public.equipo_tipos t on t.id = e.tipo_id
    left join public.planillas pl on pl.id = e.planilla_id
    where e.profesional_id = p_cuenta and (p_cliente is null or e.cliente_id = p_cliente)
  ), '[]'::json);
end $$;

-- El QR leído por alguien de la empresa: a qué equipo corresponde
create or replace function public.equipo_por_qr(p_qr text)
returns json language plpgsql stable security definer set search_path = public as $$
declare e public.equipos;
begin
  if auth.uid() is null then return null; end if;
  select * into e from public.equipos where qr = p_qr;
  if not found or not (public._ve_equipos(e.profesional_id)
                       or exists (select 1 from public.equipo_registros er join public.turnos t on t.id = er.turno_id
                                   where er.equipo_id = e.id and t.asignado_a = auth.uid()
                                     and t.estado in ('pendiente', 'confirmado', 'por_agendar', 'en_curso'))) then
    return null;
  end if;
  return json_build_object('id', e.id, 'cuenta', e.profesional_id, 'cliente_id', e.cliente_id, 'codigo', e.codigo,
    'turno_abierto', (select t.id from public.equipo_registros er join public.turnos t on t.id = er.turno_id
                       where er.equipo_id = e.id and t.estado in ('pendiente', 'confirmado', 'por_agendar', 'en_curso')
                         and (t.asignado_a = auth.uid() or public._coordina(e.profesional_id))
                       order by abs(extract(epoch from t.inicio - now())) limit 1));
end $$;

-- Lo que ve cualquiera que escanea la etiqueta: el código, el tipo y quién lo mantiene
create or replace function public.equipo_publico(p_qr text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'codigo', e.codigo, 'tipo', t.nombre, 'activo', e.activo,
    'empresa', json_build_object('nombre', p.nombre_publico, 'telefono', coalesce(a.telefono, p.whatsapp), 'email', a.email, 'logo_url', a.logo_url),
    'ultimo', (select max(tu.inicio) from public.equipo_registros er join public.turnos tu on tu.id = er.turno_id
                where er.equipo_id = e.id and tu.estado = 'realizado'))
    from public.equipos e
    join public.profesionales p on p.id = e.profesional_id
    left join public.ajustes a on a.profesional_id = e.profesional_id
    left join public.equipo_tipos t on t.id = e.tipo_id
   where e.qr = p_qr and length(coalesce(p_qr, '')) between 6 and 40;
$$;

-- ---------------------------------------------------------------------
-- 9. Link privado del cliente
-- ---------------------------------------------------------------------
-- Estado del link de un cliente (para la ficha)
create or replace function public.portal_estado(p_cuenta uuid, p_cliente uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public._ve_equipos(p_cuenta) then raise exception 'No tenés permiso para ver los clientes de esta empresa'; end if;
  return (select json_build_object('token', case when cp.activo then cp.token end, 'activo', cp.activo, 'creado_en', cp.creado_en,
                                   'ultimo_acceso', cp.ultimo_acceso, 'accesos', cp.accesos)
            from public.cliente_portales cp where cp.cliente_id = p_cliente and cp.profesional_id = p_cuenta);
end $$;

-- Crear el link (o uno nuevo: el anterior deja de andar)
create or replace function public.portal_link(p_cuenta uuid, p_cliente uuid, p_nuevo boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare cp public.cliente_portales;
begin
  if not public._edita_equipos(p_cuenta) then raise exception 'No tenés permiso para compartir con este cliente'; end if;
  perform public._exigir_preventivo(p_cuenta);
  if not exists (select 1 from public.clientes where id = p_cliente and profesional_id = p_cuenta) then raise exception 'Ese cliente no es de esta empresa'; end if;
  select * into cp from public.cliente_portales where cliente_id = p_cliente;
  if not found then
    insert into public.cliente_portales (cliente_id, profesional_id, token, creado_por)
    values (p_cliente, p_cuenta, public._token(32), auth.uid()) returning * into cp;
  elsif coalesce(p_nuevo, false) or not cp.activo then
    -- link nuevo (el anterior deja de andar), también al volver a prenderlo
    update public.cliente_portales set token = public._token(32), activo = true, creado_por = auth.uid(), creado_en = now(),
           ultimo_acceso = null, accesos = 0
     where cliente_id = p_cliente returning * into cp;
  end if;
  return json_build_object('token', cp.token, 'activo', cp.activo, 'creado_en', cp.creado_en);
end $$;

create or replace function public.portal_apagar(p_cuenta uuid, p_cliente uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public._edita_equipos(p_cuenta) then raise exception 'No tenés permiso para cambiar esto'; end if;
  update public.cliente_portales set activo = false where cliente_id = p_cliente and profesional_id = p_cuenta;
end $$;

-- Lo que ve el cliente con su link (solo la llama el servidor de la app)
create or replace function public.portal_cliente(p_token text)
returns json language plpgsql security definer set search_path = public as $$
declare cp public.cliente_portales; c public.clientes; v_desde timestamptz := now() - interval '3 years';
begin
  if length(coalesce(p_token, '')) < 20 then return null; end if;
  select * into cp from public.cliente_portales where token = p_token and activo;
  if not found then return null; end if;
  select * into c from public.clientes where id = cp.cliente_id and profesional_id = cp.profesional_id;
  if not found then return null; end if;
  update public.cliente_portales set ultimo_acceso = now(), accesos = accesos + 1 where cliente_id = cp.cliente_id;
  return json_build_object(
    'empresa', public._negocio_publico(cp.profesional_id),
    'activo', public.plan_de(cp.profesional_id) = 'business',
    'cliente', json_build_object('nombre', c.nombre),
    'equipos', coalesce((
      select json_agg(json_build_object(
        'id', e.id, 'codigo', e.codigo, 'nombre', e.nombre, 'tipo', t.nombre, 'ubicacion', e.ubicacion,
        'marca', e.marca, 'modelo', e.modelo, 'serie', e.serie, 'instalado_en', e.instalado_en, 'datos', e.datos,
        'direccion', d.direccion, 'activo', e.activo,
        'proximo', (select min(tu.inicio) from public.equipo_registros er join public.turnos tu on tu.id = er.turno_id
                     where er.equipo_id = e.id and tu.estado in ('pendiente', 'confirmado', 'por_agendar', 'en_curso')
                       and tu.inicio >= date_trunc('day', now() at time zone 'America/Montevideo') at time zone 'America/Montevideo')
      ) order by e.activo desc, d.direccion, t.orden, e.codigo)
        from public.equipos e
        left join public.direcciones d on d.id = e.direccion_id
        left join public.equipo_tipos t on t.id = e.tipo_id
       where e.cliente_id = c.id and e.profesional_id = cp.profesional_id
         and (e.activo or exists (select 1 from public.equipo_registros er where er.equipo_id = e.id))), '[]'::json),
    'visitas', coalesce((
      select json_agg(v.fila order by v.inicio desc, v.orden) from (
        select tu.inicio, er.orden, json_build_object(
          'registro_id', er.id, 'equipo_id', er.equipo_id, 'codigo', er.codigo, 'turno_id', tu.id, 'numero', tu.numero,
          'inicio', tu.inicio, 'cerrado_en', tu.cerrado_en, 'nombre', er.nombre, 'items', er.items, 'respuestas', er.respuestas,
          'resumen', er.resumen, 'observaciones', er.observaciones, 'tecnico', public._nombre_de(tu.asignado_a),
          'firma_nombre', r.firma_nombre, 'sin_firma', r.sin_firma_motivo is not null,
          'fotos', (select count(*) from jsonb_array_elements(r.fotos) f where f ->> 'registro' = er.id::text)) as fila
          from public.equipo_registros er
          join public.turnos tu on tu.id = er.turno_id
          join public.preventivo_registros r on r.turno_id = tu.id
         where tu.cliente_id = c.id and tu.profesional_id = cp.profesional_id and tu.estado = 'realizado'
           and tu.inicio >= v_desde and er.equipo_id is not null
         order by tu.inicio desc limit 600) v), '[]'::json));
end $$;

-- El informe de una visita (o de un equipo) para el cliente (solo la llama el servidor de la app)
create or replace function public.portal_informe(p_token text, p_turno uuid, p_registro uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare cp public.cliente_portales;
begin
  select * into cp from public.cliente_portales where token = p_token and activo and length(p_token) >= 20;
  if not found then return null; end if;
  if not exists (select 1 from public.turnos t where t.id = p_turno and t.cliente_id = cp.cliente_id
                   and t.profesional_id = cp.profesional_id and t.estado = 'realizado') then
    return null;
  end if;
  return json_build_object('inf', public._informe_datos(p_turno, p_registro), 'negocio', public._negocio_publico(cp.profesional_id));
end $$;

-- Etiqueta escaneada por el cliente que ya tiene su link en el celular: ¿es uno de sus equipos?
create or replace function public.portal_equipo_qr(p_token text, p_qr text)
returns uuid language sql stable security definer set search_path = public as $$
  select e.id from public.equipos e
    join public.cliente_portales cp on cp.cliente_id = e.cliente_id and cp.profesional_id = e.profesional_id
   where cp.token = p_token and cp.activo and length(p_token) >= 20 and e.qr = p_qr;
$$;

-- ---------------------------------------------------------------------
-- 10. Seguridad
-- ---------------------------------------------------------------------
alter table public.equipo_tipos enable row level security;
drop policy if exists equipo_tipos_leer on public.equipo_tipos;
create policy equipo_tipos_leer on public.equipo_tipos for select
  using (profesional_id = (select auth.uid())
         or profesional_id in (select public.cuentas_con(array['agenda', 'tickets_asignar', 'seguimiento', 'clientes'])));

alter table public.equipos enable row level security;
drop policy if exists equipos_leer on public.equipos;
create policy equipos_leer on public.equipos for select
  using (profesional_id = (select auth.uid())
         or profesional_id in (select public.cuentas_con(array['agenda', 'tickets_asignar', 'seguimiento', 'clientes'])));

alter table public.preventivo_equipos enable row level security;
drop policy if exists preventivo_equipos_leer on public.preventivo_equipos;
create policy preventivo_equipos_leer on public.preventivo_equipos for select
  using (exists (select 1 from public.preventivos p where p.id = preventivo_id
                  and (p.profesional_id = (select auth.uid())
                       or p.profesional_id in (select public.cuentas_con(array['agenda', 'tickets_asignar'])))));

alter table public.equipo_registros enable row level security;
drop policy if exists equipo_registros_leer on public.equipo_registros;
create policy equipo_registros_leer on public.equipo_registros for select
  using (profesional_id = (select auth.uid())
         or profesional_id in (select public.cuentas_con(array['agenda', 'tickets_asignar', 'seguimiento']))
         or public._es_asignado_turno(turno_id));

alter table public.cliente_portales enable row level security;   -- sin políticas: solo por funciones

revoke all on public.equipo_tipos, public.equipos, public.preventivo_equipos, public.equipo_registros, public.cliente_portales from anon;
revoke insert, update, delete, truncate on public.equipo_tipos, public.equipos, public.preventivo_equipos, public.equipo_registros from authenticated;
revoke all on public.cliente_portales from authenticated;
grant select on public.equipo_tipos, public.equipos, public.preventivo_equipos, public.equipo_registros to authenticated;
grant all on public.equipo_tipos, public.equipos, public.preventivo_equipos, public.equipo_registros, public.cliente_portales to service_role;

do $$
declare f text;
begin
  -- Internas: solo desde otras funciones
  foreach f in array array[
    'public._token(int)', 'public._tipos_base()', 'public._asegurar_tipos(uuid)', 'public._tipo_por_texto(uuid, text)',
    'public._siguiente_codigo(uuid)', 'public._resumen_turno(uuid)', 'public._nombre_visita(uuid)',
    'public._adjuntar_equipos(uuid, uuid[], uuid)', 'public._migrar_equipos_38()', 'public._equipos_json(uuid, uuid)',
    'public._negocio_publico(uuid)', 'public._informe_datos(uuid, uuid)',
    'public._historial_filas(uuid, timestamptz, timestamptz, uuid, uuid)',
    'public._generar_preventivo(uuid)', 'public._limpiar_futuros_preventivo(uuid)',
    -- las del link del cliente: solo el servidor (con la clave de servicio)
    'public.portal_cliente(text)', 'public.portal_informe(text, uuid, uuid)', 'public.portal_equipo_qr(text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  -- La que usa el trigger
  execute 'revoke execute on function public._equipo_registro_cambio() from public, anon';
  execute 'grant execute on function public._equipo_registro_cambio() to authenticated, service_role';
  -- Las que llama la app con sesión
  foreach f in array array[
    'public.guardar_planilla(uuid, uuid, text, smallint, jsonb, boolean)', 'public.guardar_preventivo(uuid, uuid, jsonb)',
    'public.mis_preventivos(uuid)',
    'public.generar_ticket_preventivo(uuid, uuid, uuid, uuid, timestamptz, int, uuid, text, text, uuid[])',
    'public.equipos_del_ticket(uuid, uuid[])', 'public.planilla_de_turno(uuid)',
    'public.guardar_planilla_turno(uuid, jsonb, text, jsonb, jsonb)', 'public.agregar_foto_preventivo(uuid, text, text, text, uuid)',
    'public.informe_preventivo(uuid, uuid)', 'public.historial_preventivo(uuid, date, date, uuid, uuid)',
    'public.resultados_preventivos(uuid, date, date, uuid)',
    'public._ve_equipos(uuid)', 'public._edita_equipos(uuid)', 'public.tipos_equipo(uuid)',
    'public.guardar_tipo_equipo(uuid, uuid, text, text, uuid)', 'public.borrar_tipo_equipo(uuid)',
    'public.guardar_equipo(uuid, uuid, jsonb)', 'public.borrar_equipo(uuid)', 'public.equipos_cliente(uuid, uuid)',
    'public.equipo_por_qr(text)', 'public.portal_estado(uuid, uuid)', 'public.portal_link(uuid, uuid, boolean)',
    'public.portal_apagar(uuid, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  -- La de la etiqueta: cualquiera que escanee
  execute 'grant execute on function public.equipo_publico(text) to anon, authenticated, service_role';
end $$;

-- ---------------------------------------------------------------------
-- 11. Pasar lo que ya estaba cargado
-- ---------------------------------------------------------------------
do $$
declare r json;
begin
  r := public._migrar_equipos_38();
  raise notice 'Equipos: %', r;
end $$;

-- =====================================================================
-- LISTO.
-- =====================================================================
