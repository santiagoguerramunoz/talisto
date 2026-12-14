-- =====================================================================
--  TaOK! / TaListo!  ·  37 · MANTENIMIENTO PROGRAMADO: FOTOS, FIRMA,
--  MATERIALES E HISTORIAL
--  · Fotos de evidencia en cada ticket (generales o de un ítem de la
--    planilla), guardadas en Storage privado.
--  · Materiales y productos usados (además de lo que salió del stock).
--  · Firma del cliente con aclaración: sin firma no se cierra el ticket.
--    Si no había nadie, se deja escrito el motivo y queda en el informe.
--  · Informe del ticket (para el PDF que se le manda al cliente) e
--    historial de mantenimientos (ficha del cliente y Excel con gráficos).
--  Correr COMPLETO en Supabase > SQL Editor > New query > Run
--  (después del 36). Se puede correr más de una vez.
-- =====================================================================

do $$
begin
  if to_regclass('public.preventivo_registros') is null then
    raise exception 'Primero corré 36_mantenimiento_preventivo.sql';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Lo nuevo de cada planilla
-- ---------------------------------------------------------------------
--   materiales: [{ item, cantidad, unidad }]
--   fotos:      [{ id, ruta, item, nota, por, en }]   (item = id del ítem de la planilla, o null)
alter table public.preventivo_registros add column if not exists materiales jsonb not null default '[]'::jsonb;
alter table public.preventivo_registros add column if not exists fotos jsonb not null default '[]'::jsonb;
alter table public.preventivo_registros add column if not exists firma_ruta text;
alter table public.preventivo_registros add column if not exists firma_nombre text;
alter table public.preventivo_registros add column if not exists firma_documento text;
alter table public.preventivo_registros add column if not exists firmado_en timestamptz;
alter table public.preventivo_registros add column if not exists sin_firma_motivo text;

alter table public.preventivo_registros drop constraint if exists preventivo_registros_materiales_check;
alter table public.preventivo_registros add constraint preventivo_registros_materiales_check
  check (jsonb_typeof(materiales) = 'array' and jsonb_array_length(materiales) <= 100);
alter table public.preventivo_registros drop constraint if exists preventivo_registros_fotos_check;
alter table public.preventivo_registros add constraint preventivo_registros_fotos_check
  check (jsonb_typeof(fotos) = 'array' and jsonb_array_length(fotos) <= 40);
alter table public.preventivo_registros drop constraint if exists preventivo_registros_firma_check;
alter table public.preventivo_registros add constraint preventivo_registros_firma_check
  check ((firma_ruta is null or (firma_nombre is not null and length(firma_nombre) between 2 and 120))
         and (firma_documento is null or length(firma_documento) <= 40)
         and (sin_firma_motivo is null or length(sin_firma_motivo) between 3 and 300));

-- ---------------------------------------------------------------------
-- 2. Permisos sobre un ticket de preventivo
-- ---------------------------------------------------------------------
-- ¿Lo puede ver? (coordinación, seguimiento, quien atiende clientes o el operario asignado)
create or replace function public._ve_preventivo(p_turno uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.turnos t
     where t.id = p_turno and auth.uid() is not null
       and (public._coordina(t.profesional_id)
            or public.puede(t.profesional_id, array['seguimiento', 'clientes'])
            or (t.asignado_a = auth.uid() and (auth.uid() = t.profesional_id or public.puede(t.profesional_id, array['tickets_trabajar'])))));
$$;

-- ¿Lo puede cambiar? (el operario mientras está abierto; coordinación siempre)
create or replace function public._edita_preventivo(p_turno uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.turnos t
     where t.id = p_turno and auth.uid() is not null
       and (public._coordina(t.profesional_id)
            or (t.estado not in ('realizado', 'cancelado') and t.asignado_a = auth.uid()
                and (auth.uid() = t.profesional_id or public.puede(t.profesional_id, array['tickets_trabajar'])))));
$$;

