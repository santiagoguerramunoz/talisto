// Solo para el servidor: manda el informe del mantenimiento cuando se cierra el ticket (SQL 43).
// Sale desde la empresa, no desde el celular del operario:
//   · mail: con el de TaOK! (Resend, a nombre de la empresa) o con la casilla propia de la empresa (SMTP)
//   · WhatsApp: con el número propio de la empresa (YCloud) y una plantilla aprobada con documento
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { supabaseAdmin } from './servidor';
import { MARCA_POR_DEFECTO } from './marca';
import { crearPdfInforme, nombreArchivoInforme, resultadoItem } from './informePreventivo';

const BUCKET = 'preventivos'; // el mismo de lib/informePreventivo.js
export const CORREO_TAOK = process.env.CORREO_INFORMES || 'informes@ordenes.taok.uy';
const TZ = 'America/Montevideo';

// Error que no se arregla reintentando (contraseña mal, plantilla que no existe…)
class Definitivo extends Error {}

// ---------------------------------------------------------- claves ---
const llave = () => Buffer.from(crypto.hkdfSync('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY || '', 'taok', 'informe-claves', 32));

/** Cifra la clave junto con para qué es (servidor y usuario): si cambian, hay que volver a escribirla */
export function cifrarClave(clave, para) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', llave(), iv);
  c.setAAD(Buffer.from(para));
  return [iv, Buffer.concat([c.update(clave, 'utf8'), c.final()]), c.getAuthTag()].map((b) => b.toString('base64url')).join('.');
}
export function descifrarClave(texto, para) {
  try {
    const [iv, datos, tag] = String(texto || '').split('.').map((x) => Buffer.from(x, 'base64url'));
    const d = crypto.createDecipheriv('aes-256-gcm', llave(), iv);
    d.setAAD(Buffer.from(para));
    d.setAuthTag(tag);
    return Buffer.concat([d.update(datos), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}
export const paraSmtp = (c) => `smtp|${c.smtp_host}|${c.smtp_usuario}`;
export const PARA_WHATSAPP = 'whatsapp|ycloud';

// ------------------------------------------------------------- PDF ---
async function bajar(db, ruta) {
  const { data } = await db.storage.from(BUCKET).download(ruta);
  return data ? Buffer.from(await data.arrayBuffer()) : null;
}

/** El mismo PDF que arma la app, hecho en el servidor */
export async function armarPdf(db, inf, negocio) {
  const sharp = (await import('sharp')).default;
  const fotos = [];
  for (const f of inf.fotos || []) {
    const b = await bajar(db, f.ruta).catch(() => null);
    if (!b) continue;
    const chica = await sharp(b).rotate().resize(1100, 1100, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer().catch(() => null);
    if (chica) fotos.push({ bytes: new Uint8Array(chica), nota: f.nota, item: f.item, registro: f.registro });
  }
  const firma = inf.firma_ruta ? await bajar(db, inf.firma_ruta).catch(() => null) : null;
  let logo = null;
  if (/^https:\/\//.test(negocio.logo_url || '')) {
    const r = await fetch(negocio.logo_url, { signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (r?.ok) logo = new Uint8Array(await r.arrayBuffer());
  }
  const bytes = await crearPdfInforme({ inf, negocio, logo, fotos, firma: firma ? new Uint8Array(firma) : null });
  return { nombre: nombreArchivoInforme(inf), bytes: Buffer.from(bytes) };
}

// ------------------------------------------------------------ mail ---
const html = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unaLinea = (t) => String(t ?? '').replace(/[\r\n"<>]+/g, ' ').replace(/\s+/g, ' ').trim();
const dia = (iso) => (iso ? new Date(iso).toLocaleDateString('es-UY', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

function alertasDe(inf) {
  const partes = inf.equipos?.length ? inf.equipos : [inf];
  return partes.flatMap((e) =>
    (e.items || [])
      .map((it) => ({ it, r: resultadoItem(it, (e.respuestas || {})[it.id]) }))
      .filter((x) => x.r.estado === 'alerta')
      .map((x) => `${e.codigo ? `${e.codigo} · ` : ''}${x.it.titulo}: ${x.r.texto}`)
  );
}

export function textoMail({ inf, negocio, para, mensaje, portal }) {
  const empresa = negocio.nombre || negocio.razon_social || MARCA_POR_DEFECTO.nombre;
  const cliente = inf.cliente?.nombre || 'cliente';
  const alertas = alertasDe(inf);
  const link = portal ? `${MARCA_POR_DEFECTO.sitio}/c/${portal}` : '';
  const deCliente = para === 'cliente';
  const asunto = unaLinea(
    deCliente
      ? `Informe de mantenimiento del ${dia(inf.inicio)} · ${empresa}`
      : `Informe de ${cliente} · ${dia(inf.inicio)}${alertas.length ? ` · ${alertas.length} a atender` : ''}`
  );
  const parrafos = deCliente
    ? [`Hola ${cliente}:`, mensaje || `Te mandamos el informe del mantenimiento del ${dia(inf.inicio)}. Va adjunto en PDF, con los controles, las fotos y los materiales usados.`]
    : [
        `Se cerró el mantenimiento de ${cliente}. El informe va adjunto en PDF.`,
        [inf.numero ? `Ticket Nº ${String(inf.numero).padStart(4, '0')}` : '', dia(inf.inicio), inf.asignado ? `Lo hizo ${inf.asignado}` : '', inf.direccion].filter(Boolean).join(' · '),
        inf.firma_nombre ? `Firmó: ${inf.firma_nombre}` : inf.sin_firma_motivo ? `Sin firma: ${inf.sin_firma_motivo}` : '',
      ];
  const pie = [negocio.telefono, negocio.email].filter(Boolean).join(' · ');
  const p = parrafos.filter(Boolean);
  const texto = [
    ...p,
    alertas.length ? `Puntos a atender:\n${alertas.map((a) => `- ${a}`).join('\n')}` : '',
    deCliente && link ? `Ver el historial y las fotos: ${link}` : '',
    [empresa, pie].filter(Boolean).join('\n'),
  ].filter(Boolean).join('\n\n');
  const cuerpo = `<!doctype html><html lang="es"><body style="margin:0;background:#f3f6f9;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#1d2633">
<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #d9dfe6;border-radius:12px;padding:24px">
<p style="margin:0 0 16px;font-size:18px;font-weight:bold;color:#0b1730">${html(empresa)}</p>
${p.map((x) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.5">${html(x).replace(/\n/g, '<br>')}</p>`).join('\n')}
${alertas.length ? `<div style="margin:16px 0;padding:12px 14px;background:#fdecea;border-radius:8px;font-size:14px;line-height:1.5"><b style="color:#c0392b">Puntos a atender</b><br>${alertas.map(html).join('<br>')}</div>` : ''}
${deCliente && link ? `<p style="margin:16px 0"><a href="${html(link)}" style="display:inline-block;background:#176ba8;color:#fff;text-decoration:none;font-weight:bold;font-size:15px;padding:11px 18px;border-radius:8px">Ver el historial y las fotos</a></p>` : ''}
<p style="margin:20px 0 0;padding-top:14px;border-top:1px solid #d9dfe6;font-size:13px;color:#6b7684">${html(empresa)}${pie ? `<br>${html(pie)}` : ''}</p>
</div></body></html>`;
  return { asunto, texto, cuerpo, empresa: unaLinea(empresa) };
}

async function porTaok({ id, destino, mail, pdf, responder }) {
  if (!process.env.RESEND_API_KEY) throw new Definitivo('El mail de TaOK! todavía no está configurado en el servidor');
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': id },
    body: JSON.stringify({
      from: `"${mail.empresa}" <${CORREO_TAOK}>`, to: [destino], ...(responder ? { reply_to: responder } : {}),
      subject: mail.asunto, text: mail.texto, html: mail.cuerpo, attachments: [{ filename: pdf.nombre, content: pdf.bytes.toString('base64') }],
    }),
    signal: AbortSignal.timeout(30000),
  });
  if (r.ok) return;
  const d = await r.json().catch(() => ({}));
  const texto = `El servicio de mail respondió: ${d.message || r.status}`;
  if ([401, 403, 422].includes(r.status)) throw new Definitivo(texto);
  throw new Error(texto);
}

// La empresa escribe el servidor: que no sirva para hablar con direcciones internas
const interna = (ip) =>
  net.isIPv6(ip)
    ? !/^[23]/.test(ip)
    : /^(0|10|127)\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^(22[4-9]|2[3-5]\d)\./.test(ip);

async function porSmtp({ config, clave, destino, mail, pdf }) {
  const pass = descifrarClave(clave, paraSmtp(config));
  if (!pass) throw new Definitivo('Hay que volver a cargar la contraseña del mail en Programados > Informes');
  const dirs = await dns.lookup(config.smtp_host, { all: true }).catch(() => []);
  if (!dirs.length) throw new Error(`No se encontró el servidor de mail ${config.smtp_host}`);
  if (dirs.some((d) => interna(d.address))) throw new Definitivo('Ese servidor de mail no se puede usar');
  const { createTransport } = await import('nodemailer');
  const t = createTransport({
    host: dirs[0].address, port: config.smtp_puerto, secure: config.smtp_puerto === 465, requireTLS: true, tls: { servername: config.smtp_host },
    auth: { user: config.smtp_usuario, pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 30000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  try {
    await t.sendMail({
      from: { name: mail.empresa, address: config.smtp_de }, to: destino, subject: mail.asunto, text: mail.texto, html: mail.cuerpo,
      attachments: [{ filename: pdf.nombre, content: pdf.bytes, contentType: 'application/pdf' }],
    });
  } catch (e) {
    if (e.code === 'EAUTH')
      throw new Definitivo(
        /outlook|office365|hotmail|live\./i.test(config.smtp_host)
          ? 'Outlook no acepta usuario y contraseña desde otras apps. Usá el mail de TaOK! u otra casilla.'
          : 'El mail no aceptó el usuario o la contraseña. En Gmail hay que usar una contraseña de aplicación.'
      );
    if (e.code === 'EENVELOPE') throw new Definitivo(`El mail no aceptó el destino o el remitente: ${String(e.response || '').slice(0, 160)}`);
    throw new Error(`No se pudo conectar con el mail: ${String(e.message || e.code).slice(0, 160)}`);
  } finally {
    t.close();
  }
}

// -------------------------------------------------------- WhatsApp ---
async function porWhatsapp({ config, clave, destino, nombre, inf, negocio, link, archivo }) {
  const llaveApi = descifrarClave(clave, PARA_WHATSAPP);
  if (!llaveApi) throw new Definitivo('Hay que volver a cargar la clave de WhatsApp en Programados > Informes');
  const p = (t) => ({ type: 'text', text: unaLinea(t).slice(0, 200) || '-' });
  const r = await fetch('https://api.ycloud.com/v2/whatsapp/messages/sendDirectly', {
    method: 'POST',
    headers: { 'X-API-Key': llaveApi, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      from: config.wa_numero, to: destino, type: 'template',
      template: {
        name: config.wa_plantilla, language: { code: config.wa_idioma },
        components: [
          { type: 'header', parameters: [{ type: 'document', document: { link, filename: archivo } }] },
          { type: 'body', parameters: [p(nombre || negocio.nombre), p(inf.cliente?.nombre), p(dia(inf.inicio))] },
        ],
      },
    }),
    signal: AbortSignal.timeout(20000),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const texto = `WhatsApp respondió: ${d?.error?.message || d?.message || r.status}`;
    if (r.status >= 400 && r.status < 500 && r.status !== 429) throw new Definitivo(texto);
    throw new Error(texto);
  }
  if (d?.status === 'failed') throw new Definitivo(`WhatsApp no lo entregó: ${d?.errorMessage || d?.errorCode || 'sin detalle'}`);
}

async function linkDelPdf(db, carpeta, pdf) {
  const ruta = `${carpeta}/informe.pdf`;
  const { error } = await db.storage.from(BUCKET).upload(ruta, pdf.bytes, { contentType: 'application/pdf', upsert: true });
  if (error) throw new Error(`No se pudo guardar el PDF: ${error.message}`);
  const { data } = await db.storage.from(BUCKET).createSignedUrl(ruta, 3 * 86400);
  if (!data?.signedUrl) throw new Error('No se pudo preparar el PDF');
  return data.signedUrl;
}

// ------------------------------------------------------------ cola ---
/** Manda un informe ya armado por el canal que toque */
async function mandar(db, x, envio, pdf) {
  const { config, claves, inf, negocio } = x;
  if (envio.canal === 'whatsapp') {
    x.link ||= await linkDelPdf(db, `${x.cuenta}/${x.turno}`, pdf);
    return porWhatsapp({ config, clave: claves?.whatsapp, destino: envio.destino, nombre: envio.nombre, inf, negocio, link: x.link, archivo: pdf.nombre });
  }
  const mail = textoMail({ inf, negocio, para: envio.para, mensaje: config.mensaje, portal: x.portal });
  if (config.correo === 'propio') return porSmtp({ config, clave: claves?.smtp, destino: envio.destino, mail, pdf });
  if (config.correo === 'taok') {
    // la misma clave en los reintentos: no sale dos veces. Un reenvío a mano lleva otra.
    return porTaok({ id: `${envio.id}-${envio.vez || 1}`, destino: envio.destino, mail, pdf, responder: config.responder_a || negocio.email || null });
  }
  throw new Definitivo('El envío por mail está apagado');
}

/** Procesa la cola hasta vaciarla o quedarse sin tiempo. Devuelve cuántos salieron. */
export async function enviarInformes(maxMs = 40000) {
  const db = supabaseAdmin();
  const fin = Date.now() + maxMs;
  let enviados = 0;
  while (Date.now() < fin) {
    const { data: x, error } = await db.rpc('informe_tomar');
    if (error) throw new Error(error.message);
    if (!x) break;
    if (x.salteado) continue;
    let pdf = null;
    let fallo = null;
    try {
      pdf = await armarPdf(db, x.inf, x.negocio || {});
    } catch (e) {
      console.error('[informes] pdf', x.turno, e.message);
      fallo = 'No se pudo armar el PDF';
    }
    for (const envio of x.envios || []) {
      let r = { p_id: envio.id, p_error: fallo, p_definitivo: false };
      if (!fallo) {
        try {
          await mandar(db, { ...x, negocio: x.negocio || {} }, envio, pdf);
          enviados += 1;
        } catch (e) {
          console.error('[informes]', envio.canal, x.turno, e.message);
          r = { ...r, p_error: e.message, p_definitivo: e instanceof Definitivo };
        }
      }
      await db.rpc('informe_resultado', r);
    }
  }
  return enviados;
}

/** Mail o WhatsApp de prueba con un informe de ejemplo */
export async function enviarPrueba({ cuenta, config, claves, negocio, canal, destino, nombre }) {
  const db = supabaseAdmin();
  const inf = {
    estado: 'realizado', inicio: new Date().toISOString(), cerrado_en: new Date().toISOString(), nombre: 'Informe de prueba', asignado: 'Técnico de prueba',
    cliente: { nombre: 'Cliente de prueba' }, resolucion: 'Este es un informe de ejemplo para probar el envío automático.',
    items: [{ id: 'a', tipo: 'check', titulo: 'Control de ejemplo' }], respuestas: { a: { estado: 'ok' } }, fotos: [], materiales: [], sin_firma_motivo: 'es una prueba',
  };
  const pdf = await armarPdf(db, inf, negocio || {});
  await mandar(db, { cuenta, turno: 'prueba', config, claves, inf, negocio: negocio || {} }, { id: crypto.randomUUID(), canal, para: 'cliente', destino, nombre }, pdf);
}
