-- =====================================================================
--  TaOK! / TaListo!  ·  36 · MANTENIMIENTO PROGRAMADO (plan Business)
--  (antes "preventivo": las tablas y funciones conservan ese nombre)
--  · Planillas de control que arma la cuenta principal (el dueño de la
--    empresa), editables por rubro: ítems para tildar (OK / falla / no
--    aplica), valores con unidad y rango (voltaje de salida de fuentes, pH,
--    cloro, presiones, medidas…), opciones (Bajo / Normal / Alto) y texto.
--    Cada ítem tiene su detalle y la planilla sus observaciones.
--    Se arrancan desde modelos por rubro (alarmas, cámaras, piscinas…).
--  · Ticket de "Mantenimiento programado": suelto (una vez) o programado
--    por cliente: todos los sábados, cada 2 sábados, todos los 15 de cada
--    mes, cada N días… Los programados se crean solos con unos días de
--    anticipación (tarea diaria en Supabase y cada vez que se abre la app).
--  · El operario completa la planilla desde Mis tickets. No se puede
--    finalizar el ticket si faltan ítems obligatorios.
--  Correr COMPLETO en Supabase > SQL Editor > New query > Run
--  (después del 35). Se puede correr más de una vez.
-- =====================================================================

do $$
begin
  if to_regclass('public.trabajo_jornadas') is null then
    raise exception 'Primero corré 30_multidia_agenda.sql (y los anteriores)';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------
-- Modelos por rubro (los trae la app; cada empresa los copia y los ajusta)
create table if not exists public.planillas_modelo (
  id      smallserial primary key,
  slug    text not null unique,
  nombre  text not null,
  rubros  text[] not null default '{}',          -- slugs de public.categorias
  items   jsonb not null check (jsonb_typeof(items) = 'array'),
  orden   smallint not null default 0
);

-- Planillas de la empresa
--   items: [{ id, tipo: check|numero|opcion|texto, titulo, unidad?, min?, max?,
--             opciones?: [..], obligatorio, ayuda? }]
create table if not exists public.planillas (
  id              uuid primary key default gen_random_uuid(),
  profesional_id  uuid not null references public.profesionales(id) on delete cascade,
  nombre          text not null check (length(trim(nombre)) between 1 and 80),
  categoria_id    smallint references public.categorias(id) on delete set null,
  items           jsonb not null default '[]'::jsonb
                  check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 80),
  activa          boolean not null default true,
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now()
);
create index if not exists planillas_cuenta_idx on public.planillas (profesional_id);
create unique index if not exists planillas_nombre_uk on public.planillas (profesional_id, lower(trim(nombre)));

-- Programación del preventivo de un cliente
create table if not exists public.preventivos (
  id              uuid primary key default gen_random_uuid(),
  profesional_id  uuid not null references public.profesionales(id) on delete cascade,
  cliente_id      uuid not null references public.clientes(id) on delete cascade,
  direccion_id    uuid references public.direcciones(id) on delete set null,
  planilla_id     uuid references public.planillas(id) on delete set null,
  titulo          text not null default 'Mantenimiento programado' check (length(titulo) between 1 and 160),
  notas           text check (notas is null or length(notas) <= 2000),     -- qué hay que hacer (lo ve el operario)
  asignado_a      uuid references public.perfiles(id) on delete set null,
  frecuencia      text not null check (frecuencia in ('semanal', 'mensual', 'dias')),
  cada            smallint not null default 1 check (cada between 1 and 60),
  dias            smallint[] not null default '{}',                          -- semanal: 0 = domingo … 6 = sábado
  dia_mes         smallint check (dia_mes between 1 and 31),                 -- mensual (si el mes es más corto: el último día)
  hora            time not null default '09:00',
  minutos         int not null default 60 check (minutos between 15 and 720),
  desde           date not null,
  hasta           date,
  anticipacion    smallint not null default 7 check (anticipacion between 0 and 60),
  activo          boolean not null default true,
  generado_hasta  date,                                                      -- hasta qué día ya se crearon los tickets
  creado_por      uuid references public.perfiles(id) on delete set null,
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now(),
  constraint preventivos_hasta_check check (hasta is null or hasta >= desde),
  constraint preventivos_semanal_check check (frecuencia <> 'semanal' or
    (cardinality(dias) between 1 and 7 and dias <@ array[0,1,2,3,4,5,6]::smallint[])),
  constraint preventivos_mensual_check check (frecuencia <> 'mensual' or dia_mes is not null)
);
create index if not exists preventivos_cuenta_idx on public.preventivos (profesional_id) where activo;

-- Cada ticket sabe de qué programación y de qué día salió (nunca dos el mismo día)
alter table public.turnos add column if not exists preventivo_id uuid references public.preventivos(id) on delete set null;
alter table public.turnos add column if not exists preventivo_fecha date;
create unique index if not exists turnos_preventivo_uk on public.turnos (preventivo_id, preventivo_fecha) where preventivo_id is not null;

-- La planilla de cada ticket: foto de los ítems + lo que cargó el operario
--   respuestas: { "<id del ítem>": { estado: ok|falla|na, valor, detalle } }
create table if not exists public.preventivo_registros (
  turno_id         uuid primary key references public.turnos(id) on delete cascade,
  profesional_id   uuid not null references public.profesionales(id) on delete cascade,
  planilla_id      uuid references public.planillas(id) on delete set null,
  nombre           text not null,
  items            jsonb not null check (jsonb_typeof(items) = 'array'),
  respuestas       jsonb not null default '{}'::jsonb check (jsonb_typeof(respuestas) = 'object'),
  observaciones    text check (observaciones is null or length(observaciones) <= 2000),
  resumen          jsonb not null default '{}'::jsonb,   -- { completos, total, alertas, faltan: [títulos] }
  actualizado_por  uuid references public.perfiles(id) on delete set null,
  actualizado_en   timestamptz,
  creado_en        timestamptz not null default now()
);
create index if not exists preventivo_registros_cuenta_idx on public.preventivo_registros (profesional_id, creado_en desc);