-- Archivos en Storage: preventivos/<cuenta>/<turno>/<archivo>
create or replace function public._archivo_preventivo(p_nombre text, p_escribir boolean)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare partes text[] := storage.foldername(p_nombre); v_cuenta uuid; v_turno uuid;
begin
  if array_length(partes, 1) is distinct from 2 then return false; end if;
  v_cuenta := public.uuid_o_null(partes[1]);
  v_turno := public.uuid_o_null(partes[2]);
  if v_cuenta is null or v_turno is null
     or not exists (select 1 from public.turnos where id = v_turno and profesional_id = v_cuenta) then
    return false;
  end if;
  return case when p_escribir then public._edita_preventivo(v_turno) else public._ve_preventivo(v_turno) end;
end $$;

-- ---------------------------------------------------------------------
-- 3. Fotos, materiales y firma
-- ---------------------------------------------------------------------
create or replace function public._ruta_del_turno(p_turno uuid, p_ruta text)
returns boolean language sql stable security definer set search_path = public as $$
  select p_ruta is not null and length(p_ruta) <= 300 and p_ruta !~ '\.\.'
     and exists (select 1 from public.turnos t where t.id = p_turno
                  and p_ruta like t.profesional_id::text || '/' || t.id::text || '/%');
$$;

create or replace function public.agregar_foto_preventivo(p_turno uuid, p_ruta text, p_item text default null, p_nota text default null)
returns json language plpgsql security definer set search_path = public as $$
declare r public.preventivo_registros; v_foto jsonb;
begin
  if not public._edita_preventivo(p_turno) then raise exception 'No podés agregar fotos a este ticket'; end if;
  if not public._ruta_del_turno(p_turno, p_ruta) then raise exception 'La foto no es de este ticket'; end if;
  select * into r from public.preventivo_registros where turno_id = p_turno for update;
  if not found then raise exception 'Este ticket no tiene planilla'; end if;
  if jsonb_array_length(r.fotos) >= 40 then raise exception 'Llegaste a 40 fotos en este ticket'; end if;
  if p_item is not null and not exists (select 1 from jsonb_array_elements(r.items) x where x ->> 'id' = p_item) then
    p_item := null;
  end if;
  v_foto := jsonb_strip_nulls(jsonb_build_object(
    'id', substr(md5(random()::text || clock_timestamp()::text), 1, 10), 'ruta', p_ruta, 'item', p_item,
    'nota', nullif(left(trim(coalesce(p_nota, '')), 200), ''), 'por', auth.uid(), 'en', now()));
  update public.preventivo_registros set fotos = fotos || jsonb_build_array(v_foto), actualizado_por = auth.uid(), actualizado_en = now()
   where turno_id = p_turno;
  return v_foto::json;
end $$;

-- Saca la foto de la planilla (el archivo lo borra la app) y devuelve su ruta
create or replace function public.quitar_foto_preventivo(p_turno uuid, p_foto text)
returns text language plpgsql security definer set search_path = public as $$
declare v_ruta text;
begin
  if not public._edita_preventivo(p_turno) then raise exception 'No podés cambiar las fotos de este ticket'; end if;
  select x ->> 'ruta' into v_ruta from public.preventivo_registros r, jsonb_array_elements(r.fotos) x
   where r.turno_id = p_turno and x ->> 'id' = p_foto;
  if v_ruta is null then raise exception 'Esa foto ya no está'; end if;
  update public.preventivo_registros
     set fotos = coalesce((select jsonb_agg(x order by n) from jsonb_array_elements(fotos) with ordinality as e(x, n) where x ->> 'id' <> p_foto), '[]'::jsonb),
         actualizado_por = auth.uid(), actualizado_en = now()
   where turno_id = p_turno;
  return v_ruta;
end $$;

