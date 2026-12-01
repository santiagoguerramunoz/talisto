// Mails que llegan a la app (correo de órdenes) por Resend. Solo para el servidor (rutas /api).
// En Vercel se cargan:
//   RESEND_API_KEY         clave de la API de Resend (permiso para leer los mails recibidos)
//   RESEND_WEBHOOK_SECRET  "Signing secret" del webhook (whsec_…) del evento email.received
// El aviso de Resend trae solo los datos del mail: el texto y los adjuntos se piden después a su API.
import crypto from 'node:crypto';

const API = 'https://api.resend.com';
const TOLERANCIA_S = 5 * 60; // un aviso viejo (o repetido por alguien) no se acepta

export const resendConfigurado = () => !!(process.env.RESEND_API_KEY && process.env.RESEND_WEBHOOK_SECRET);

// Firma del aviso (formato Svix): HMAC-SHA256 de "id.timestamp.cuerpo" con el secreto, en base64
export function firmaResendValida(cuerpo, headers) {
  const secreto = process.env.RESEND_WEBHOOK_SECRET || '';
  const id = headers.get('svix-id') || headers.get('webhook-id') || '';
  const ts = headers.get('svix-timestamp') || headers.get('webhook-timestamp') || '';
  const firmas = headers.get('svix-signature') || headers.get('webhook-signature') || '';
  if (!secreto || !id || !/^\d{9,12}$/.test(ts) || !firmas) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > TOLERANCIA_S) return false;
  const clave = Buffer.from(secreto.startsWith('whsec_') ? secreto.slice(6) : secreto, 'base64');
  const esperada = crypto.createHmac('sha256', clave).update(`${id}.${ts}.${cuerpo}`).digest();
  return firmas.split(' ').some((f) => {
    const [version, firma] = f.split(',');
    if (version !== 'v1' || !firma) return false;
    const recibida = Buffer.from(firma, 'base64');
    return recibida.length === esperada.length && crypto.timingSafeEqual(recibida, esperada);
  });
}

async function api(ruta) {
  const r = await fetch(`${API}${ruta}`, {
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(datos?.message || `Resend respondió ${r.status}`);
  return datos;
}

/** El mail recibido: from, to, subject, text, html… */
export const mailRecibido = (id) => api(`/emails/receiving/${encodeURIComponent(id)}`);

/** Los adjuntos del mail, con un link para bajarlos que dura una hora */
export async function adjuntosRecibidos(id) {
  const d = await api(`/emails/receiving/${encodeURIComponent(id)}/attachments`);
  return Array.isArray(d?.data) ? d.data : [];
}

/** Baja un adjunto y lo devuelve en base64 (null si es más grande que max bytes) */
export async function bajarAdjunto(adjunto, max) {
  const url = String(adjunto?.download_url || '');
  if (!/^https:\/\//.test(url)) return null;
  if (Number(adjunto.size) > max) return null;
  const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`No se pudo bajar el adjunto (${r.status})`);
  const datos = Buffer.from(await r.arrayBuffer());
  return datos.length > max ? null : datos.toString('base64');
}
