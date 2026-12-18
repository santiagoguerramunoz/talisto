-- =====================================================================
--  TaOK! / TaListo!  ·  40 · ARREGLOS DE LA AUDITORÍA DE SEGURIDAD
--  1. Envíos de WhatsApp: la base despierta /api/whatsapp/avisar con su
--     llave (la ruta ya no atiende a cualquiera) y cada mensaje queda
--     reservado 5 minutos al tomarlo, para que nunca salga dos veces.
--  3. Perfiles profesionales y horarios: sin cuenta no se leen; con cuenta,
--     cada uno ve el suyo y el de su empresa. Los perfiles de Match se
--     siguen viendo por las funciones de siempre (perfil_match, etc.).
--  4. Configuración: la tabla entera solo para el administrador; para los
--     demás, config_publica() con precios y textos públicos (y las
--     condiciones de Match para los profesionales).
--  6. Avisos al celular: los datos de los celulares los lee solo el
--     servidor; cada uno borra solo sus propias suscripciones.
-- 10. pg_net: anon y authenticated ya no pueden llamar a otras webs.
--  Va DESPUÉS de publicar el código que lo acompaña.
--  Correr COMPLETO en Supabase > SQL Editor. Se puede correr más de una vez.
-- =====================================================================

do $$
begin
  if to_regclass('public.cron_llaves') is null or to_regclass('public.wa_salida') is null
     or to_regclass('public.equipos') is null then
    raise exception 'Primero corré los SQL anteriores (27, 23 y 38)';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. WhatsApp: despertar con llave y reservar cada envío
-- ---------------------------------------------------------------------
create or replace function public._wa_despertar()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_url text; v_llave text;
begin
  begin
    select nullif(trim(app_url), '') into v_url from public.configuracion where id = 1;
    select llave into v_llave from public.cron_llaves where nombre = 'match';
    if v_url is not null and v_llave is not null then
      perform net.http_post(url := rtrim(v_url, '/') || '/api/whatsapp/avisar', body := '{}'::jsonb,
                            headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_llave));
    end if;
  exception when others then null;
  end;
  return null;
end $$;

alter table public.wa_salida add column if not exists tomado_en timestamptz;