create or replace function public.nota_foto_preventivo(p_turno uuid, p_foto text, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public._edita_preventivo(p_turno) then raise exception 'No podés cambiar las fotos de este ticket'; end if;
  update public.preventivo_registros
     set fotos = (select jsonb_agg(case when x ->> 'id' = p_foto
                                        then jsonb_strip_nulls(x - 'nota' || jsonb_build_object('nota', nullif(left(trim(coalesce(p_nota, '')), 200), '')))
                                        else x end order by n)
                    from jsonb_array_elements(fotos) with ordinality as e(x, n))
   where turno_id = p_turno and jsonb_array_length(fotos) > 0;
end $$;

-- Firma del cliente (la imagen ya está subida) o el motivo por el que no firmó
create or replace function public.firmar_preventivo(p_turno uuid, p_ruta text, p_nombre text, p_documento text default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_nombre text := nullif(left(regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g'), 120), '');
begin
  if not public._edita_preventivo(p_turno) then raise exception 'No podés firmar este ticket'; end if;
  if not public._ruta_del_turno(p_turno, p_ruta) then raise exception 'La firma no es de este ticket'; end if;
  if v_nombre is null or length(v_nombre) < 2 then raise exception 'Escribí la aclaración: nombre de quien firma'; end if;
  update public.preventivo_registros
     set firma_ruta = p_ruta, firma_nombre = v_nombre, firma_documento = nullif(left(trim(coalesce(p_documento, '')), 40), ''),
         firmado_en = now(), sin_firma_motivo = null, actualizado_por = auth.uid(), actualizado_en = now()
   where turno_id = p_turno;
  if not found then raise exception 'Este ticket no tiene planilla'; end if;
  return json_build_object('firma_nombre', v_nombre, 'firmado_en', now());
end $$;

create or replace function public.sin_firma_preventivo(p_turno uuid, p_motivo text)
returns json language plpgsql security definer set search_path = public as $$
declare v_motivo text := nullif(left(trim(coalesce(p_motivo, '')), 300), '');
begin
  if not public._edita_preventivo(p_turno) then raise exception 'No podés cambiar este ticket'; end if;
  if v_motivo is null or length(v_motivo) < 3 then raise exception 'Contá por qué no firmó el cliente'; end if;
  update public.preventivo_registros
     set sin_firma_motivo = v_motivo, firma_ruta = null, firma_nombre = null, firma_documento = null, firmado_en = null,
         actualizado_por = auth.uid(), actualizado_en = now()
   where turno_id = p_turno;
  if not found then raise exception 'Este ticket no tiene planilla'; end if;
  return json_build_object('sin_firma_motivo', v_motivo);
end $$;

-- Materiales: [{ item, cantidad, unidad }] limpios
create or replace function public._limpiar_materiales(p jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'item', left(regexp_replace(trim(x ->> 'item'), '\s+', ' ', 'g'), 120),
           'cantidad', public._num(x -> 'cantidad'),
           'unidad', nullif(left(trim(coalesce(x ->> 'unidad', '')), 12), ''))) order by n), '[]'::jsonb)
    from (select x, n from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality as e(x, n)
           where jsonb_typeof(x) = 'object' and trim(coalesce(x ->> 'item', '')) <> ''
           order by n limit 100) y;
$$;

-- Guardar la planilla: ahora también con los materiales usados
drop function if exists public.guardar_planilla_turno(uuid, jsonb, text);
create or replace function public.guardar_planilla_turno(p_turno uuid, p_respuestas jsonb, p_observaciones text default null,
                                                         p_materiales jsonb default null)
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
         materiales = case when p_materiales is null then materiales else public._limpiar_materiales(p_materiales) end,
         actualizado_por = uid, actualizado_en = now()
   where turno_id = p_turno
   returning resumen into v_res;
  return v_res;
end $$;

-- ---------------------------------------------------------------------
-- 4. Lo que usa la app
-- ---------------------------------------------------------------------
-- Materiales que salieron del stock para ese trabajo (quedaron instalados)
create or replace function public._stock_usado_turno(p_turno uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('item', concat_ws(' · ', m.nombre, nullif(m.marca, '')), 'codigo', m.codigo,
                                               'cantidad', x.c, 'unidad', m.unidad) order by m.nombre), '[]'::jsonb)
    from (select i.material_id, sum(i.cantidad) as c
            from public.ubicaciones_stock u
            join public.movimientos_stock mv on mv.origen_id = u.id
            join public.movimientos_stock_items i on i.movimiento_id = mv.id
           where u.turno_id = p_turno and mv.tipo = 'consumo' and mv.estado = 'hecho' and mv.anulado_por is null
           group by 1) x
    join public.materiales m on m.id = x.material_id
   where x.c > 0;
$$;

