-- =====================================================================
--  TaListo!  ·  34  ·  Registro de cada día de un ticket multi día,
--  también desde el formulario del ticket
--  Hasta ahora el registro del día trabajado (SQL 30) solo quedaba al
--  cerrar el día desde "Mis tickets". Si el ticket se pasaba a otro día
--  desde su formulario (Iniciar → Finalizar → Sigue otro día), no quedaba.
--  Ahora la base lo guarda sola cada vez que un ticket pasa a multi día,
--  venga de donde venga, y recupera los días que ya se habían perdido.
--  Se puede correr más de una vez.
-- =====================================================================

do $$
begin
  if to_regclass('public.trabajo_jornadas') is null then
    raise exception 'Primero corré el SQL 30 (30_multidia_agenda.sql)';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Guarda (o completa) el registro de un día trabajado de un ticket
-- ---------------------------------------------------------------------
create or replace function public._jornada_ticket(o public.ordenes, p_dia date, p_usuario uuid, p_avance text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_desde timestamptz; v_hasta timestamptz; v_por uuid; v_id uuid;
begin
  -- horario de ese día según el cronómetro
  select min((s ->> 'inicio')::timestamptz), max(nullif(s ->> 'fin', '')::timestamptz),
         (array_agg(nullif(s ->> 'por', '') order by (s ->> 'inicio')::timestamptz desc))[1]::uuid
    into v_desde, v_hasta, v_por
    from jsonb_array_elements(case when jsonb_typeof(o.tiempos) = 'array' then o.tiempos else '[]'::jsonb end) s
   where s ->> 'inicio' is not null
     and ((s ->> 'inicio')::timestamptz at time zone 'America/Montevideo')::date = p_dia;

  select id into v_id from public.trabajo_jornadas where trabajo_id = o.id and fecha = p_dia limit 1;
  if v_id is not null then
    update public.trabajo_jornadas set
      desde = least(desde, v_desde),
      hasta = greatest(hasta, v_hasta),
      avance = coalesce(left(nullif(trim(p_avance), ''), 2000), avance),
      sigue_fecha = case when o.continuar_pendiente or o.fecha <= p_dia then null else o.fecha end,
      sigue_hora = case when o.continuar_pendiente or o.fecha <= p_dia then null else o.hora_inicio end
    where id = v_id;
  else
    insert into public.trabajo_jornadas (profesional_id, tipo, trabajo_id, usuario_id, fecha, desde, hasta, titulo, avance, sigue_fecha, sigue_hora)
    values (o.profesional_id, 'ticket', o.id, coalesce(v_por, p_usuario, o.asignado_a, o.profesional_id), p_dia, v_desde, v_hasta,
            public._titulo_trabajo('ticket', o.id), left(nullif(trim(p_avance), ''), 2000),
            case when o.continuar_pendiente or o.fecha <= p_dia then null else o.fecha end,
            case when o.continuar_pendiente or o.fecha <= p_dia then null else o.hora_inicio end);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2. Cada vez que un ticket pasa a multi día, queda el registro del día
--    (el cierre desde "Mis tickets" ya lo guarda: ahí no se repite)
-- ---------------------------------------------------------------------
create or replace function public._jornada_al_pasar_a_multidia()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  dia date;
begin
  if coalesce(current_setting('talisto.trabajo_campo', true), '') = 'si' then
    return null;
  end if;
  -- el día trabajado: el de la última sesión del cronómetro (o hoy, si no se usó)
  select ((s ->> 'inicio')::timestamptz at time zone 'America/Montevideo')::date into dia
    from jsonb_array_elements(case when jsonb_typeof(new.tiempos) = 'array' then new.tiempos else '[]'::jsonb end) s
   where s ->> 'inicio' is not null
   order by (s ->> 'inicio')::timestamptz desc
   limit 1;
  dia := coalesce(dia, (now() at time zone 'America/Montevideo')::date);
  perform public._jornada_ticket(new, dia, auth.uid(), new.nota_estado);
  return null;
end $$;

drop trigger if exists talisto_jornada_multidia on public.ordenes;
create trigger talisto_jornada_multidia after update of estado on public.ordenes
  for each row when (new.estado = 'multidia' and old.estado is distinct from 'multidia')
  execute function public._jornada_al_pasar_a_multidia();

-- ---------------------------------------------------------------------
-- 3. Recuperar los días que ya se trabajaron y no quedaron registrados
--    Un día con cronómetro antes del día actual del ticket, o el día en
--    que empezó, en los tickets multi día (sigan o ya terminados).
-- ---------------------------------------------------------------------
create or replace function public._recuperar_jornadas_tickets()
returns int language plpgsql security definer set search_path = public as $$
declare
  o public.ordenes; d date; n int := 0;
begin
  for o in
    select * from public.ordenes
     where estado = 'multidia'
        or (fecha_inicio is not null and fecha_inicio < fecha and estado in ('pendiente', 'en_curso', 'finalizado'))
  loop
    for d in
      select distinct dia from (
        select ((s ->> 'inicio')::timestamptz at time zone 'America/Montevideo')::date as dia
          from jsonb_array_elements(case when jsonb_typeof(o.tiempos) = 'array' then o.tiempos else '[]'::jsonb end) s
         where s ->> 'inicio' is not null
        union all
        select o.fecha_inicio where o.fecha_inicio is not null
      ) x
      where dia < o.fecha or (dia = o.fecha and o.estado = 'multidia' and o.continuar_pendiente)
    loop
      if not exists (select 1 from public.trabajo_jornadas j where j.trabajo_id = o.id and j.fecha = d) then
        perform public._jornada_ticket(o, d, null, null);
        n := n + 1;
      end if;
    end loop;
  end loop;
  return n;
end $$;

revoke all on function public._jornada_ticket(public.ordenes, date, uuid, text) from public, anon, authenticated;
revoke all on function public._jornada_al_pasar_a_multidia() from public, anon, authenticated;
revoke all on function public._recuperar_jornadas_tickets() from public, anon, authenticated;

-- Días recuperados
select public._recuperar_jornadas_tickets() as dias_recuperados;
