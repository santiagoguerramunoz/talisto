// WhatsApp Business: mandar mensajes, bajar fotos y validar los avisos. Dos formas de conectarse:
//
// A) Directo con Meta ("Cloud API"): el número no puede estar en la app WhatsApp Business del celular.
//   WHATSAPP_TOKEN           token permanente (usuario del sistema) con permiso whatsapp_business_messaging
//   WHATSAPP_PHONE_ID        "Phone number ID" del número
//   WHATSAPP_APP_SECRET      "App secret" de la app de Meta (para validar la firma de los avisos)
//   WHATSAPP_VERIFY_TOKEN    texto inventado que se pone también al configurar el webhook en Meta
//
// B) Con YCloud (proveedor oficial de Meta): permite "coexistencia", o sea el mismo número en la app
//    del celular y en el asistente a la vez. Si está YCLOUD_API_KEY, se usa esta forma.
//   YCLOUD_API_KEY           clave de la API (YCloud → Developers → API Keys)
//   YCLOUD_WEBHOOK_SECRET    "secret" del webhook (YCloud → Developers → Webhooks)
//   WHATSAPP_NUMERO          el número conectado, con código de país: +59897853177
//   Webhook: https://<dominio>/api/whatsapp/ycloud con los eventos whatsapp.inbound_message.received
//   y whatsapp.smb.message.echoes (lo que se contesta desde el celular).
//
// En las dos: WHATSAPP_PLANTILLA (opcional) plantilla para escribir fuera de las 24 horas; por defecto talisto_aviso.
import crypto from 'node:crypto';

const VERSION = process.env.WHATSAPP_API_VERSION || 'v23.0';
const GRAPH = `https://graph.facebook.com/${VERSION}`;
const YCLOUD = 'https://api.ycloud.com/v2';

export const proveedorWhatsapp = () => (process.env.YCLOUD_API_KEY ? 'ycloud' : 'meta');
const numeroNegocio = () => {
  const d = String(process.env.WHATSAPP_NUMERO || '').replace(/\D/g, '');
  return d ? `+${d}` : '';
};

export const whatsappConfigurado = () =>
  proveedorWhatsapp() === 'ycloud'
    ? !!(process.env.YCLOUD_API_KEY && numeroNegocio())
    : !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID);

// Firma de YCloud: YCloud-Signature = "t=<segundos>,s=<HMAC-SHA256 hex de 't.cuerpo' con el secret>"
export function firmaYCloudValida(cuerpo, cabecera) {
  const secreto = process.env.YCLOUD_WEBHOOK_SECRET;
  if (!secreto || !cabecera) return false;
  const partes = Object.fromEntries(
    String(cabecera)
      .split(',')
      .map((p) => p.trim().split('='))
      .filter((p) => p.length === 2)
  );
  const t = partes.t;
  const s = String(partes.s || '');
  if (!/^\d{9,12}$/.test(t || '') || !/^[0-9a-f]{64}$/i.test(s)) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const esperada = crypto.createHmac('sha256', secreto).update(`${t}.${cuerpo}`).digest();
  const recibida = Buffer.from(s, 'hex');
  return recibida.length === esperada.length && crypto.timingSafeEqual(recibida, esperada);
}