-- La planilla del ticket (ahora con fotos, materiales y firma)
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
    'cliente', (select nombre from public.clientes where id = t.cliente_id),
    'direccion', public._lugar_trabajo('turno', t.id), 'asignado', public._nombre_de(t.asignado_a),
    'nombre', r.nombre, 'items', r.items, 'respuestas', r.respuestas, 'observaciones', r.observaciones, 'resumen', r.resumen,
    'materiales', r.materiales, 'fotos', r.fotos, 'stock_usado', public._stock_usado_turno(t.id),
    'firma_ruta', r.firma_ruta, 'firma_nombre', r.firma_nombre, 'firma_documento', r.firma_documento,
    'firmado_en', r.firmado_en, 'sin_firma_motivo', r.sin_firma_motivo,
    'actualizado_en', r.actualizado_en, 'actualizado_por', public._nombre_de(r.actualizado_por),
    'cerrado_en', t.cerrado_en, 'resolucion', t.resolucion, 'puede_editar', public._edita_preventivo(t.id));
end $$;

-- Todo lo del ticket para el informe PDF que se le manda al cliente
create or replace function public.informe_preventivo(p_turno uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare t public.turnos; r public.preventivo_registros; c public.clientes;
begin
  if auth.uid() is null then raise exception 'Tenés que iniciar sesión'; end if;
  select * into t from public.turnos where id = p_turno;
  if not found then raise exception 'Ese ticket ya no existe'; end if;
  if not public._ve_preventivo(p_turno) then raise exception 'No tenés acceso a este ticket'; end if;
  select * into r from public.preventivo_registros where turno_id = p_turno;
  if not found then raise exception 'Este ticket no tiene planilla'; end if;
  select * into c from public.clientes where id = t.cliente_id;
  return json_build_object(
    'cuenta', t.profesional_id, 'turno_id', t.id, 'numero', t.numero, 'estado', t.estado,
    'inicio', t.inicio, 'fin', t.fin, 'tiempos', t.tiempos, 'cerrado_en', t.cerrado_en, 'resolucion', t.resolucion,
    'titulo', t.titulo, 'asignado', public._nombre_de(t.asignado_a), 'cerrado_por', public._nombre_de(t.cerrado_por),
    'cliente', json_build_object('nombre', c.nombre, 'telefono', c.telefono, 'email', c.email, 'es_empresa', c.es_empresa),
    'direccion', public._lugar_trabajo('turno', t.id),
    'nombre', r.nombre, 'items', r.items, 'respuestas', r.respuestas, 'resumen', r.resumen, 'observaciones', r.observaciones,
    'materiales', r.materiales, 'stock_usado', public._stock_usado_turno(t.id), 'fotos', r.fotos,
    'firma_ruta', r.firma_ruta, 'firma_nombre', r.firma_nombre, 'firma_documento', r.firma_documento,
    'firmado_en', r.firmado_en, 'sin_firma_motivo', r.sin_firma_motivo);
end $$;

-- Historial de mantenimientos (ficha del cliente, Resultados y Excel)
create or replace function public.historial_preventivo(p_cuenta uuid, p_desde date, p_hasta date, p_cliente uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  v_ini timestamptz := (p_desde::timestamp at time zone 'America/Montevideo');
  v_fin timestamptz := ((p_hasta + 1)::timestamp at time zone 'America/Montevideo');
begin
  if not (public._coordina(p_cuenta) or public.puede(p_cuenta, array['seguimiento', 'clientes'])) then
    raise exception 'No tenés permiso para ver los mantenimientos de esta empresa';
  end if;
  if p_hasta < p_desde or p_hasta - p_desde > 1100 then raise exception 'Rango de fechas no válido'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'turno_id', t.id, 'numero', t.numero, 'inicio', t.inicio, 'estado', t.estado, 'cerrado_en', t.cerrado_en,
      'cliente_id', t.cliente_id, 'cliente', c.nombre, 'color', c.color, 'direccion', d.direccion,
      'asignado', public._nombre_de(t.asignado_a), 'planilla_id', r.planilla_id, 'nombre', r.nombre,
      'items', r.items, 'respuestas', r.respuestas, 'resumen', r.resumen, 'observaciones', r.observaciones,
      'resolucion', t.resolucion, 'materiales', r.materiales, 'stock_usado', public._stock_usado_turno(t.id), 'fotos', jsonb_array_length(r.fotos),
      'firma_nombre', r.firma_nombre, 'firmado_en', r.firmado_en, 'sin_firma_motivo', r.sin_firma_motivo
    ) order by t.inicio desc)
    from public.preventivo_registros r
    join public.turnos t on t.id = r.turno_id
    left join public.clientes c on c.id = t.cliente_id
    left join public.direcciones d on d.id = t.direccion_id
    where r.profesional_id = p_cuenta and t.inicio >= v_ini and t.inicio < v_fin
      and (p_cliente is null or t.cliente_id = p_cliente)
  ), '[]'::json);
