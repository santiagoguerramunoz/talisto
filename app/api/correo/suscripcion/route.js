// Suscripción aparte del correo de órdenes con IA (Mercado Pago). La contrata la cuenta principal,
// en cualquier plan. El precio lo fija el admin (configuracion.correo_ordenes_precio).
import { aplicarSuscripcionCorreo, mp, mpConfigurado, supabaseAdmin, usuarioDe } from '@/lib/servidor';
import { esDominioPropio, hostDe, marcaDeRequest } from '@/lib/marca';

export const dynamic = 'force-dynamic';

const sinCache = { 'Cache-Control': 'no-store, max-age=0' };
const responder = (datos, status = 200) => Response.json(datos, { status, headers: sinCache });

// Mercado Pago vuelve siempre a un dominio propio (el mismo por el que entró la persona)
function origenPropio(request) {
  const host = hostDe(request);
  if (process.env.VERCEL_ENV !== 'production') return new URL(request.url).origin;
  if (esDominioPropio(host)) return `https://${host}`;
  return process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : marcaDeRequest(request).sitio;
}

export function GET() {
  return responder({ disponible: mpConfigurado() });
}

// Crea la suscripción y devuelve el link de pago
export async function POST(request) {
  if (!mpConfigurado()) return responder({ error: 'El cobro con Mercado Pago todavía no está habilitado.' }, 503);
  const usuario = await usuarioDe(request);
  if (!usuario) return responder({ error: 'Tenés que iniciar sesión.' }, 401);
  const { email } = await request.json().catch(() => ({}));
  const correo = String(email || usuario.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return responder({ error: 'Poné el email de tu cuenta de Mercado Pago.' }, 400);

  const db = supabaseAdmin();
  const [{ data: config }, { data: actual }] = await Promise.all([
    db.from('configuracion').select('*').eq('id', 1).maybeSingle(),
    db.from('correo_ordenes').select('*').eq('cuenta_id', usuario.id).maybeSingle(),
  ]);
  if (!actual) return responder({ error: 'Primero guardá la dirección del correo de órdenes.' }, 400);
  const precio = Number(config?.correo_ordenes_precio) || 0;
  const marca = marcaDeRequest(request);
  if (precio <= 0) return responder({ error: `${marca.nombre} todavía no definió el precio del correo de órdenes.` }, 400);

  let pre;
  try {
    pre = await mp('/preapproval', {
      method: 'POST',
      body: {
        reason: `${marca.nombre} · Correo de órdenes con IA`,
        external_reference: `correo:${usuario.id}`,
        payer_email: correo,
        auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: precio, currency_id: config?.moneda || 'UYU' },
        back_url: `${origenPropio(request)}/panel/correo?mp=volver`,
        status: 'pending',
      },
    });
  } catch (e) {
    console.error('MP preapproval correo', e.status, e.datos);
    return responder({ error: 'Mercado Pago no pudo crear la suscripción. Revisá el email e intentá de nuevo.' }, 502);
  }
  // Si ya hay una autorizada, esa sigue hasta que se autorice la nueva
  if (actual.mp_estado !== 'authorized') {
    await db
      .from('correo_ordenes')
      .update({ mp_preapproval_id: pre.id, mp_estado: pre.status || 'pending', mp_email: correo, actualizado_en: new Date().toISOString() })
      .eq('cuenta_id', usuario.id);
  }
  return responder({ url: pre.init_point || pre.sandbox_init_point });
}

// Al volver de Mercado Pago (?preapproval_id=…): confirma el estado sin esperar el aviso
export async function PUT(request) {
  if (!mpConfigurado()) return responder({ error: 'El cobro con Mercado Pago todavía no está habilitado.' }, 503);
  const usuario = await usuarioDe(request);
  if (!usuario) return responder({ error: 'Tenés que iniciar sesión.' }, 401);
  const { preapproval_id: id } = await request.json().catch(() => ({}));
  if (!id || !/^[\w-]{6,64}$/.test(String(id))) return responder({ error: 'Falta la suscripción.' }, 400);
  try {
    const pre = await mp(`/preapproval/${id}`);
    if (String(pre.external_reference || '') !== `correo:${usuario.id}`) return responder({ error: 'Esa suscripción no es tuya.' }, 403);
    await aplicarSuscripcionCorreo(pre);
    return responder({ estado: pre.status });
  } catch (e) {
    console.error('MP verificar correo', e.status, e.message);
    return responder({ error: 'No pudimos confirmar el pago todavía.' }, 502);
  }
}

// Cancela la suscripción: el correo sigue activo hasta el final del período pago
export async function DELETE(request) {
  if (!mpConfigurado()) return responder({ error: 'El cobro con Mercado Pago todavía no está habilitado.' }, 503);
  const usuario = await usuarioDe(request);
  if (!usuario) return responder({ error: 'Tenés que iniciar sesión.' }, 401);
  const db = supabaseAdmin();
  const { data: actual } = await db.from('correo_ordenes').select('mp_preapproval_id').eq('cuenta_id', usuario.id).maybeSingle();
  if (!actual?.mp_preapproval_id) return responder({ error: 'No tenés una suscripción activa.' }, 400);
  try {
    await mp(`/preapproval/${actual.mp_preapproval_id}`, { method: 'PUT', body: { status: 'cancelled' } });
  } catch (e) {
    console.error('MP cancelar correo', e.status, e.datos);
    return responder({ error: 'Mercado Pago no pudo cancelar la suscripción. Intentá de nuevo en unos minutos.' }, 502);
  }
  await db.from('correo_ordenes').update({ mp_estado: 'cancelled', actualizado_en: new Date().toISOString() }).eq('cuenta_id', usuario.id);
  return responder({ ok: true });
}