async function ycloud(ruta, { method = 'GET', body } = {}) {
  const r = await fetch(`${YCLOUD}${ruta}`, {
    method,
    headers: { 'X-API-Key': process.env.YCLOUD_API_KEY, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(datos?.error?.message || datos?.message || `YCloud respondió ${r.status}`);
    e.codigo = datos?.error?.code || datos?.code;
    throw e;
  }
  return datos;
}

// El mismo mensaje de Meta, mandado por el proveedor que esté configurado. Devuelve { messages: [{ id }] }
async function mandar(payload) {
  if (proveedorWhatsapp() === 'ycloud') {
    const { messaging_product: _p, recipient_type: _r, to, ...resto } = payload;
    const r = await ycloud('/whatsapp/messages/sendDirectly', {
      method: 'POST',
      body: { from: numeroNegocio(), to: `+${String(to).replace(/\D/g, '')}`, ...resto },
    });
    return { messages: [{ id: r?.wamid || r?.id || null }] };
  }
  return graph(`/${process.env.WHATSAPP_PHONE_ID}/messages`, { method: 'POST', body: payload });
}

// Firma de Meta: X-Hub-Signature-256 = sha256=HMAC(cuerpo, app secret)
export function firmaMetaValida(cuerpo, firma) {
  const secreto = process.env.WHATSAPP_APP_SECRET;
  if (!secreto) return true; // sin secreto cargado no se puede validar (se recomienda cargarlo)
  if (!firma || !firma.startsWith('sha256=')) return false;
  const esperada = 'sha256=' + crypto.createHmac('sha256', secreto).update(cuerpo).digest('hex');
  const a = Buffer.from(esperada);
  const b = Buffer.from(firma);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function graph(ruta, { method = 'GET', body } = {}) {
  const r = await fetch(`${GRAPH}${ruta}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(datos?.error?.message || `WhatsApp respondió ${r.status}`);
    e.codigo = datos?.error?.code;
    throw e;
  }
  return datos;
}

const corto = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

// Arma el mensaje para la API a partir de lo que devuelve el bot: { texto, opciones?: [{ id, titulo, detalle? }], boton? }
export function armarMensaje(tel, m) {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to: tel };
  const ops = m.opciones || [];
  if (!ops.length) return { ...base, type: 'text', text: { body: corto(m.texto, 4096), preview_url: true } };
  if (ops.length <= 3 && ops.every((o) => o.titulo.length <= 20)) {
    return {
      ...base,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: corto(m.cuerpo || m.texto, 1024) },
        action: { buttons: ops.map((o) => ({ type: 'reply', reply: { id: o.id, title: o.titulo } })) },
      },
    };
  }
  return {
    ...base,
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: corto(m.cuerpo || m.texto, 1024) },
      action: {
        button: corto(m.boton || 'Ver opciones', 20),
        sections: [{ title: 'Opciones', rows: ops.slice(0, 10).map((o) => ({ id: o.id, title: corto(o.titulo, 24), ...(o.detalle || o.titulo.length > 24 ? { description: corto(o.detalle || o.titulo, 72) } : {}) })) }],
      },
    },
  };
}

export async function enviar(tel, m) {
  return mandar(armarMensaje(tel, m));
}

// Fuera de las 24 horas desde el último mensaje del cliente, WhatsApp solo deja mandar plantillas aprobadas
export async function enviarPlantilla(tel, texto) {
  const plano = String(texto).replace(/\s*\n\s*/g, ' · ').replace(/\s{4,}/g, '   ').slice(0, 1000);
  return mandar({
    messaging_product: 'whatsapp',
    to: tel,
    type: 'template',
    template: {
      name: process.env.WHATSAPP_PLANTILLA || 'talisto_aviso',
      language: { code: process.env.WHATSAPP_PLANTILLA_IDIOMA || 'es' },
      components: [{ type: 'body', parameters: [{ type: 'text', text: plano }] }],
    },
  });
}

export async function marcarLeido(idMensaje) {
  // Con YCloud (coexistencia) no se marca: así en el celular se siguen viendo los mensajes nuevos
  if (proveedorWhatsapp() === 'ycloud') return null;
  return graph(`/${process.env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    body: { messaging_product: 'whatsapp', status: 'read', message_id: idMensaje },
  }).catch(() => null);
}

// Baja una foto que mandó el cliente (máximo 8 MB). Recibe { id, link, tipo } (o el id solo)
export async function bajarMedia(media) {
  const max = 8 * 1024 * 1024;
  if (proveedorWhatsapp() === 'ycloud') {
    const link = typeof media === 'object' ? media?.link : null;
    if (!link || !/^https:\/\//.test(link)) throw new Error('La foto no trae link');
    const r = await fetch(link, { headers: { 'X-API-Key': process.env.YCLOUD_API_KEY }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('No se pudo bajar la foto');
    if (Number(r.headers.get('content-length') || 0) > max) throw new Error('La foto es muy grande');
    const datos = Buffer.from(await r.arrayBuffer());
    if (datos.length > max) throw new Error('La foto es muy grande');
    return { datos, tipo: media?.tipo || r.headers.get('content-type')?.split(';')[0] || 'image/jpeg' };
  }
  const idMedia = typeof media === 'object' ? media?.id : media;
  const info = await graph(`/${idMedia}`);
  if (Number(info.file_size || 0) > 8 * 1024 * 1024) throw new Error('La foto es muy grande');
  const r = await fetch(info.url, { headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('No se pudo bajar la foto');
  return { datos: Buffer.from(await r.arrayBuffer()), tipo: info.mime_type || 'image/jpeg' };
}

// Lo que mandó el cliente, en un formato simple para el bot
export function leerEntrante(m) {
  const e = { id: m.id, tel: m.from, tipo: m.type, texto: '', opcion: null, ubicacion: null, imagen: null };
  if (m.type === 'text') e.texto = m.text?.body || '';
  else if (m.type === 'interactive') {
    const r = m.interactive?.button_reply || m.interactive?.list_reply;
    e.opcion = r?.id || null;
    e.texto = r?.title || '';
  } else if (m.type === 'button') {
    e.texto = m.button?.text || '';
  } else if (m.type === 'location') {
    e.ubicacion = { lat: m.location?.latitude, lng: m.location?.longitude, nombre: m.location?.name || '', direccion: m.location?.address || '' };
  } else if (m.type === 'image' || (m.type === 'document' && /^image\//.test(m.document?.mime_type || ''))) {
    e.imagen = { id: (m.image || m.document)?.id, tipo: (m.image || m.document)?.mime_type, link: (m.image || m.document)?.link || null };
    e.texto = (m.image || m.document)?.caption || '';
  }
  return e;
}

// Un mensaje entrante de YCloud (whatsappInboundMessage) con la forma de los mensajes de Meta
export function deYCloud(x) {
  const num = (v) => (v === undefined || v === null || v === '' ? undefined : Number(v));
  const m = { id: x?.wamid || x?.id, from: String(x?.from || '').replace(/\D/g, ''), type: x?.type };
  for (const k of ['text', 'interactive', 'button', 'image', 'document', 'audio', 'video', 'sticker']) if (x?.[k]) m[k] = x[k];
  if (x?.location) m.location = { ...x.location, latitude: num(x.location.latitude), longitude: num(x.location.longitude) };
  return m;
}
