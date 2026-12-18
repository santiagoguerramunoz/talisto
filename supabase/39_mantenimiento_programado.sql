-- =====================================================================
--  TaOK! / TaListo!  ·  39 · "MANTENIMIENTO PROGRAMADO"
--  El mantenimiento preventivo pasa a llamarse "Mantenimiento programado"
--  (son mantenimientos programados, más allá de preventivos).
--  · Nombre por defecto de las programaciones.
--  · Las programaciones y los tickets que ya existen con el nombre de antes
--    pasan al nombre nuevo (los que tienen un título propio no se tocan).
--  · Avisos y mensajes con el nombre nuevo.
--  Las tablas y funciones internas siguen llamándose "preventivo": no
--  cambia nada más. Va DESPUÉS del 38 (equipos) y no toca sus funciones.
--  Reemplaza al 38_mantenimiento_programado.sql de la rama
--  mantenimiento-programado (ese NO se corre: pisa las funciones de equipos).
--  Correr COMPLETO en Supabase > SQL Editor. Se puede correr más de una vez.
-- =====================================================================

do $$
begin
  if to_regclass('public.equipos') is null or to_regprocedure('public.equipos_del_ticket(uuid, uuid[])') is null then
    raise exception 'Primero corré 38_equipos.sql';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. El nombre nuevo, también en lo que ya existe
-- ---------------------------------------------------------------------
alter table public.preventivos alter column titulo set default 'Mantenimiento programado';

update public.preventivos set titulo = 'Mantenimiento programado' where titulo = 'Mantenimiento preventivo';

-- Tickets que salieron de una programación, que tienen planilla o que se
-- armaron con el nombre por defecto (su nota empieza igual)
update public.turnos t
   set titulo = case when t.titulo = 'Mantenimiento preventivo' then 'Mantenimiento programado' else t.titulo end,
       notas = case when t.notas like 'Mantenimiento preventivo%'
                    then 'Mantenimiento programado' || substr(t.notas, length('Mantenimiento preventivo') + 1)
                    else t.notas end
 where (t.titulo = 'Mantenimiento preventivo' or t.notas like 'Mantenimiento preventivo%')
   and (t.preventivo_id is not null
        or exists (select 1 from public.preventivo_registros r where r.turno_id = t.id)
        or t.notas like 'Mantenimiento preventivo%');

-- Tickets sueltos que salieron con el nombre corto "Mantenimiento" (del 38)
update public.turnos t
   set titulo = 'Mantenimiento programado',
       notas = 'Mantenimiento programado' || substr(t.notas, length('Mantenimiento') + 1)
 where t.titulo = 'Mantenimiento'
   and t.notas like 'Mantenimiento · %'
   and exists (select 1 from public.preventivo_registros r where r.turno_id = t.id);

-- ---------------------------------------------------------------------
-- 2. Avisos y mensajes con el nombre nuevo (los demás ya vienen del 38)
-- ---------------------------------------------------------------------
create or replace function public._exigir_preventivo(p_cuenta uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if public.plan_de(p_cuenta) <> 'business' then
    raise exception using errcode = 'TL001', message = 'El mantenimiento programado es parte del plan Business.',
      hint = 'Pasate a Business desde Perfil > Mi plan.';
  end if;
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

-- Los permisos de estas dos funciones no cambian (create or replace los conserva).

do $$
declare v_prog int; v_tick int;
begin
  select count(*) into v_prog from public.preventivos where titulo = 'Mantenimiento programado';
  select count(*) into v_tick from public.turnos where titulo = 'Mantenimiento programado' or notas like 'Mantenimiento programado%';
  raise notice 'Mantenimiento programado: % programaciones y % tickets con el nombre nuevo', v_prog, v_tick;
end $$;