-- ---------------------------------------------------------------------
-- 2. Ítems y respuestas
-- ---------------------------------------------------------------------
create or replace function public._num(v jsonb)
returns numeric language plpgsql immutable as $$
declare t text;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) = 'number' then return (v #>> '{}')::numeric; end if;
  t := replace(trim(v #>> '{}'), ',', '.');
  if t ~ '^-?[0-9]+(\.[0-9]+)?$' then return t::numeric; end if;
  return null;
end $$;

-- Valida y ordena los ítems de una planilla (les pone id a los nuevos)
create or replace function public._normalizar_items(p jsonb)
returns jsonb language plpgsql volatile as $$
declare
  it jsonb; sal jsonb := '[]'::jsonb; ids text[] := '{}'; v_id text; v_tipo text; v_tit text;
  v_min numeric; v_max numeric; v_ops jsonb; n int := 0;
begin
  if p is null or jsonb_typeof(p) <> 'array' then raise exception 'La planilla no tiene ítems válidos'; end if;
  if jsonb_array_length(p) = 0 then raise exception 'Agregá al menos un ítem a la planilla'; end if;
  if jsonb_array_length(p) > 80 then raise exception 'Una planilla puede tener hasta 80 ítems'; end if;
  for it in select * from jsonb_array_elements(p) loop
    n := n + 1;
    if jsonb_typeof(it) <> 'object' then raise exception 'El ítem % no es válido', n; end if;
    v_tit := left(regexp_replace(trim(coalesce(it ->> 'titulo', '')), '\s+', ' ', 'g'), 120);
    if v_tit = '' then raise exception 'Ponele nombre al ítem %', n; end if;
    v_tipo := coalesce(nullif(it ->> 'tipo', ''), 'check');
    if v_tipo not in ('check', 'numero', 'opcion', 'texto') then raise exception 'Tipo no válido en "%"', v_tit; end if;
    v_id := left(regexp_replace(coalesce(it ->> 'id', ''), '[^A-Za-z0-9_-]', '', 'g'), 16);
    if v_id = '' or v_id = any(ids) then v_id := substr(md5(random()::text || clock_timestamp()::text || n), 1, 8); end if;
    ids := ids || v_id;
    v_min := null; v_max := null; v_ops := null;
    if v_tipo = 'numero' then
      v_min := public._num(it -> 'min');
      v_max := public._num(it -> 'max');
      if v_min is not null and v_max is not null and v_min > v_max then
        raise exception 'En "%" el mínimo es mayor que el máximo', v_tit;
      end if;
    elsif v_tipo = 'opcion' then
      select coalesce(jsonb_agg(o order by k), '[]'::jsonb) into v_ops
        from (select distinct on (lower(o)) o, k
                from (select left(trim(x), 40) as o, k from jsonb_array_elements_text(coalesce(it -> 'opciones', '[]'::jsonb)) with ordinality as e(x, k)) a
               where o <> '' order by lower(o), k) b;
      if jsonb_array_length(v_ops) < 2 then raise exception 'En "%" poné al menos 2 opciones', v_tit; end if;
      if jsonb_array_length(v_ops) > 10 then raise exception 'En "%" van hasta 10 opciones', v_tit; end if;
    end if;
    sal := sal || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', v_id, 'tipo', v_tipo, 'titulo', v_tit,
      'unidad', case when v_tipo = 'numero' then nullif(left(trim(coalesce(it ->> 'unidad', '')), 12), '') end,
      'min', v_min, 'max', v_max, 'opciones', v_ops,
      'obligatorio', coalesce((it ->> 'obligatorio')::boolean, true),
      'ayuda', nullif(left(trim(coalesce(it ->> 'ayuda', '')), 200), ''))));
  end loop;
  return sal;
end $$;

-- ¿Está respondido? ¿Da alerta?
create or replace function public._item_respondido(it jsonb, r jsonb)
returns boolean language sql immutable as $$
  select case
    when r is null or jsonb_typeof(r) <> 'object' then false
    when r ->> 'estado' = 'na' then true
    when it ->> 'tipo' = 'check' then r ->> 'estado' in ('ok', 'falla')
    when it ->> 'tipo' = 'numero' then public._num(r -> 'valor') is not null
    when it ->> 'tipo' = 'opcion' then coalesce(it -> 'opciones', '[]'::jsonb) ? coalesce(r ->> 'valor', '')
    else trim(coalesce(r ->> 'valor', '')) <> ''
  end;
$$;

create or replace function public._item_alerta(it jsonb, r jsonb)
returns boolean language sql immutable as $$
  select case
    when r is null or jsonb_typeof(r) <> 'object' or r ->> 'estado' = 'na' then false
    when it ->> 'tipo' = 'check' then r ->> 'estado' = 'falla'
    when it ->> 'tipo' = 'numero' then
      public._num(r -> 'valor') is not null and (
        (public._num(it -> 'min') is not null and public._num(r -> 'valor') < public._num(it -> 'min')) or
        (public._num(it -> 'max') is not null and public._num(r -> 'valor') > public._num(it -> 'max')))
    else false
  end;
$$;

create or replace function public._resumen_planilla(p_items jsonb, p_resp jsonb)
returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'total', count(*),
    'completos', count(*) filter (where public._item_respondido(it, p_resp -> (it ->> 'id'))),
    'alertas', count(*) filter (where public._item_alerta(it, p_resp -> (it ->> 'id'))),
    'faltan', coalesce(jsonb_agg(it ->> 'titulo' order by n) filter (
                where coalesce((it ->> 'obligatorio')::boolean, true)
                  and not public._item_respondido(it, p_resp -> (it ->> 'id'))), '[]'::jsonb))
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as x(it, n);
$$;