end $$;

-- Resultados: ahora también dice si firmó y cuántas fotos tiene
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
      'observaciones', r.observaciones, 'actualizado_en', r.actualizado_en,
      'fotos', jsonb_array_length(r.fotos), 'firmado', r.firma_ruta is not null, 'sin_firma', r.sin_firma_motivo is not null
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
-- 5. Para cerrar: planilla completa y firma del cliente (o el motivo)
-- ---------------------------------------------------------------------
create or replace function public._planilla_al_cerrar()
returns trigger language plpgsql security definer set search_path = public as $$
declare r public.preventivo_registros; v_faltan jsonb;
begin
  if new.estado = 'realizado' and old.estado is distinct from 'realizado' then
    select * into r from public.preventivo_registros where turno_id = new.id;
    if found then
      v_faltan := r.resumen -> 'faltan';
      if v_faltan is not null and jsonb_array_length(v_faltan) > 0 then
        raise exception using
          message = 'Completá la planilla de mantenimiento antes de finalizar. Falta: ' ||
                    (select string_agg(x, ', ') from (select x from jsonb_array_elements_text(v_faltan) x limit 6) y) ||
                    case when jsonb_array_length(v_faltan) > 6 then ' y ' || (jsonb_array_length(v_faltan) - 6) || ' más' else '' end,
          hint = 'Abrí el ticket y tocá "Planilla".';
      end if;
      if r.firma_ruta is null and r.sin_firma_motivo is null then
        raise exception using
          message = 'Falta la firma del cliente para cerrar el ticket.',
          hint = 'Que firme en la planilla, o marcá que no había nadie para firmar y por qué.';
      end if;
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 6. Storage privado para fotos y firmas: preventivos/<cuenta>/<turno>/...
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('preventivos', 'preventivos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = false, file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

    execute 'drop policy if exists preventivos_leer on storage.objects';
    execute $p$create policy preventivos_leer on storage.objects for select to authenticated
      using (bucket_id = 'preventivos' and public._archivo_preventivo(name, false))$p$;
    execute 'drop policy if exists preventivos_subir on storage.objects';
    execute $p$create policy preventivos_subir on storage.objects for insert to authenticated
      with check (bucket_id = 'preventivos' and public._archivo_preventivo(name, true))$p$;
    execute 'drop policy if exists preventivos_borrar on storage.objects';
    execute $p$create policy preventivos_borrar on storage.objects for delete to authenticated
      using (bucket_id = 'preventivos' and public._archivo_preventivo(name, true))$p$;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 7. Seguridad de las funciones
-- ---------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.agregar_foto_preventivo(uuid, text, text, text)', 'public.quitar_foto_preventivo(uuid, text)',
    'public.nota_foto_preventivo(uuid, text, text)', 'public.firmar_preventivo(uuid, text, text, text)',
    'public.sin_firma_preventivo(uuid, text)', 'public.guardar_planilla_turno(uuid, jsonb, text, jsonb)',
    'public.planilla_de_turno(uuid)', 'public.informe_preventivo(uuid)',
    'public.historial_preventivo(uuid, date, date, uuid)', 'public.resultados_preventivos(uuid, date, date, uuid)',
    -- las usan las reglas de Storage con la sesión de quien sube o mira
    'public._archivo_preventivo(text, boolean)', 'public._ve_preventivo(uuid)', 'public._edita_preventivo(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  foreach f in array array['public._ruta_del_turno(uuid, text)', 'public._stock_usado_turno(uuid)', 'public._limpiar_materiales(jsonb)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- =====================================================================
-- LISTO.
-- =====================================================================
