import { aplicarPagoMatch, aplicarSuscripcion, aplicarSuscripcionCorreo, firmaValida, mp, mpConfigurado, origenDe } from '@/lib/servidor';
import { enviarPendientes } from '@/lib/whatsappServidor';
import { marcaDeRequest } from '@/lib/marca';

export const dynamic = 'force-dynamic';

// Notificaciones de Mercado Pago (Tus integraciones > Webhooks > "Planes y suscripciones" y "Pagos")
// URL: https://<tu-dominio>/api/mercadopago/webhook
export async function POST(request) {
  const url = new URL(request.url);
  const cuerpo = await request.json().catch(() => ({}));
  const tipo = cuerpo.type || cuerpo.topic || url.searchParams.get('type') || url.searchParams.get('topic');
  const id = url.searchParams.get('data.id') || cuerpo?.data?.id || url.searchParams.get('id');

  if (!mpConfigurado()) return Response.json({ ok: false, motivo: 'sin configurar' }, { status: 503 });
  if (!id) return Response.json({ ok: true, ignorado: 'sin id' });
  if (!firmaValida(request, id)) return Response.json({ ok: false, motivo: 'firma' }, { status: 401 });

  try {
    if (tipo === 'subscription_preapproval' || tipo === 'preapproval') {
      // plan (usuario:plan) o correo de órdenes (correo:cuenta): cada una ignora lo que no es suyo
      const pre = await mp(`/preapproval/${id}`);
      await aplicarSuscripcion(pre);
      await aplicarSuscripcionCorreo(pre);
    } else if (tipo === 'payment') {
      // TaListo! Match: el estado real del pago se consulta siempre a Mercado Pago
      const pago = await mp(`/v1/payments/${id}`);
      await aplicarPagoMatch(pago);
      // si el cliente es de WhatsApp, le llega la confirmación por ahí
      await enviarPendientes(origenDe(request)).catch(() => 0);
    } else if (tipo === 'subscription_authorized_payment' || tipo === 'authorized_payment') {
      const pago = await mp(`/authorized_payments/${id}`);
      if (pago?.preapproval_id) {
        const pre = await mp(`/preapproval/${pago.preapproval_id}`);
        await aplicarSuscripcion(pre);
        await aplicarSuscripcionCorreo(pre);
      }
    }
  } catch (e) {
    console.error('Webhook Mercado Pago', tipo, id, e.message);
    return Response.json({ ok: false }, { status: 500 }); // Mercado Pago reintenta
  }
  return Response.json({ ok: true });
}

export function GET(request) {
  return Response.json({ ok: true, servicio: `webhook Mercado Pago de ${marcaDeRequest(request).nombre}` });
}
