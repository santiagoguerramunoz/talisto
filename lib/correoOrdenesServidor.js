// Correo de órdenes: llega un mail a nombre@ordenes.taok.uy → la IA lo lee → tickets pendientes en la cuenta.
// Solo para el servidor. Las reglas (activo, tope, remitentes, repetidos) las controla la base: SQL 32.
import { pedirJsonGemini } from './gemini';
import { ESQUEMA_ORDEN, MAX_TEXTO, SISTEMA_ORDEN, empresaDeLaOrden, limpiarLectura, pedidoOrden } from './ordenesIA';
import { adjuntosRecibidos, bajarAdjunto, mailRecibido } from './resend';
import { pushSistema, supabaseAdmin } from './servidor';

const ZONA = 'America/Montevideo';
const TIPOS = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const MAX_ADJUNTOS = 5;
const MAX_ARCHIVO = 8_000_000; // bytes
const MAX_TOTAL = 12_000_000; // lo que se le manda a la IA de una vez
const FIRMA_CHICA = 30_000; // imágenes pegadas en el mail más chicas que esto: logos y firmas
const MAX_UBICAR = 15;
const TIEMPO_UBICAR_MS = 200_000; // pasado este tiempo desde que llegó, los tickets se cargan sin punto en el mapa

const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Direcciones del mail que son del correo de órdenes → lo que va antes de la @ (sin "+algo") */
export function aliasDelMail(d, dominio) {
  const sufijo = `@${String(dominio || '').toLowerCase()}`;
  const todas = [...(d?.to || []), ...(d?.cc || []), ...(d?.bcc || []), ...(d?.received_for || [])];
  const alias = todas
    .map((t) => {
      const m = /<([^<>\s]+@[^<>\s]+)>/.exec(String(t));
      return (m ? m[1] : String(t)).trim().toLowerCase();
    })
    .filter((e) => e.endsWith(sufijo))
    .map((e) => e.slice(0, -sufijo.length).split('+')[0])
    .filter((a) => /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(a));
  return [...new Set(alias)].slice(0, 5);
}

function htmlATexto(html) {
  return String(html || '')
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d|table)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' · ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)));
}

function textoDelMail(mail) {
  const cuerpo = (mail?.text && String(mail.text).trim() ? String(mail.text) : htmlATexto(mail?.html))
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
  return cuerpo.slice(0, MAX_TEXTO - 400);
}

// El mail y sus adjuntos (PDF y fotos), una sola vez aunque vaya a varias cuentas
async function leerContenido(id) {
  const [mail, adjuntos] = await Promise.all([mailRecibido(id), adjuntosRecibidos(id)]);
  const archivos = [];
  const omitidos = [];
  let total = 0;
  for (const a of adjuntos) {
    const tipo = String(a?.content_type || '').toLowerCase().split(';')[0].trim();
    if (!TIPOS.includes(tipo)) continue;
    if (tipo.startsWith('image/') && a.content_disposition === 'inline' && Number(a.size) < FIRMA_CHICA) continue;
    if (archivos.length >= MAX_ADJUNTOS || total >= MAX_TOTAL) {
      omitidos.push(a.filename || 'adjunto');
      continue;
    }
    const datos = await bajarAdjunto(a, Math.min(MAX_ARCHIVO, MAX_TOTAL - total));
    if (!datos) {
      omitidos.push(a.filename || 'adjunto');
      continue;
    }
    total += Math.ceil((datos.length * 3) / 4);
    archivos.push({ tipo, datos });
  }
  return { texto: textoDelMail(mail), archivos, omitidos };
}