-- Deja solo respuestas válidas para esos ítems
create or replace function public._limpiar_respuestas(p_items jsonb, p_resp jsonb)
returns jsonb language plpgsql immutable as $$
declare it jsonb; r jsonb; sal jsonb := '{}'::jsonb; v_estado text; v_valor jsonb; v_det text;
begin
  if p_resp is null or jsonb_typeof(p_resp) <> 'object' then return sal; end if;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    r := p_resp -> (it ->> 'id');
    if r is null or jsonb_typeof(r) <> 'object' then continue; end if;
    v_estado := case when r ->> 'estado' in ('ok', 'falla', 'na') then r ->> 'estado' end;
    if it ->> 'tipo' <> 'check' and v_estado in ('ok', 'falla') then v_estado := null; end if;
    v_valor := case
      when v_estado = 'na' then null
      when it ->> 'tipo' = 'numero' then to_jsonb(public._num(r -> 'valor'))
      when it ->> 'tipo' = 'opcion' and coalesce(it -> 'opciones', '[]'::jsonb) ? coalesce(r ->> 'valor', '') then to_jsonb(r ->> 'valor')
      when it ->> 'tipo' = 'texto' then to_jsonb(nullif(left(trim(coalesce(r ->> 'valor', '')), 500), ''))
    end;
    v_det := nullif(left(trim(coalesce(r ->> 'detalle', '')), 500), '');
    if v_estado is null and (v_valor is null or jsonb_typeof(v_valor) = 'null') and v_det is null then continue; end if;
    sal := sal || jsonb_build_object(it ->> 'id', jsonb_strip_nulls(jsonb_build_object('estado', v_estado, 'valor', v_valor, 'detalle', v_det)));
  end loop;
  return sal;
end $$;

create or replace function public._registro_resumen()
returns trigger language plpgsql as $$
begin
  new.resumen := public._resumen_planilla(new.items, new.respuestas);
  return new;
end $$;
drop trigger if exists talisto_registro_resumen on public.preventivo_registros;
create trigger talisto_registro_resumen before insert or update of items, respuestas on public.preventivo_registros
  for each row execute function public._registro_resumen();

