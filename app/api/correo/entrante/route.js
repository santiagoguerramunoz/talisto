// Aviso de Resend cuando llega un mail a nombre@ordenes.taok.uy (evento email.received).
// Se anota el mail enseguida (así, si la base falla, Resend lo vuelve a mandar) y la lectura con IA
// sigue después de contestar, para no hacer esperar a Resend.
// En Resend: Webhooks → Add endpoint → https://www.taok.uy/api/correo/entrante, evento email.received.
import { after } from 'next/server';
import { anotarMail, leerYCargar } from '@/lib/correoOrdenesServidor';
import { firmaResendValida, resendConfigurado } from '@/lib/resend';
import { hayServicio } from '@/lib/servidor';

export const dynamic = 'force-dynamic';
export const maxDuration = 300; // la IA gratis puede tardar: ver lib/gemini.js

const MAX_CUERPO = 1_000_000;

export async function POST(request) {
  const inicio = Date.now();
  if (!resendConfigurado() || !hayServicio() || !process.env.GEMINI_API_KEY) {
    return Response.json({ ok: false, motivo: 'Falta configurar el correo de órdenes en Vercel' }, { status: 503 });
  }
  const cuerpo = await request.text();
  if (cuerpo.length > MAX_CUERPO) return Response.json({ ok: false, motivo: 'muy grande' }, { status: 413 });
  if (!firmaResendValida(cuerpo, request.headers)) return Response.json({ ok: false, motivo: 'firma' }, { status: 401 });

  let evento;
  try {
    evento = JSON.parse(cuerpo);
  } catch {
    return Response.json({ ok: false, motivo: 'JSON' }, { status: 400 });
  }
  const d = evento?.data;
  if (evento?.type !== 'email.received' || !d?.email_id) return Response.json({ ok: true, ignorado: evento?.type || 'sin tipo' });

  let cuentas;
  try {
    cuentas = await anotarMail(d);
  } catch (e) {
    console.error('Correo de órdenes: no se pudo anotar', d.email_id, e.message);
    return Response.json({ ok: false }, { status: 500 }); // Resend reintenta
  }
  if (cuentas.length) after(() => leerYCargar(d, cuentas, inicio));
  return Response.json({ ok: true, cuentas: cuentas.length });
}

export function GET() {
  return Response.json({ ok: true, servicio: 'correo de órdenes', configurado: resendConfigurado() });
}