// Un punto en el mapa solo si encontró la puerta (igual que al cargar la orden a mano)
async function buscarPunto(direccion) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=uy&limit=1&accept-language=es&q=${encodeURIComponent(direccion)}`;
  try {
    const r = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'TaOK/1.0 (+https://www.taok.uy)' },
      signal: AbortSignal.timeout(6000),
    });
    const datos = await r.json();
    const x = Array.isArray(datos) ? datos[0] : null;
    return x?.address?.house_number ? { lat: Number(x.lat), lng: Number(x.lon) } : null;
  } catch {
    return null;
  }
}

// De qué cliente B2B es cada orden: quien la manda, si no el nombre que leyó la IA, si no el por defecto, si no el único
function empresaDe(orden, r) {
  const empresas = r.empresas || [];
  const porId = (id) => (id ? empresas.find((e) => e.id === id) : null);
  return (
    porId(r.empresa_remitente) ||
    empresaDeLaOrden(orden.empresa, empresas) ||
    porId(r.empresa_defecto) ||
    (empresas.length === 1 ? empresas[0] : null)
  );
}

async function terminar(db, mail, estado, detalle) {
  await db.rpc('correo_ordenes_terminar', { p_mail: mail, p_estado: estado, p_detalle: String(detalle || '').slice(0, 300) });
}

// Lee el mail con la IA y carga los tickets en la cuenta que lo recibió (r: respuesta de correo_ordenes_recibir)
async function cargarEnCuenta(db, r, contenido, inicio) {
  const { texto, archivos, omitidos } = contenido;
  if (!archivos.length && texto.length < 15) {
    return terminar(db, r.mail, 'sin_ordenes', 'El mail no traía la orden: ni un PDF o foto, ni texto');
  }
  const ahora = new Date();
  const lectura = limpiarLectura(
    await pedirJsonGemini({
      archivos,
      pedido: pedidoOrden({
        hoy: ahora.toLocaleDateString('en-CA', { timeZone: ZONA }),
        diaSemana: ahora.toLocaleDateString('es-UY', { weekday: 'long', timeZone: ZONA }),
        empresas: (r.empresas || []).map((e) => e.nombre),
        texto,
      }),
      sistema: SISTEMA_ORDEN,
      esquema: ESQUEMA_ORDEN,
      etiqueta: 'correo-ordenes',
    }),
    archivos.length ? '' : texto
  );
  if (!lectura.legible) {
    const sinLeer = omitidos.length ? ` (no se leyeron: ${omitidos.join(', ')})` : '';
    return terminar(db, r.mail, 'sin_ordenes', `No encontramos una orden de trabajo en el mail${sinLeer}`);
  }

  const filas = [];
  let ubicadas = 0;
  for (const o of lectura.ordenes) {
    const empresa = empresaDe(o, r);
    const notas = [o.nota, o.fecha ? '' : 'La orden no traía fecha: quedó para el día que llegó'].filter(Boolean);
    let punto = null;
    if (o.direccion && ubicadas < MAX_UBICAR && Date.now() - inicio < TIEMPO_UBICAR_MS) {
      if (ubicadas > 0) await espera(1100); // Nominatim pide un pedido por segundo
      punto = await buscarPunto(o.direccion);
      ubicadas += 1;
    }
    filas.push({
      empresa_id: empresa?.id || null,
      numero_ticket: o.numero_orden,
      numero_cliente: o.numero_cliente,
      codigo_bykom: o.codigo_bykom,
      cliente_final: o.cliente,
      telefono: o.telefono,
      fecha: o.fecha,
      hora_inicio: o.hora_inicio,
      hora_fin: o.hora_fin,
      direccion: o.direccion,
      referencia: o.referencia,
      pedido: [o.detalle, ...notas.map((n) => `⚠ ${n}`)].filter(Boolean).join('\n'),
      ...(punto || {}),
    });
  }
  const { error } = await db.rpc('correo_ordenes_cargar', { p_mail: r.mail, p_ordenes: filas });
  if (error) throw new Error(error.message);
  return null;
}

/**
 * Anota el mail en cada cuenta a la que va. Rápido: se hace antes de contestarle a Resend,
 * así si la base falla Resend lo vuelve a mandar. Devuelve las cuentas donde hay que leerlo.
 */
export async function anotarMail(d) {
  const db = supabaseAdmin();
  const { data: cfg, error: e1 } = await db.from('configuracion').select('correo_ordenes_dominio').eq('id', 1).maybeSingle();
  if (e1) throw new Error(e1.message);
  const alias = aliasDelMail(d, cfg?.correo_ordenes_dominio || 'ordenes.taok.uy');
  const paraLeer = [];
  let rechazados = 0;
  for (const a of alias) {
    const { data: r, error } = await db.rpc('correo_ordenes_recibir', {
      p_alias: a,
      p_proveedor_id: String(d.email_id),
      p_de: String(d.from || '').slice(0, 300),
      p_asunto: String(d.subject || '').slice(0, 300),
    });
    if (error) throw new Error(error.message);
    if (r?.estado === 'ok') paraLeer.push(r);
    else if (r?.estado === 'rechazado') rechazados += 1;
  }
  if (rechazados) await pushSistema().catch(() => 0);
  return paraLeer;
}

/** Lee el mail una vez y carga los tickets en cada cuenta (corre después de contestarle a Resend) */
export async function leerYCargar(d, cuentas, inicio = Date.now()) {
  if (!cuentas.length) return;
  const db = supabaseAdmin();
  let contenido = null;
  for (const r of cuentas) {
    try {
      contenido ??= await leerContenido(d.email_id);
      await cargarEnCuenta(db, r, contenido, inicio);
    } catch (e) {
      console.error('Correo de órdenes', d.email_id, r.mail, e.message);
      await terminar(db, r.mail, 'error', e.message || 'No se pudo leer el mail').catch(() => {});
    }
  }
  await pushSistema().catch(() => 0);
}