-- ---------------------------------------------------------------------
-- 3. Modelos por rubro
-- ---------------------------------------------------------------------
insert into public.planillas_modelo (slug, nombre, rubros, orden, items) values
('alarmas', 'Alarma', array['alarmas', 'seguridad-electronica'], 1, $j$[
  {"tipo":"numero","titulo":"Tensión de salida de la fuente","unidad":"V","min":13.2,"max":14.4,"ayuda":"Medir con tester en los bornes de salida, con la red 220 V conectada"},
  {"tipo":"numero","titulo":"Tensión de la batería","unidad":"V","min":12.4,"max":14.0},
  {"tipo":"check","titulo":"Funciona con batería sin red 220 V"},
  {"tipo":"check","titulo":"Prueba de todas las zonas y sensores"},
  {"tipo":"check","titulo":"Prueba de sirena interior y exterior"},
  {"tipo":"check","titulo":"Comunicación con la central de monitoreo"},
  {"tipo":"check","titulo":"Teclados y controles remotos"},
  {"tipo":"check","titulo":"Tapas y tamper cerrados"},
  {"tipo":"texto","titulo":"Batería: fecha o modelo","obligatorio":false}
]$j$::jsonb),
('camaras', 'Cámaras CCTV', array['camaras-cctv', 'seguridad-electronica'], 2, $j$[
  {"tipo":"numero","titulo":"Tensión de salida de las fuentes","unidad":"V","min":11.5,"max":12.8,"ayuda":"Fuentes de 12 V: medir en la salida, con las cámaras conectadas"},
  {"tipo":"check","titulo":"El DVR / NVR está grabando"},
  {"tipo":"numero","titulo":"Días de grabación disponibles","unidad":"días","min":7},
  {"tipo":"opcion","titulo":"Estado del disco","opciones":["Bueno","Con errores","Lleno"]},
  {"tipo":"check","titulo":"Imagen de todas las cámaras"},
  {"tipo":"check","titulo":"Limpieza de lentes y domos"},
  {"tipo":"check","titulo":"Fecha y hora del equipo correctas"},
  {"tipo":"check","titulo":"Acceso remoto / app del cliente"},
  {"tipo":"check","titulo":"Cables, conectores y cajas estancas"}
]$j$::jsonb),
('piscinas', 'Piscina', array['piscinas'], 3, $j$[
  {"tipo":"numero","titulo":"pH","unidad":"pH","min":7.2,"max":7.6},
  {"tipo":"numero","titulo":"Cloro libre","unidad":"ppm","min":1,"max":3},
  {"tipo":"numero","titulo":"Alcalinidad total","unidad":"ppm","min":80,"max":120,"obligatorio":false},
  {"tipo":"numero","titulo":"Temperatura del agua","unidad":"°C","obligatorio":false},
  {"tipo":"numero","titulo":"Presión del filtro","unidad":"bar","obligatorio":false},
  {"tipo":"opcion","titulo":"Nivel de agua","opciones":["Bajo","Normal","Alto"]},
  {"tipo":"check","titulo":"Limpieza de skimmers y prefiltro"},
  {"tipo":"check","titulo":"Retrolavado del filtro"},
  {"tipo":"check","titulo":"Aspirado y cepillado"},
  {"tipo":"texto","titulo":"Productos agregados y cantidad","obligatorio":false}
]$j$::jsonb),
('aire', 'Aire acondicionado', array['aire-acondicionado'], 4, $j$[
  {"tipo":"check","titulo":"Limpieza de filtros"},
  {"tipo":"check","titulo":"Limpieza de la unidad exterior"},
  {"tipo":"numero","titulo":"Temperatura de salida de aire (frío)","unidad":"°C","min":6,"max":16},
  {"tipo":"numero","titulo":"Consumo eléctrico","unidad":"A","obligatorio":false},
  {"tipo":"numero","titulo":"Tensión de alimentación","unidad":"V","min":207,"max":253,"obligatorio":false},
  {"tipo":"check","titulo":"Desagüe sin obstrucciones"},
  {"tipo":"opcion","titulo":"Ruidos o vibraciones","opciones":["Normal","Con ruido"]},
  {"tipo":"check","titulo":"Control remoto funcionando"}
]$j$::jsonb),
('electricidad', 'Tablero eléctrico', array['electricidad', 'mantenimiento-comercial'], 5, $j$[
  {"tipo":"numero","titulo":"Tensión fase - neutro","unidad":"V","min":207,"max":253},
  {"tipo":"numero","titulo":"Tensión neutro - tierra","unidad":"V","max":5},
  {"tipo":"numero","titulo":"Corriente de carga","unidad":"A","obligatorio":false},
  {"tipo":"check","titulo":"Prueba del diferencial (botón de test)"},
  {"tipo":"check","titulo":"Ajuste de bornes y conexiones"},
  {"tipo":"opcion","titulo":"Temperatura del tablero","opciones":["Normal","Tibio","Caliente"]},
  {"tipo":"check","titulo":"Iluminación de emergencia"},
  {"tipo":"check","titulo":"Tablero rotulado y con tapa"}
]$j$::jsonb),
('portones', 'Portón automático', array['portones-automaticos', 'herreria'], 6, $j$[
  {"tipo":"check","titulo":"Lubricación de cremallera, guías y bisagras"},
  {"tipo":"check","titulo":"Fotocélulas de seguridad"},
  {"tipo":"check","titulo":"Finales de carrera"},
  {"tipo":"check","titulo":"Desbloqueo manual"},
  {"tipo":"check","titulo":"Fuerza / embrague ajustado"},
  {"tipo":"check","titulo":"Controles remotos"},
  {"tipo":"numero","titulo":"Tensión de la batería de respaldo","unidad":"V","min":12.4,"max":14.0,"obligatorio":false},
  {"tipo":"opcion","titulo":"Ruidos del motor","opciones":["Normal","Con ruido"]}
]$j$::jsonb),
('refrigeracion', 'Refrigeración', array['refrigeracion'], 7, $j$[
  {"tipo":"numero","titulo":"Temperatura de la cámara","unidad":"°C"},
  {"tipo":"numero","titulo":"Presión de baja","unidad":"psi","obligatorio":false},
  {"tipo":"numero","titulo":"Presión de alta","unidad":"psi","obligatorio":false},
  {"tipo":"numero","titulo":"Consumo del compresor","unidad":"A","obligatorio":false},
  {"tipo":"check","titulo":"Limpieza del condensador"},
  {"tipo":"check","titulo":"Descongelamiento funcionando"},
  {"tipo":"check","titulo":"Burletes y cierre de puertas"},
  {"tipo":"check","titulo":"Desagües limpios"}
]$j$::jsonb),
('sanitaria', 'Bombas y tanques', array['sanitaria'], 8, $j$[
  {"tipo":"opcion","titulo":"Nivel del tanque","opciones":["Bajo","Medio","Lleno"]},
  {"tipo":"numero","titulo":"Presión de la red","unidad":"bar","obligatorio":false},
  {"tipo":"check","titulo":"Arranque y corte de la bomba"},
  {"tipo":"check","titulo":"Flotantes y automáticos"},
  {"tipo":"check","titulo":"Sin pérdidas visibles"},
  {"tipo":"check","titulo":"Tapa del tanque cerrada y limpia"}
]$j$::jsonb),
('general', 'Mantenimiento general', array['mantenimiento-comercial', 'reparaciones-generales', 'servicios-industriales'], 9, $j$[
  {"tipo":"check","titulo":"Iluminación"},
  {"tipo":"check","titulo":"Tomacorrientes y llaves"},
  {"tipo":"check","titulo":"Puertas y aberturas"},
  {"tipo":"check","titulo":"Sanitarios y grifería"},
  {"tipo":"check","titulo":"Sin humedades ni pérdidas"},
  {"tipo":"texto","titulo":"Pendientes para cotizar","obligatorio":false}
]$j$::jsonb)
on conflict (slug) do update set nombre = excluded.nombre, rubros = excluded.rubros, orden = excluded.orden, items = excluded.items;

