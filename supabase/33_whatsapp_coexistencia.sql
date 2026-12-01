-- =====================================================================
--  TaOK! / TaListo!  ·  33  ·  WhatsApp con coexistencia (YCloud)
--  El mismo número en la app WhatsApp Business del celular y en el asistente.
--  Cuando alguien contesta a mano (desde el celular o desde /admin/whatsapp), el
--  asistente se calla en esa charla. Si pasan las horas configuradas sin que
--  nadie conteste, el asistente vuelve a atender (por defecto 24 horas).
--  Correr COMPLETO en Supabase > SQL Editor > New query > Run (después del 32).
--  Se puede correr más de una vez.
-- =====================================================================

alter table public.wa_conversaciones add column if not exists ultimo_humano timestamptz;

alter table public.configuracion add column if not exists whatsapp_horas_humano int not null default 24;
alter table public.configuracion drop constraint if exists configuracion_whatsapp_horas_humano_check;
alter table public.configuracion add constraint configuracion_whatsapp_horas_humano_check
  check (whatsapp_horas_humano between 1 and 720);

-- Mensajes que se mandaron desde el celular (tipo 'celular'): entran en el límite de 20 letras del tipo
select whatsapp_horas_humano from public.configuracion where id = 1;
