-- =====================================================================
--  TaOK! / TaListo!  ·  42 · CUENTAS DE EMPLEADOS (Business)
--  · La cuenta principal (o quien tiene el permiso Equipo) crea la cuenta
--    del empleado con nombre, usuario y contraseña: sin email ni invitación.
--  · Esa cuenta es solo de la empresa: entra directo a trabajar y no tiene
--    espacio personal ni aparece en Match.
--  · Ocupa un lugar del cupo del plan, como cualquier colaborador.
--  · Las invitaciones por email o QR siguen funcionando igual.
--  Necesita SUPABASE_SERVICE_ROLE_KEY en Vercel (ya se usa para otras cosas).
--  Correr COMPLETO en Supabase > SQL Editor (después del 40). Se puede
--  correr más de una vez.
-- =====================================================================

begin;

do $$
begin
  if to_regprocedure('public.gestiona_equipo(uuid)') is null or to_regprocedure('public._en_cupo(uuid)') is null then
    raise exception 'Primero corré los SQL anteriores (06 y 22)';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Qué cuentas creó cada empresa (nadie la lee directo: solo funciones)
-- ---------------------------------------------------------------------
create table if not exists public.cuentas_empresa (
  usuario_id  uuid primary key references public.perfiles(id) on delete cascade,
  empresa_id  uuid not null references public.empresas(id) on delete cascade,
  usuario     text not null unique check (usuario ~ '^[a-z0-9][a-z0-9._-]{2,28}[a-z0-9]$'),
  creado_por  uuid references public.perfiles(id) on delete set null,
  creado_en   timestamptz not null default now()
);
create index if not exists cuentas_empresa_empresa_idx on public.cuentas_empresa (empresa_id);
alter table public.cuentas_empresa enable row level security;
revoke all on public.cuentas_empresa from anon, authenticated;
grant all on public.cuentas_empresa to service_role;

-- ---------------------------------------------------------------------
-- 2. Controles que hace el servidor en nombre de quien pide
-- ---------------------------------------------------------------------
-- ¿Puedo crear esta cuenta? Si algo no va, explica por qué
create or replace function public.revisar_cuenta_equipo(p_empresa uuid, p_usuario text, p_roles uuid[])
returns void language plpgsql stable security definer set search_path = public as $$
declare v_dueno uuid; v_cupo int; v_usadas int;
begin
  if auth.uid() is null or not public.gestiona_equipo(p_empresa) then raise exception 'No tenés permiso para crear cuentas en esta empresa'; end if;
  select dueno_id into v_dueno from public.empresas where id = p_empresa;
  if v_dueno is null then raise exception 'Esa empresa no existe'; end if;
  if public.plan_de(v_dueno) <> 'business' then
    raise exception using errcode = 'TL001', message = 'Crear cuentas para empleados es parte del plan Business.',
      hint = 'Con Pro podés invitarlos por email o QR.';
  end if;
  if coalesce(p_usuario, '') !~ '^[a-z0-9][a-z0-9._-]{2,28}[a-z0-9]$' then
    raise exception 'El usuario lleva de 4 a 30 letras o números, sin espacios ni tildes (se puede usar punto, guión y guión bajo).';
  end if;
  if exists (select 1 from public.cuentas_empresa where usuario = p_usuario) then
    raise exception 'Ese usuario ya está en uso. Probá con otro.';
  end if;
  if coalesce(cardinality(p_roles), 0) = 0 then raise exception 'Elegí al menos un rol.'; end if;
  if exists (select 1 from unnest(p_roles) r where r not in (select id from public.roles_empresa where empresa_id = p_empresa)) then
    raise exception 'Hay roles que no son de esta empresa';
  end if;
  v_cupo := public.cupo_empresa(p_empresa);
  select count(*) into v_usadas from public.miembros where empresa_id = p_empresa;
  if v_usadas >= v_cupo then
    raise exception using errcode = 'TL002', message = format('La empresa ya tiene %s cuentas, el máximo de su plan.', v_cupo),
      hint = 'Quitá a alguien o pedí más lugar.';
  end if;
end $$;

-- ¿Puedo cambiarle la contraseña a este colaborador? Solo a las cuentas que creó la empresa
create or replace function public.cuenta_gestionable(p_miembro uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare v_usuario uuid;
begin
  select c.usuario_id into v_usuario
    from public.miembros m
    join public.cuentas_empresa c on c.usuario_id = m.usuario_id and c.empresa_id = m.empresa_id
   where m.id = p_miembro and auth.uid() is not null and public.gestiona_equipo(m.empresa_id);
  if v_usuario is null then raise exception 'No podés cambiar la contraseña de esa cuenta'; end if;
  return v_usuario;
end $$;

-- Suma la cuenta recién creada a la empresa. Solo la llama el servidor.
create or replace function public.alta_cuenta_equipo(p_empresa uuid, p_usuario_id uuid, p_usuario text, p_roles uuid[], p_creador uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_miembro uuid;
begin
  -- de a una por empresa, para que dos altas juntas no pasen el cupo
  perform 1 from public.empresas where id = p_empresa for update;
  if not found then raise exception 'Esa empresa no existe'; end if;
  insert into public.cuentas_empresa (usuario_id, empresa_id, usuario, creado_por) values (p_usuario_id, p_empresa, p_usuario, p_creador);
  insert into public.miembros (empresa_id, usuario_id) values (p_empresa, p_usuario_id) returning id into v_miembro;
  insert into public.miembros_roles (miembro_id, rol_id) select v_miembro, r from (select distinct unnest(p_roles) r) x;
  -- es una cuenta de la empresa: no se ofrece como profesional
  update public.profesionales set activo = false where id = p_usuario_id;
  return v_miembro;
end $$;

-- ---------------------------------------------------------------------
-- 3. Lo que mira la app
-- ---------------------------------------------------------------------
-- ¿Mi cuenta la creó una empresa? (null = cuenta común)
create or replace function public.mi_cuenta_empresa()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('empresa_id', c.empresa_id, 'empresa', e.nombre, 'usuario', c.usuario)
    from public.cuentas_empresa c join public.empresas e on e.id = c.empresa_id
   where c.usuario_id = auth.uid();
$$;

-- Usuario de cada colaborador con cuenta creada por la empresa: { usuario_id: usuario }
create or replace function public.usuarios_equipo(p_empresa uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public.gestiona_equipo(p_empresa) then raise exception 'No tenés permiso para ver el equipo'; end if;
  return coalesce((select json_object_agg(usuario_id, usuario) from public.cuentas_empresa where empresa_id = p_empresa), '{}'::json);
end $$;

-- ---------------------------------------------------------------------
-- 4. Quién puede llamar a qué
-- ---------------------------------------------------------------------
revoke all on function public.revisar_cuenta_equipo(uuid, text, uuid[]), public.cuenta_gestionable(uuid),
  public.mi_cuenta_empresa(), public.usuarios_equipo(uuid) from public, anon;
grant execute on function public.revisar_cuenta_equipo(uuid, text, uuid[]), public.cuenta_gestionable(uuid),
  public.mi_cuenta_empresa(), public.usuarios_equipo(uuid) to authenticated;
revoke all on function public.alta_cuenta_equipo(uuid, uuid, text, uuid[], uuid) from public, anon, authenticated;
grant execute on function public.alta_cuenta_equipo(uuid, uuid, text, uuid[], uuid) to service_role;

commit;

notify pgrst, 'reload schema';
select 'LISTO: ya podés crear cuentas de empleados desde Perfil > Mi equipo' as resultado;