-- ---------------------------------------------------------------------
-- 4. Permisos de las pantallas
-- ---------------------------------------------------------------------
-- El preventivo es parte de Business (lo que cuenta es el plan de la cuenta principal)
create or replace function public._exigir_preventivo(p_cuenta uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if public.plan_de(p_cuenta) <> 'business' then
    raise exception using errcode = 'TL001', message = 'El mantenimiento programado es parte del plan Business.',
      hint = 'Pasate a Business desde Perfil > Mi plan.';
  end if;
end $$;

-- Coordinación: la cuenta principal o quien agenda / asigna tickets
create or replace function public._coordina(p_cuenta uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and public.puede(p_cuenta, array['agenda', 'tickets_asignar']);
$$;

create or replace function public._es_asignado_turno(p_turno uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.turnos t where t.id = p_turno and t.asignado_a = auth.uid() and auth.uid() is not null);
$$;

-- ---------------------------------------------------------------------
-- 5. Planillas (solo la cuenta principal las arma y las edita)
-- ---------------------------------------------------------------------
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
    -- los tickets que todavía no se empezaron a completar toman la planilla nueva
    update public.preventivo_registros r set items = v_items, nombre = v_nombre
      from public.turnos t
     where r.planilla_id = v_id and t.id = r.turno_id and r.respuestas = '{}'::jsonb
       and t.estado in ('pendiente', 'confirmado', 'por_agendar');
  end if;
  return v_id;
end $$;

create or replace function public.borrar_planilla(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_cuenta uuid; n int;
begin
  select profesional_id into v_cuenta from public.planillas where id = p_id;
  if v_cuenta is null or v_cuenta is distinct from uid then raise exception 'Esa planilla no es de esta cuenta'; end if;
  select count(*) into n from public.preventivos where planilla_id = p_id and activo;
  if n > 0 then
    raise exception 'La usan % % activa%: cambiales la planilla o pausalas antes de borrarla',
      n, case when n = 1 then 'programación' else 'programaciones' end, case when n = 1 then '' else 's' end;
  end if;
  delete from public.planillas where id = p_id;   -- los tickets hechos conservan su copia
end $$;

-- ---------------------------------------------------------------------
-- 6. Programación: qué días toca y creación de los tickets
-- ---------------------------------------------------------------------
create or replace function public._preventivo_toca(p public.preventivos, d date)
returns boolean language plpgsql immutable as $$
declare lun_d date; lun_0 date; meses int; ultimo int;
begin
  if d < p.desde or (p.hasta is not null and d > p.hasta) then return false; end if;
  if p.frecuencia = 'dias' then
    return (d - p.desde) % p.cada = 0;
  elsif p.frecuencia = 'semanal' then
    if not (extract(dow from d)::smallint = any(p.dias)) then return false; end if;
    lun_d := d - (extract(isodow from d)::int - 1);
    lun_0 := p.desde - (extract(isodow from p.desde)::int - 1);
    return ((lun_d - lun_0) / 7) % p.cada = 0;
  else
    meses := (extract(year from d)::int * 12 + extract(month from d)::int)
           - (extract(year from p.desde)::int * 12 + extract(month from p.desde)::int);
    if meses % p.cada <> 0 then return false; end if;
    ultimo := extract(day from (date_trunc('month', d) + interval '1 month - 1 day'))::int;
    return extract(day from d)::int = least(p.dia_mes, ultimo);
  end if;
end $$;

-- Las próximas fechas (para mostrar en la app)
create or replace function public._preventivo_proximas(p public.preventivos, n int default 4)
returns date[] language plpgsql stable as $$
declare d date := greatest(p.desde, (now() at time zone 'America/Montevideo')::date); sal date[] := '{}'; i int := 0;
begin
  while cardinality(sal) < n and i < 800 loop
    if p.hasta is not null and d > p.hasta then exit; end if;
    if public._preventivo_toca(p, d) then sal := sal || d; end if;
    d := d + 1; i := i + 1;
  end loop;
  return sal;
end $$;

-- Le pone la planilla a un ticket (copia de los ítems)
create or replace function public._adjuntar_planilla(p_turno uuid, p_planilla uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pl public.planillas; v_cuenta uuid;
begin
  select profesional_id into v_cuenta from public.turnos where id = p_turno;
  if p_planilla is null then
    delete from public.preventivo_registros where turno_id = p_turno and respuestas = '{}'::jsonb;
    return;
  end if;
  select * into pl from public.planillas where id = p_planilla and profesional_id = v_cuenta;
  if not found then raise exception 'Esa planilla no es de esta empresa'; end if;
  insert into public.preventivo_registros (turno_id, profesional_id, planilla_id, nombre, items)
  values (p_turno, v_cuenta, pl.id, pl.nombre, pl.items)
  on conflict (turno_id) do update set planilla_id = excluded.planilla_id, nombre = excluded.nombre, items = excluded.items
    where public.preventivo_registros.respuestas = '{}'::jsonb;
end $$;

-- Crea los tickets que faltan de una programación (hasta hoy + anticipación). Devuelve cuántos creó.
create or replace function public._generar_preventivo(p_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  p public.preventivos; hoy date := (now() at time zone 'America/Montevideo')::date;
  d date; tope date; ini timestamptz; nuevo uuid; num int; n int := 0; dir uuid; v_titulo text; v_notas text; asig uuid;
  v_planilla text; para uuid[];
begin
  select * into p from public.preventivos where id = p_id for update;
  if not found or not p.activo or public.plan_de(p.profesional_id) <> 'business' then return 0; end if;
  tope := hoy + p.anticipacion;
  if p.hasta is not null then tope := least(tope, p.hasta); end if;
  d := greatest(p.desde, hoy, coalesce(p.generado_hasta + 1, p.desde));
  if d > tope then return 0; end if;

  -- la dirección y la persona tienen que seguir siendo válidas
  dir := case when p.direccion_id is not null and exists (select 1 from public.direcciones where id = p.direccion_id and cliente_id = p.cliente_id)
              then p.direccion_id end;
  asig := case when p.asignado_a is null then null
               when p.asignado_a = p.profesional_id or public._es_del_equipo(p.profesional_id, p.asignado_a) then p.asignado_a end;
  select nombre into v_planilla from public.planillas where id = p.planilla_id;
  v_titulo := p.titulo;
  v_notas := concat_ws(E'\n', p.titulo || coalesce(' · ' || v_planilla, ''), nullif(trim(coalesce(p.notas, '')), ''));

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
        when unique_violation then nuevo := null;   -- ese día ya estaba creado
        when exclusion_violation then
          -- choca con otro trabajo a esa hora: queda por agendar (con el día) para que coordinación lo acomode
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
        if p.planilla_id is not null then perform public._adjuntar_planilla(nuevo, p.planilla_id); end if;
        -- creado por la tarea automática: el aviso no sale solo, se lo mandamos a quien lo tiene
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

-- Borra los tickets futuros de una programación que todavía no se tocaron (para regenerarlos o al pausarla)
create or replace function public._limpiar_futuros_preventivo(p_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare t record; n int := 0;
begin
  for t in
    select tu.id from public.turnos tu
     where tu.preventivo_id = p_id and tu.inicio >= now()
       and tu.estado in ('pendiente', 'confirmado', 'por_agendar')
       and coalesce(tu.tiempos, '[]'::jsonb) = '[]'::jsonb
       and not exists (select 1 from public.preventivo_registros r where r.turno_id = tu.id and r.respuestas <> '{}'::jsonb)
  loop
    begin
      delete from public.turnos where id = t.id;
      n := n + 1;
    exception when others then
      null;  -- tiene materiales u otra cosa asociada: queda como está
    end;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 7. Funciones que usa la app
-- ---------------------------------------------------------------------
-- Crear o editar una programación
--   p: { cliente_id, direccion_id, planilla_id, titulo, notas, asignado_a, frecuencia, cada, dias, dia_mes,
--        hora, minutos, desde, hasta, anticipacion, activo }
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
  else
    select * into viejo from public.preventivos where id = v_id and profesional_id = p_cuenta for update;
    if not found then raise exception 'Esa programación no es de esta empresa'; end if;
    update public.preventivos set cliente_id = v_cli, direccion_id = v_dir, planilla_id = v_pla, titulo = v_titulo, notas = v_notas,
           asignado_a = v_asig, frecuencia = v_frec, cada = v_cada, dias = v_dias, dia_mes = v_dia_mes, hora = v_hora, minutos = v_min,
           desde = v_desde, hasta = v_hasta, anticipacion = v_ant, activo = v_activo, actualizado_en = now()
     where id = v_id;
    -- cambió algo: los tickets futuros que nadie tocó se vuelven a crear con lo nuevo
    if (viejo.cliente_id, viejo.direccion_id, viejo.planilla_id, viejo.titulo, viejo.notas, viejo.asignado_a, viejo.frecuencia, viejo.cada,
        viejo.dias, viejo.dia_mes, viejo.hora, viejo.minutos, viejo.desde, viejo.hasta, viejo.activo)
       is distinct from
       (v_cli, v_dir, v_pla, v_titulo, v_notas, v_asig, v_frec, v_cada, v_dias, v_dia_mes, v_hora, v_min, v_desde, v_hasta, v_activo) then
      borrados := public._limpiar_futuros_preventivo(v_id);
      update public.preventivos set generado_hasta = null where id = v_id;
    end if;
  end if;

  creados := public._generar_preventivo(v_id);
  return json_build_object('id', v_id, 'creados', creados, 'reemplazados', borrados);
end $$;

-- Borrar una programación (los tickets futuros sin tocar se borran; los hechos quedan)
create or replace function public.borrar_preventivo(p_id uuid)
returns json language plpgsql security definer set search_path = public as $$
declare v_cuenta uuid; n int;
begin
  select profesional_id into v_cuenta from public.preventivos where id = p_id;
  if v_cuenta is null or not public._coordina(v_cuenta) then raise exception 'Esa programación no es de esta empresa'; end if;
  n := public._limpiar_futuros_preventivo(p_id);
  delete from public.preventivos where id = p_id;
  return json_build_object('borrados', n);
end $$;

-- Crea los tickets que falten (la app lo llama al abrir la agenda; también corre la tarea diaria)
create or replace function public.preventivos_generar(p_cuenta uuid)
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public._coordina(p_cuenta) then return 0; end if;
  if public.plan_de(p_cuenta) <> 'business' then return 0; end if;
  for r in select id from public.preventivos
            where profesional_id = p_cuenta and activo
              and (generado_hasta is null or generado_hasta < (now() at time zone 'America/Montevideo')::date + anticipacion)
  loop
    n := n + public._generar_preventivo(r.id);
  end loop;
  return n;
end $$;

create or replace function public.preventivos_tarea_diaria()
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from public.preventivos
            where activo and (generado_hasta is null or generado_hasta < (now() at time zone 'America/Montevideo')::date + anticipacion)
  loop
    begin
      n := n + public._generar_preventivo(r.id);
    exception when others then
      raise notice 'Mantenimiento programado %: %', r.id, sqlerrm;
    end;
  end loop;
  return n;
end $$;

-- Las programaciones de la empresa, con el próximo ticket y el último hecho
create or replace function public.mis_preventivos(p_cuenta uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public._coordina(p_cuenta) then raise exception 'No tenés permiso para ver los mantenimientos programados de esta empresa'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', p.id, 'cliente_id', p.cliente_id, 'cliente', c.nombre, 'color', c.color, 'es_empresa', c.es_empresa,
      'direccion_id', p.direccion_id, 'direccion', d.direccion, 'planilla_id', p.planilla_id, 'planilla', pl.nombre,
      'titulo', p.titulo, 'notas', p.notas, 'asignado_a', p.asignado_a, 'asignado', public._nombre_de(p.asignado_a),
      'frecuencia', p.frecuencia, 'cada', p.cada, 'dias', p.dias, 'dia_mes', p.dia_mes, 'hora', to_char(p.hora, 'HH24:MI'),
      'minutos', p.minutos, 'desde', p.desde, 'hasta', p.hasta, 'anticipacion', p.anticipacion, 'activo', p.activo,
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

-- Un ticket de preventivo suelto (una vez): el ticket de siempre + la planilla
create or replace function public.generar_ticket_preventivo(
  p_cuenta uuid, p_planilla uuid, p_cliente uuid, p_direccion_id uuid, p_inicio timestamptz, p_minutos int,
  p_asignado uuid, p_titulo text default null, p_pedido text default null)
returns json language plpgsql security definer set search_path = public as $$
declare r json; v_titulo text := coalesce(nullif(trim(coalesce(p_titulo, '')), ''), 'Mantenimiento programado'); v_planilla text;
begin
  if not public._coordina(p_cuenta) then raise exception 'No tenés permiso para generar tickets en esta empresa'; end if;
  perform public._exigir_preventivo(p_cuenta);
  if p_cliente is null then raise exception 'Elegí el cliente'; end if;
  if p_planilla is not null then
    select nombre into v_planilla from public.planillas where id = p_planilla and profesional_id = p_cuenta;
    if v_planilla is null then raise exception 'Esa planilla no es de esta empresa'; end if;
  end if;
  r := public.generar_ticket(p_cuenta, null, p_cliente, null, null, p_direccion_id, null, null, null,
         v_titulo, concat_ws(E'\n', v_titulo || coalesce(' · ' || v_planilla, ''), nullif(trim(coalesce(p_pedido, '')), '')),
         p_inicio, p_minutos, p_asignado, false, '[]'::jsonb, 'trabajo');
  if p_planilla is not null then perform public._adjuntar_planilla((r ->> 'id')::uuid, p_planilla); end if;
  return r;
end $$;

-- Poner, cambiar o sacar la planilla de un ticket que ya existe
create or replace function public.adjuntar_planilla(p_turno uuid, p_planilla uuid)
returns json language plpgsql security definer set search_path = public as $$
declare v_cuenta uuid; v_estado text;
begin
  select profesional_id, estado into v_cuenta, v_estado from public.turnos where id = p_turno;
  if v_cuenta is null or not public._coordina(v_cuenta) then raise exception 'No tenés permiso para cambiar este ticket'; end if;
  if p_planilla is not null then perform public._exigir_preventivo(v_cuenta); end if;
  if exists (select 1 from public.preventivo_registros where turno_id = p_turno and respuestas <> '{}'::jsonb) then
    raise exception 'Este ticket ya tiene valores cargados en su planilla: no se puede cambiar';
  end if;
  perform public._adjuntar_planilla(p_turno, p_planilla);
  return json_build_object('ok', true);
end $$;

-- La planilla de un ticket, con lo cargado y si la puedo editar
create or replace function public.planilla_de_turno(p_turno uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); t public.turnos; r public.preventivo_registros; coord boolean; asignado boolean; editar boolean;
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  select * into t from public.turnos where id = p_turno;
  if not found then raise exception 'Ese ticket ya no existe'; end if;
  coord := public._coordina(t.profesional_id) or public.puede(t.profesional_id, array['seguimiento']);
  asignado := t.asignado_a = uid and (uid = t.profesional_id or public.puede(t.profesional_id, array['tickets_trabajar']));
  if not (coord or asignado) then raise exception 'No tenés acceso a este ticket'; end if;
  select * into r from public.preventivo_registros where turno_id = p_turno;
  if not found then return null; end if;
  editar := (t.estado not in ('realizado', 'cancelado') and (asignado or coord)) or (t.estado = 'realizado' and coord);
  return json_build_object(
    'turno_id', t.id, 'numero', t.numero, 'inicio', t.inicio, 'estado', t.estado,
    'cliente', (select nombre from public.clientes where id = t.cliente_id),
    'direccion', public._lugar_trabajo('turno', t.id), 'asignado', public._nombre_de(t.asignado_a),
    'nombre', r.nombre, 'items', r.items, 'respuestas', r.respuestas, 'observaciones', r.observaciones, 'resumen', r.resumen,
    'actualizado_en', r.actualizado_en, 'actualizado_por', public._nombre_de(r.actualizado_por),
    'cerrado_en', t.cerrado_en, 'resolucion', t.resolucion, 'puede_editar', editar);
end $$;

-- Guarda lo que cargó el operario (o coordinación). Devuelve el resumen.
create or replace function public.guardar_planilla_turno(p_turno uuid, p_respuestas jsonb, p_observaciones text default null)
returns json language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t public.turnos; r public.preventivo_registros; coord boolean; asignado boolean; v_res jsonb;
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
  v_res := public._limpiar_respuestas(r.items, p_respuestas);
  update public.preventivo_registros
     set respuestas = v_res, observaciones = nullif(left(trim(coalesce(p_observaciones, '')), 2000), ''),
         actualizado_por = uid, actualizado_en = now()
   where turno_id = p_turno
   returning resumen into v_res;
  return v_res;
end $$;

-- Resultados de los preventivos (lo hecho y lo que viene), para coordinación
create or replace function public.resultados_preventivos(p_cuenta uuid, p_desde date, p_hasta date, p_cliente uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  v_ini timestamptz := (p_desde::timestamp at time zone 'America/Montevideo');
  v_fin timestamptz := ((p_hasta + 1)::timestamp at time zone 'America/Montevideo');
begin
  if not (public._coordina(p_cuenta) or public.puede(p_cuenta, array['seguimiento'])) then
    raise exception 'No tenés permiso para ver los mantenimientos programados de esta empresa';
  end if;
  if p_hasta < p_desde or p_hasta - p_desde > 400 then raise exception 'Rango de fechas no válido'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'turno_id', t.id, 'numero', t.numero, 'inicio', t.inicio, 'estado', t.estado, 'preventivo_id', t.preventivo_id,
      'cliente_id', t.cliente_id, 'cliente', c.nombre, 'color', c.color, 'direccion', d.direccion,
      'asignado', public._nombre_de(t.asignado_a), 'nombre', r.nombre, 'resumen', r.resumen,
      'observaciones', r.observaciones, 'actualizado_en', r.actualizado_en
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
-- 8. No se finaliza un ticket con la planilla incompleta
-- ---------------------------------------------------------------------
create or replace function public._planilla_al_cerrar()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_faltan jsonb;
begin
  if new.estado = 'realizado' and old.estado is distinct from 'realizado' then
    select resumen -> 'faltan' into v_faltan from public.preventivo_registros where turno_id = new.id;
    if v_faltan is not null and jsonb_array_length(v_faltan) > 0 then
      raise exception using
        message = 'Completá la planilla de mantenimiento antes de finalizar. Falta: ' ||
                  (select string_agg(x, ', ') from (select x from jsonb_array_elements_text(v_faltan) x limit 6) y) ||
                  case when jsonb_array_length(v_faltan) > 6 then ' y ' || (jsonb_array_length(v_faltan) - 6) || ' más' else '' end,
        hint = 'Abrí el ticket y tocá "Planilla".';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists talisto_planilla_al_cerrar on public.turnos;
create trigger talisto_planilla_al_cerrar before update of estado on public.turnos
  for each row execute function public._planilla_al_cerrar();

-- ---------------------------------------------------------------------
-- 9. Seguridad
-- ---------------------------------------------------------------------
alter table public.planillas_modelo enable row level security;
drop policy if exists planillas_modelo_leer on public.planillas_modelo;
create policy planillas_modelo_leer on public.planillas_modelo for select to authenticated using (true);

alter table public.planillas enable row level security;
drop policy if exists planillas_leer on public.planillas;
create policy planillas_leer on public.planillas for select
  using (profesional_id = (select auth.uid())
         or profesional_id in (select public.cuentas_con(array['agenda', 'tickets_asignar'])));

alter table public.preventivos enable row level security;
drop policy if exists preventivos_leer on public.preventivos;
create policy preventivos_leer on public.preventivos for select
  using (profesional_id = (select auth.uid())
         or profesional_id in (select public.cuentas_con(array['agenda', 'tickets_asignar'])));

alter table public.preventivo_registros enable row level security;
drop policy if exists preventivo_registros_leer on public.preventivo_registros;
create policy preventivo_registros_leer on public.preventivo_registros for select
  using (profesional_id = (select auth.uid())
         or profesional_id in (select public.cuentas_con(array['agenda', 'tickets_asignar', 'seguimiento']))
         or public._es_asignado_turno(turno_id));

-- Se escribe solo por las funciones de arriba
revoke all on public.planillas_modelo, public.planillas, public.preventivos, public.preventivo_registros from anon;
revoke insert, update, delete, truncate on public.planillas_modelo, public.planillas, public.preventivos, public.preventivo_registros from authenticated;
grant select on public.planillas_modelo, public.planillas, public.preventivos, public.preventivo_registros to authenticated;
grant all on public.planillas_modelo, public.planillas, public.preventivos, public.preventivo_registros to service_role;

-- Internas: solo desde otras funciones
revoke execute on function public._normalizar_items(jsonb)                        from public, anon, authenticated;
revoke execute on function public._limpiar_respuestas(jsonb, jsonb)               from public, anon, authenticated;
revoke execute on function public._exigir_preventivo(uuid)                        from public, anon, authenticated;
revoke execute on function public._adjuntar_planilla(uuid, uuid)                  from public, anon, authenticated;
revoke execute on function public._generar_preventivo(uuid)                       from public, anon, authenticated;
revoke execute on function public._limpiar_futuros_preventivo(uuid)               from public, anon, authenticated;
revoke execute on function public.preventivos_tarea_diaria()                      from public, anon, authenticated;
revoke execute on function public._registro_resumen()                             from public, anon;
revoke execute on function public._planilla_al_cerrar()                           from public, anon;
grant execute on function public._registro_resumen()                              to authenticated, service_role;
grant execute on function public._planilla_al_cerrar()                            to authenticated, service_role;
grant execute on function public._normalizar_items(jsonb)                         to service_role;
grant execute on function public._limpiar_respuestas(jsonb, jsonb)                to service_role;
grant execute on function public._generar_preventivo(uuid)                        to service_role;
grant execute on function public.preventivos_tarea_diaria()                       to service_role;

-- Las que llama la app (con sesión)
revoke execute on function public.guardar_planilla(uuid, uuid, text, smallint, jsonb, boolean) from public, anon;
revoke execute on function public.borrar_planilla(uuid)                            from public, anon;
revoke execute on function public.guardar_preventivo(uuid, uuid, jsonb)            from public, anon;
revoke execute on function public.borrar_preventivo(uuid)                          from public, anon;
revoke execute on function public.preventivos_generar(uuid)                        from public, anon;
revoke execute on function public.mis_preventivos(uuid)                            from public, anon;
revoke execute on function public.generar_ticket_preventivo(uuid, uuid, uuid, uuid, timestamptz, int, uuid, text, text) from public, anon;
revoke execute on function public.adjuntar_planilla(uuid, uuid)                    from public, anon;
revoke execute on function public.planilla_de_turno(uuid)                          from public, anon;
revoke execute on function public.guardar_planilla_turno(uuid, jsonb, text)        from public, anon;
revoke execute on function public.resultados_preventivos(uuid, date, date, uuid)   from public, anon;
grant execute on function public.guardar_planilla(uuid, uuid, text, smallint, jsonb, boolean) to authenticated, service_role;
grant execute on function public.borrar_planilla(uuid)                             to authenticated, service_role;
grant execute on function public.guardar_preventivo(uuid, uuid, jsonb)             to authenticated, service_role;
grant execute on function public.borrar_preventivo(uuid)                           to authenticated, service_role;
grant execute on function public.preventivos_generar(uuid)                         to authenticated, service_role;
grant execute on function public.mis_preventivos(uuid)                             to authenticated, service_role;
grant execute on function public.generar_ticket_preventivo(uuid, uuid, uuid, uuid, timestamptz, int, uuid, text, text) to authenticated, service_role;
grant execute on function public.adjuntar_planilla(uuid, uuid)                     to authenticated, service_role;
grant execute on function public.planilla_de_turno(uuid)                           to authenticated, service_role;
grant execute on function public.guardar_planilla_turno(uuid, jsonb, text)         to authenticated, service_role;
grant execute on function public.resultados_preventivos(uuid, date, date, uuid)    to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 10. Tarea diaria: crea los tickets programados (06:05 de Montevideo)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'talisto_preventivos';
    perform cron.schedule('talisto_preventivos', '5 9 * * *', 'select public.preventivos_tarea_diaria()');
  else
    raise notice 'Esta base no tiene pg_cron: los mantenimientos programados se crean cuando alguien abre la agenda';
  end if;
end $$;

-- =====================================================================
-- LISTO.
-- =====================================================================