create or replace function public.wa_tomar_salida(p_limite integer default 30)
returns table(id bigint, usuario_id uuid, telefono text, texto text, operacion_pago uuid, ultimo_entrante timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with x as (
    select w.id from public.wa_salida w
     where w.enviado_en is null and w.intentos < 5 and w.creado_en > now() - interval '3 days'
       and (w.tomado_en is null or w.tomado_en < now() - interval '5 minutes')
     order by w.creado_en limit p_limite for update skip locked)
  update public.wa_salida w set intentos = w.intentos + 1, tomado_en = now() from x where w.id = x.id
  returning w.id, w.usuario_id, (select c.telefono from public.wa_conversaciones c where c.usuario_id = w.usuario_id limit 1),
            w.texto, w.operacion_pago, (select c.ultimo_entrante from public.wa_conversaciones c where c.usuario_id = w.usuario_id limit 1);
end $$;

-- ---------------------------------------------------------------------
-- 3. Perfiles profesionales y horarios: no se leen sin cuenta
-- ---------------------------------------------------------------------
-- las cuentas (dueños) de las empresas en las que estoy: solo las mías
create or replace function public.mis_cuentas_equipo()
returns setof uuid language sql stable security definer set search_path = public as $$
  select distinct e.dueno_id from public.empresas e join public.miembros m on m.empresa_id = e.id
   where m.usuario_id = (select auth.uid()) and m.estado = 'activo';
$$;
revoke execute on function public.mis_cuentas_equipo() from public, anon;
grant execute on function public.mis_cuentas_equipo() to authenticated, service_role;

drop policy if exists profesionales_leer on public.profesionales;
create policy profesionales_leer on public.profesionales for select
  using (id = (select auth.uid()) or public.es_admin() or id in (select public.mis_cuentas_equipo()));
revoke all on public.profesionales from anon;

drop policy if exists horarios_leer on public.horarios_trabajo;
create policy horarios_leer on public.horarios_trabajo for select
  using (profesional_id = (select auth.uid()) or public.es_admin() or profesional_id in (select public.mis_cuentas_equipo()));
revoke all on public.horarios_trabajo from anon;

-- ---------------------------------------------------------------------
-- 4. Configuración: la tabla para el administrador, lo público por función
-- ---------------------------------------------------------------------
drop policy if exists configuracion_leer on public.configuracion;
create policy configuracion_leer on public.configuracion for select using (public.es_admin());
revoke all on public.configuracion from anon;

create or replace function public.config_publica()
returns json language sql stable security definer set search_path = public as $$
  select (
    jsonb_build_object(
      'id', c.id, 'moneda', c.moneda,
      'precio_visita', c.precio_visita, 'duracion_visita_min', c.duracion_visita_min,
      'urgencia_activa', c.urgencia_activa, 'precio_urgencia', c.precio_urgencia,
      'urgencia_desde', c.urgencia_desde, 'urgencia_hasta', c.urgencia_hasta,
      'primero_activo', c.primero_activo, 'primero_cobro_adelantado', c.primero_cobro_adelantado,
      'garantia_dias', c.garantia_dias, 'cancelacion_horas', c.cancelacion_horas, 'cancelacion_tarde_pct', c.cancelacion_tarde_pct,
      'visita_neto_profesional', c.visita_neto_profesional, 'urgencia_neto_profesional', c.urgencia_neto_profesional,
      'precio_pro', c.precio_pro, 'precio_business', c.precio_business,
      'whatsapp_activo', c.whatsapp_activo, 'whatsapp_numero', c.whatsapp_numero,
      'legal_responsable', c.legal_responsable, 'contacto_email', c.contacto_email)
    || case when (select auth.uid()) is not null and (
                   public.es_admin()
                   or exists (select 1 from public.perfiles p where p.id = (select auth.uid()) and p.rol = 'profesional')
                   or exists (select 1 from public.miembros m where m.usuario_id = (select auth.uid()) and m.estado = 'activo'))
            then jsonb_build_object(
              'comision_visita', c.comision_visita, 'visita_ret_profesional', c.visita_ret_profesional,
              'urgencia_ret_profesional', c.urgencia_ret_profesional, 'penalizacion_profesional', c.penalizacion_profesional,
              'mp_costo_profesional_pct', c.mp_costo_profesional_pct, 'liquidacion_dias', c.liquidacion_dias,
              'solo_verificados', c.solo_verificados)
            else '{}'::jsonb end
  )::json
  from public.configuracion c where c.id = 1;
$$;
revoke execute on function public.config_publica() from public;
grant execute on function public.config_publica() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 6. Avisos al celular: los datos de los celulares solo para el servidor
-- ---------------------------------------------------------------------
create or replace function public.avisos_para_push_de(p_usuario uuid)
returns json language plpgsql security definer set search_path = public as $$
declare r json;
begin
  if p_usuario is null then return '[]'::json; end if;
  with pend as (
    update public.notificaciones n set push_en = now()
     where n.id in (select id from public.notificaciones
                     where creado_por = p_usuario and push_en is null and creado_en > now() - interval '15 minutes'
                     order by creado_en limit 100)
    returning n.id, n.usuario_id, n.titulo, n.cuerpo, n.url, n.tipo
  )
  select coalesce(json_agg(json_build_object(
           'id', p.id, 'titulo', p.titulo, 'cuerpo', p.cuerpo, 'url', p.url, 'tipo', p.tipo,
           'subs', (select coalesce(json_agg(json_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::json)
                      from public.push_suscripciones s where s.usuario_id = p.usuario_id))), '[]'::json)
    into r
    from pend p;
  return r;
end $$;
revoke execute on function public.avisos_para_push_de(uuid) from public, anon, authenticated;
grant execute on function public.avisos_para_push_de(uuid) to service_role;

-- la de antes (desde el navegador) queda solo para el servidor
revoke execute on function public.avisos_para_push() from public, anon, authenticated;
grant execute on function public.avisos_para_push() to service_role;

-- cada uno borra solo sus propias suscripciones
create or replace function public.quitar_suscripcion_push(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.push_suscripciones where endpoint = p_endpoint and usuario_id = (select auth.uid());
$$;

-- ---------------------------------------------------------------------
-- 10. pg_net: solo la base (sus funciones internas) llama a otras webs
-- ---------------------------------------------------------------------
do $$
begin
  if to_regnamespace('net') is null then return; end if;
  begin
    execute 'revoke execute on all functions in schema net from anon, authenticated';
    execute 'revoke usage on schema net from anon, authenticated';
  exception when others then
    raise notice 'No se pudieron quitar los permisos de pg_net (%): el resto queda hecho', sqlerrm;
  end;
end $$;

do $$
declare v_prof int;
begin
  select count(*) into v_prof from public.profesionales;
  raise notice 'SQL 40 listo: % perfiles profesionales protegidos', v_prof;
end $$;
