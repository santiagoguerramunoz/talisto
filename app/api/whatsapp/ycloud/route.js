// Webhook de YCloud (WhatsApp con coexistencia: el mismo número en el celular y en el asistente).
// En YCloud → Developers → Webhooks: URL https://<dominio>/api/whatsapp/ycloud con los eventos
//   whatsapp.inbound_message.received  (lo que escriben los clientes: lo atiende el asistente)
//   whatsapp.smb.message.echoes        (lo que se contesta desde el celular: el asistente se calla en esa charla)
import { hayServicio, origenDe } from '@/lib/servidor';
import { deYCloud, firmaYCloudValida, proveedorWhatsapp, whatsappConfigurado } from '@/lib/whatsapp';
import { atenderMensaje, enviarPendientes, registrarDelCelular } from '@/lib/whatsappServidor';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const DESDE_EL_CELULAR = ['whatsapp.smb.message.echoes', 'whatsapp.smb.message.created'];

export function GET() {
  return Response.json({ ok: true, servicio: 'WhatsApp por YCloud', configurado: proveedorWhatsapp() === 'ycloud' && whatsappConfigurado() });
}

export async function POST(request) {
  const cuerpo = await request.text();
  if (!firmaYCloudValida(cuerpo, request.headers.get('ycloud-signature'))) return Response.json({ ok: false }, { status: 401 });
  if (proveedorWhatsapp() !== 'ycloud' || !whatsappConfigurado() || !hayServicio()) return Response.json({ ok: false, motivo: 'sin configurar' });
  let evento;
  try {
    evento = JSON.parse(cuerpo);
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  const origen = origenDe(request);
  try {
    if (evento?.type === 'whatsapp.inbound_message.received' && evento.whatsappInboundMessage) {
      const x = evento.whatsappInboundMessage;
      await atenderMensaje(deYCloud(x), x.customerProfile?.name, origen);
    } else if (DESDE_EL_CELULAR.includes(evento?.type) && evento.whatsappMessage) {
      await registrarDelCelular(evento.whatsappMessage);
    }
  } catch (e) {
    console.error('[whatsapp ycloud]', evento?.type, evento?.id, e.message);
  }
  await enviarPendientes(origen).catch((e) => console.error('[whatsapp] avisos', e.message));
  // siempre 200: el mismo mensaje no se atiende dos veces (se descarta por su id), y si no, YCloud reintenta
  return Response.json({ ok: true });
}
