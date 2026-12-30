// Mantenimiento programado (SQL 37): fotos de evidencia, firma del cliente e informe PDF para mandarle al cliente.
import { supabase } from './supabase';
import { comprimirImagen } from './imagenes';
import { bajarLogo } from './remitoPdf';
import { marcaActual, pieMarca } from './marca';
import { alerta, aNumero, numeroTexto, respondido, textoRango } from './preventivos';

export const BUCKET_PREVENTIVOS = 'preventivos';
export const AVISO_SQL_37 = 'Falta activar fotos, firma e informes del mantenimiento programado: corré en Supabase el archivo 37_preventivo_informe.sql.';
export const faltaSql37 = (e) =>
  !!e && (e.code === 'PGRST202' || e.code === '42883' || e.code === '42703' || /informe_preventivo|agregar_foto_preventivo|firmar_preventivo|historial_preventivo/.test(e.message || ''));

const azar = () => Math.random().toString(36).slice(2, 8);
const carpeta = (cuenta, turno) => `${cuenta}/${turno}`;

// Resolución de evidencia: se ve bien en el celular y en el PDF, y ocupa unas 5 veces menos que una foto común
const FOTO_LADO = 1280;
const FOTO_CALIDAD = 0.7;

/** Sube una foto (achicada) y la agrega a la planilla. Devuelve la foto guardada. */
export async function subirFotoPreventivo({ cuenta, turnoId, archivo, item = null, nota = null, registro = null }) {
  const blob = await comprimirImagen(archivo, FOTO_LADO, FOTO_CALIDAD);
  const tipo = blob.type === 'image/png' || blob.type === 'image/webp' ? blob.type : 'image/jpeg';
  const ext = tipo === 'image/png' ? 'png' : tipo === 'image/webp' ? 'webp' : 'jpg';
  const ruta = `${carpeta(cuenta, turnoId)}/foto-${Date.now()}-${azar()}.${ext}`;
  const { error: errSubir } = await supabase.storage.from(BUCKET_PREVENTIVOS).upload(ruta, blob, { contentType: tipo, upsert: false });
  if (errSubir) throw errSubir;
  // p_registro (SQL 38): la foto es de un equipo del ticket. Sin equipo no se manda, así anda con la versión anterior.
  const params = { p_turno: turnoId, p_ruta: ruta, p_item: item, p_nota: nota };
  if (registro) params.p_registro = registro;
  const { data, error } = await supabase.rpc('agregar_foto_preventivo', params);
  if (error) {
    await supabase.storage.from(BUCKET_PREVENTIVOS).remove([ruta]);
    throw error;
  }
  return data;
}

/** Saca la foto de la planilla y borra el archivo */
export async function quitarFotoPreventivo(turnoId, fotoId) {
  const { data: ruta, error } = await supabase.rpc('quitar_foto_preventivo', { p_turno: turnoId, p_foto: fotoId });
  if (error) throw error;
  if (ruta) await supabase.storage.from(BUCKET_PREVENTIVOS).remove([ruta]);
  return ruta;
}

/** Guarda la firma (PNG) con la aclaración; borra la firma anterior si había */
export async function guardarFirmaPreventivo({ cuenta, turnoId, png, nombre, documento, anterior }) {
  const ruta = `${carpeta(cuenta, turnoId)}/firma-${Date.now()}-${azar()}.png`;
  const { error: errSubir } = await supabase.storage.from(BUCKET_PREVENTIVOS).upload(ruta, png, { contentType: 'image/png', upsert: false });
  if (errSubir) throw errSubir;
  const { data, error } = await supabase.rpc('firmar_preventivo', { p_turno: turnoId, p_ruta: ruta, p_nombre: nombre, p_documento: documento || null });
  if (error) {
    await supabase.storage.from(BUCKET_PREVENTIVOS).remove([ruta]);
    throw error;
  }
  if (anterior && anterior !== ruta) await supabase.storage.from(BUCKET_PREVENTIVOS).remove([anterior]);
  return { ...data, firma_ruta: ruta };
}

/** El cliente no firmó: queda el motivo (y se borra la firma anterior si había) */
export async function sinFirmaPreventivo({ turnoId, motivo, anterior }) {
  const { data, error } = await supabase.rpc('sin_firma_preventivo', { p_turno: turnoId, p_motivo: motivo });
  if (error) throw error;
  if (anterior) await supabase.storage.from(BUCKET_PREVENTIVOS).remove([anterior]);
  return data;
}

/** { ruta: url } con links temporales (1 hora) para mostrar las fotos */
export async function urlsFirmadas(rutas) {
  const lista = [...new Set((rutas || []).filter(Boolean))];
  if (!lista.length) return {};
  const { data, error } = await supabase.storage.from(BUCKET_PREVENTIVOS).createSignedUrls(lista, 3600);
  if (error) return {};
  const mapa = {};
  (data || []).forEach((x) => {
    if (x?.signedUrl && x.path) mapa[x.path] = x.signedUrl;
  });
  return mapa;
}

// ------------------------------------------------------------ TEXTOS ---
export const numeroTicket = (n) => (n ? String(n).padStart(4, '0') : '');

/** Resultado de un control para el informe y el Excel: { texto, estado: 'ok'|'alerta'|'na'|'falta' } */
export function resultadoItem(it, r) {
  if (!respondido(it, r)) return { texto: '—', estado: 'falta' };
  if (r.estado === 'na') return { texto: 'No aplica', estado: 'na' };
  const mal = alerta(it, r);
  if (it.tipo === 'check') return { texto: r.estado === 'ok' ? 'OK' : 'Falla', estado: mal ? 'alerta' : 'ok' };
  if (it.tipo === 'numero') return { texto: `${numeroTexto(aNumero(r.valor))}${it.unidad ? ` ${it.unidad}` : ''}`, estado: mal ? 'alerta' : 'ok' };
  return { texto: String(r.valor ?? ''), estado: 'ok' };
}

export const textoCantidad = (m) => (m.cantidad === null || m.cantidad === undefined || m.cantidad === '' ? '' : `${numeroTexto(m.cantidad)}${m.unidad ? ` ${m.unidad}` : ''}`);

// la hora de Uruguay también cuando el PDF se arma en el servidor
const ZONA = { timeZone: 'America/Montevideo' };
const fechaHora = (iso) =>
  iso ? new Date(iso).toLocaleString('es-UY', { ...ZONA, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const fechaCorta = (iso) => (iso ? new Date(iso).toLocaleDateString('es-UY', { ...ZONA, day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

export function nombreArchivoInforme(inf) {
  const cliente = String(inf?.cliente?.nombre || 'cliente')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const fecha = inf?.inicio ? new Date(inf.inicio).toLocaleDateString('sv-SE', ZONA) : 'sin-fecha';
  const equipo = inf?.solo_equipo && inf.equipos?.[0]?.codigo ? `-${String(inf.equipos[0].codigo).replace(/[^A-Za-z0-9-]+/g, '')}` : '';
  return `Mantenimiento-${cliente || 'cliente'}${equipo}-${fecha}${inf?.numero ? `-N${numeroTicket(inf.numero)}` : ''}.pdf`;
}

// --------------------------------------------------------------- PDF ---
const A4 = [595.28, 841.89];
const M = 42;
const hex = (rgb, h) => {
  const n = parseInt(h.replace('#', ''), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};
const esPng = (b) => b && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
const esJpg = (b) => b && b[0] === 0xff && b[1] === 0xd8;

/**
 * inf: informe_preventivo · negocio: negocio_para_documentos · logo, firma: bytes
 * fotos: [{ bytes, nota, item }] (ya bajadas)
 */
export async function crearPdfInforme({ inf, negocio = {}, logo, fotos = [], firma }) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const cursiva = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const C = {
    navy: hex(rgb, '#0b1730'),
    naranja: hex(rgb, '#ec8328'),
    texto: hex(rgb, '#1d2633'),
    gris: hex(rgb, '#6b7684'),
    linea: hex(rgb, '#d9dfe6'),
    fondo: hex(rgb, '#f3f6f9'),
    rojo: hex(rgb, '#c0392b'),
    rojoFondo: hex(rgb, '#fdecea'),
    ambar: hex(rgb, '#b7791f'),
    verde: hex(rgb, '#1f8a5b'),
    blanco: rgb(1, 1, 1),
  };

  const cache = new Map();
  const limpiar = (t, font = normal) =>
    Array.from(String(t ?? '').replace(/\t/g, ' ').replace(/\r/g, '').replace(/→/g, '>'))
      .map((ch) => {
        if (ch === '\n') return ch;
        const k = `${font === negrita ? 'b' : font === cursiva ? 'i' : 'n'}${ch}`;
        if (!cache.has(k)) {
          try {
            font.widthOfTextAtSize(ch, 10);
            cache.set(k, ch);
          } catch {
            cache.set(
              k,
              ch === '–' || ch === '—' ? '-' : ch === '“' || ch === '”' ? '"' : ch === '×' ? 'x' : ch === '²' ? '2' : ch === '³' ? '3' : ch === '✓' ? 'OK' : ch === '✗' ? 'X' : ''
            );
          }
        }
        return cache.get(k);
      })
      .join('');
  const ancho = (t, f, s) => f.widthOfTextAtSize(t, s);
  function partir(t, font, size, max) {
    const lineas = [];
    limpiar(t, font)
      .split('\n')
      .forEach((par) => {
        let actual = '';
        par.split(/\s+/).forEach((pal) => {
          if (!pal) return;
          let p = pal;
          while (ancho(p, font, size) > max) {
            let i = p.length;
            while (i > 1 && ancho(p.slice(0, i), font, size) > max) i -= 1;
            if (actual) {
              lineas.push(actual);
              actual = '';
            }
            lineas.push(p.slice(0, i));
            p = p.slice(i);
          }
          const prueba = actual ? `${actual} ${p}` : p;
          if (ancho(prueba, font, size) > max && actual) {
            lineas.push(actual);
            actual = p;
          } else actual = prueba;
        });
        lineas.push(actual);
      });
    while (lineas.length > 1 && lineas[lineas.length - 1] === '') lineas.pop();
    return lineas.length ? lineas : [''];
  }

  const [W, H] = A4;
  const ANCHO = W - 2 * M;
  const PIE = M + 24;
  let page = pdf.addPage(A4);
  const paginas = [page];
  let y = H - M;
  const texto = (t, x, yy, { font = normal, size = 10, color = C.texto, derecha = false } = {}) => {
    const l = limpiar(t, font);
    page.drawText(l, { x: derecha ? x - ancho(l, font, size) : x, y: yy, size, font, color });
  };
  const nuevaPagina = () => {
    page = pdf.addPage(A4);
    paginas.push(page);
    y = H - M;
  };
  const lugar = (alto) => {
    if (y - alto < PIE) nuevaPagina();
  };
  const tituloSeccion = (t, extra = 0) => {
    lugar(34 + extra);
    y -= 8;
    texto(t.toUpperCase(), M, y - 10, { font: negrita, size: 10, color: C.navy });
    page.drawRectangle({ x: M, y: y - 16, width: 28, height: 2, color: C.naranja });
    y -= 26;
  };

  // Encabezado: logo y datos del negocio
  let altoLogo = 0;
  if (logo && (esPng(logo) || esJpg(logo))) {
    try {
      const img = esPng(logo) ? await pdf.embedPng(logo) : await pdf.embedJpg(logo);
      const e = Math.min(150 / img.width, 64 / img.height, 1);
      page.drawImage(img, { x: M, y: y - img.height * e, width: img.width * e, height: img.height * e });
      altoLogo = img.height * e;
    } catch {
      altoLogo = 0;
    }
  }
  const datosNegocio = [negocio.razon_social, negocio.rut ? `RUT ${negocio.rut}` : '', negocio.telefono, negocio.email, negocio.direccion].filter(Boolean);
  let yn = y - 12;
  texto(negocio.nombre || '', W - M, yn, { font: negrita, size: 13, color: C.navy, derecha: true });
  datosNegocio.forEach((l) => {
    yn -= 12;
    texto(l, W - M, yn, { size: 9, color: C.gris, derecha: true });
  });
  y = Math.min(y - altoLogo, yn) - 16;
  page.drawRectangle({ x: M, y, width: ANCHO, height: 1, color: C.linea });
  page.drawRectangle({ x: M, y: y - 0.5, width: 60, height: 2.5, color: C.naranja });
  y -= 30;

  const num = inf.numero ? `Ticket Nº ${numeroTicket(inf.numero)}` : '';
  texto('INFORME DE MANTENIMIENTO', M, y, { font: negrita, size: 18, color: C.navy });
  texto(inf.nombre || 'Mantenimiento programado', M, y - 16, { size: 10.5, color: C.gris });
  if (num) texto(num, W - M, y + 2, { font: negrita, size: 12, color: C.navy, derecha: true });
  texto(`Fecha: ${fechaCorta(inf.inicio)}`, W - M, y - 12, { size: 9, color: C.gris, derecha: true });
  y -= 34;

  const cerrado = inf.estado === 'realizado';
  if (!cerrado) {
    const t = inf.estado === 'cancelado' ? 'TICKET CANCELADO' : 'BORRADOR: el mantenimiento todavía no se cerró';
    page.drawRectangle({ x: M, y: y - 8, width: ANCHO, height: 24, borderColor: C.ambar, borderWidth: 1.2, color: C.blanco });
    texto(t, M + 10, y, { font: negrita, size: 10.5, color: C.ambar });
    y -= 34;
  }

  // Cliente y visita
  const mitad = (ANCHO - 12) / 2;
  const caja = (titulo, principal, lineas, x) => {
    const filas = lineas.filter(Boolean).flatMap((l) => partir(l, normal, 8.5, mitad - 24).slice(0, 2)).slice(0, 4);
    return { titulo, principal, filas, x, alto: 36 + filas.length * 11 };
  };
  const cli = inf.cliente || {};
  const cajas = [
    caja('CLIENTE', cli.nombre || '-', [inf.direccion, [cli.telefono, cli.email].filter(Boolean).join(' · ')], M),
    caja(
      'VISITA',
      fechaHora(inf.inicio) || '-',
      [inf.asignado ? `Técnico: ${inf.asignado}` : '', cerrado && inf.cerrado_en ? `Cerrado: ${fechaHora(inf.cerrado_en)}` : '', inf.titulo && inf.titulo !== inf.nombre ? inf.titulo : ''],
      M + mitad + 12
    ),
  ];
  const altoCajas = Math.max(...cajas.map((c) => c.alto));
  cajas.forEach((c) => {
    page.drawRectangle({ x: c.x, y: y - altoCajas, width: mitad, height: altoCajas, color: C.fondo });
    texto(c.titulo, c.x + 12, y - 14, { font: negrita, size: 7.5, color: C.gris });
    texto(partir(c.principal, negrita, 11, mitad - 24)[0], c.x + 12, y - 29, { font: negrita, size: 11, color: C.navy });
    c.filas.forEach((l, i) => texto(l, c.x + 12, y - 43 - i * 11, { size: 8.5, color: C.gris }));
  });
  y -= altoCajas + 16;

  // Secciones: una por equipo (SQL 38) o la planilla única de antes
  const secciones = (inf.equipos || []).length
    ? inf.equipos.map((e) => ({
        reg: e.id,
        codigo: e.codigo,
        titulo: `${e.codigo} · ${e.equipo}`,
        sub: [e.tipo, e.ubicacion, [e.marca, e.modelo].filter(Boolean).join(' '), e.serie ? `Serie ${e.serie}` : '', `Planilla: ${e.nombre}`].filter(Boolean).join(' · '),
        items: e.items || [],
        resp: e.respuestas || {},
        obs: e.observaciones,
      }))
    : [{ reg: null, codigo: '', titulo: null, sub: '', items: inf.items || [], resp: inf.respuestas || {}, obs: null }];
  secciones.forEach((sc) => {
    sc.resultados = sc.items.map((it) => resultadoItem(it, sc.resp[it.id]));
  });
  const todos = secciones.flatMap((sc) => sc.resultados);
  const cuenta = (e) => todos.filter((r) => r.estado === e).length;
  const chips = [
    secciones.length > 1 ? { t: `${secciones.length} equipos`, c: C.navy } : null,
    { t: `${todos.length} controles`, c: C.navy },
    { t: `${cuenta('ok')} OK`, c: C.verde },
    cuenta('alerta') ? { t: `${cuenta('alerta')} con alerta`, c: C.rojo } : null,
    cuenta('na') ? { t: `${cuenta('na')} no aplica`, c: C.gris } : null,
    cuenta('falta') ? { t: `${cuenta('falta')} sin cargar`, c: C.ambar } : null,
  ].filter(Boolean);
  let xc = M;
  chips.forEach((ch) => {
    const l = limpiar(ch.t, negrita);
    const w = ancho(l, negrita, 9) + 16;
    page.drawRectangle({ x: xc, y: y - 6, width: w, height: 18, borderColor: ch.c, borderWidth: 0.8, color: C.blanco });
    texto(l, xc + 8, y, { font: negrita, size: 9, color: ch.c });
    xc += w + 6;
  });
  y -= 22;

  // Controles
  const fotosPorItem = {};
  fotos.forEach((f) => {
    if (f.item) fotosPorItem[`${f.registro || ''}|${f.item}`] = (fotosPorItem[`${f.registro || ''}|${f.item}`] || 0) + 1;
  });
  tituloSeccion('Controles realizados', 40);
  const col = { n: M + 8, ctrl: M + 26, res: W - M - 190, ref: W - M - 100, est: W - M - 8 };
  const anchoCtrl = col.res - col.ctrl - 10;
  const encabezado = () => {
    page.drawRectangle({ x: M, y: y - 20, width: ANCHO, height: 20, color: C.navy });
    texto('#', col.n, y - 13.5, { font: negrita, size: 8.5, color: C.blanco });
    texto('Control', col.ctrl, y - 13.5, { font: negrita, size: 8.5, color: C.blanco });
    texto('Resultado', col.res, y - 13.5, { font: negrita, size: 8.5, color: C.blanco });
    texto('Referencia', col.ref, y - 13.5, { font: negrita, size: 8.5, color: C.blanco });
    texto('Estado', col.est, y - 13.5, { font: negrita, size: 8.5, color: C.blanco, derecha: true });
    y -= 20;
  };
  secciones.forEach((sc, nsc) => {
    if (sc.titulo) {
      const subs = sc.sub ? partir(sc.sub, normal, 8.5, ANCHO - 16).slice(0, 2) : [];
      lugar(30 + subs.length * 11 + 60);
      y -= nsc > 0 ? 8 : 4;
      page.drawRectangle({ x: M, y: y - 4, width: 3, height: 16 + subs.length * 11, color: C.naranja });
      texto(sc.titulo, M + 10, y - 9, { font: negrita, size: 11.5, color: C.navy });
      subs.forEach((l, j) => texto(l, M + 10, y - 22 - j * 11, { size: 8.5, color: C.gris }));
      y -= 30 + subs.length * 11;
    }
    if (!sc.items.length) {
      texto('Sin planilla de control.', M + 10, y - 4, { size: 9.5, color: C.gris });
      y -= 18;
      return;
    }
    encabezado();
    sc.items.forEach((it, k) => {
      const r = sc.resp[it.id];
      const res = sc.resultados[k];
      const nf = fotosPorItem[`${sc.reg || ''}|${it.id}`] || 0;
      const lineas = partir(it.titulo, normal, 9.5, anchoCtrl);
      const detalle = [r?.detalle, nf ? `(${nf} foto${nf === 1 ? '' : 's'} al final)` : ''].filter(Boolean).join(' ');
      const lineasDet = detalle ? partir(detalle, cursiva, 8.5, col.est - col.ctrl - 8) : [];
      const lineasRes = partir(res.texto, negrita, 9.5, col.ref - col.res - 8).slice(0, 3);
      const alto = Math.max(lineas.length, lineasRes.length) * 12 + lineasDet.length * 11 + 10;
      if (y - alto < PIE) {
        nuevaPagina();
        encabezado();
      }
      const fondo = res.estado === 'alerta' ? C.rojoFondo : k % 2 === 1 ? C.fondo : null;
      if (fondo) page.drawRectangle({ x: M, y: y - alto, width: ANCHO, height: alto, color: fondo });
      texto(String(k + 1), col.n, y - 14, { size: 8.5, color: C.gris });
      lineas.forEach((l, j) => texto(l, col.ctrl, y - 14 - j * 12, { size: 9.5 }));
      const colorRes = res.estado === 'alerta' ? C.rojo : res.estado === 'falta' || res.estado === 'na' ? C.gris : C.texto;
      lineasRes.forEach((l, j) => texto(l, col.res, y - 14 - j * 12, { font: negrita, size: 9.5, color: colorRes }));
      texto(it.tipo === 'numero' ? textoRango(it) || '-' : '-', col.ref, y - 14, { size: 8.5, color: C.gris });
      const est = { ok: ['OK', C.verde], alerta: ['ALERTA', C.rojo], na: ['N/A', C.gris], falta: ['Sin cargar', C.ambar] }[res.estado];
      texto(est[0], col.est, y - 14, { font: negrita, size: 8.5, color: est[1], derecha: true });
      const yDet = y - 14 - Math.max(lineas.length, lineasRes.length) * 12;
      lineasDet.forEach((l, j) => texto(l, col.ctrl, yDet - j * 11 + 1, { font: cursiva, size: 8.5, color: C.gris }));
      y -= alto;
    });
    page.drawRectangle({ x: M, y, width: ANCHO, height: 0.8, color: C.linea });
    y -= 10;
  });

  // Materiales
  const materiales = [
    ...(inf.materiales || []).map((m) => ({ item: m.item, cant: textoCantidad(m), origen: '' })),
    ...(inf.stock_usado || []).map((m) => ({ item: m.item, cant: textoCantidad(m), origen: m.codigo ? `Stock · ${m.codigo}` : 'Stock' })),
  ];
  // en el informe de un solo equipo los materiales (que son de la visita) no van
  const conMateriales = !(inf.solo_equipo && !materiales.length);
  if (conMateriales) tituloSeccion('Materiales y productos utilizados', 30);
  if (!conMateriales) {
    // nada
  } else if (!materiales.length) {
    texto('No se registraron materiales en este mantenimiento.', M, y - 4, { size: 9.5, color: C.gris });
    y -= 18;
  } else {
    const colM = { item: M + 8, origen: W - M - 200, cant: W - M - 8 };
    const encM = () => {
      page.drawRectangle({ x: M, y: y - 20, width: ANCHO, height: 20, color: C.navy });
      texto('Material / producto', colM.item, y - 13.5, { font: negrita, size: 8.5, color: C.blanco });
      texto('Cantidad', colM.cant, y - 13.5, { font: negrita, size: 8.5, color: C.blanco, derecha: true });
      y -= 20;
    };
    encM();
    materiales.forEach((m, k) => {
      const lineas = partir(m.item, normal, 9.5, colM.origen - colM.item - 10);
      const alto = lineas.length * 12 + 8;
      if (y - alto < PIE) {
        nuevaPagina();
        encM();
      }
      if (k % 2 === 1) page.drawRectangle({ x: M, y: y - alto, width: ANCHO, height: alto, color: C.fondo });
      lineas.forEach((l, j) => texto(l, colM.item, y - 13 - j * 12, { size: 9.5 }));
      if (m.origen) texto(m.origen, colM.origen, y - 13, { size: 8, color: C.gris });
      texto(m.cant || '-', colM.cant, y - 13, { font: negrita, size: 9.5, derecha: true });
      y -= alto;
    });
    page.drawRectangle({ x: M, y, width: ANCHO, height: 0.8, color: C.linea });
    y -= 10;
  }

  // Detalle técnico
  const bloques = [
    inf.resolucion ? ['Trabajo realizado', inf.resolucion] : null,
    ...secciones.filter((sc) => sc.obs).map((sc) => [`Observaciones ${sc.codigo}`, sc.obs]),
    inf.observaciones && !inf.solo_equipo ? [secciones.length > 1 || secciones[0].titulo ? 'Observaciones generales' : 'Observaciones', inf.observaciones] : null,
  ].filter(Boolean);
  const alertas = secciones.flatMap((sc) =>
    sc.items.filter((it, k) => sc.resultados[k].estado === 'alerta').map((it) => ({ it, r: sc.resp[it.id], codigo: sc.titulo ? sc.codigo : '' }))
  );
  if (bloques.length || alertas.length) {
    tituloSeccion('Detalle técnico', 30);
    if (alertas.length) {
      const txt = `Puntos a atender: ${alertas
        .map(({ it, r, codigo }) => `${codigo ? `${codigo} ` : ''}${it.titulo} (${resultadoItem(it, r).texto}${it.tipo === 'numero' && textoRango(it) ? `; correcto ${textoRango(it)}` : ''})`)
        .join('; ')}.`;
      const lineas = partir(txt, negrita, 9.5, ANCHO - 20);
      lugar(lineas.length * 12 + 14);
      page.drawRectangle({ x: M, y: y - lineas.length * 12 - 8, width: 3, height: lineas.length * 12 + 6, color: C.rojo });
      lineas.forEach((l, j) => texto(l, M + 12, y - 10 - j * 12, { font: negrita, size: 9.5, color: C.rojo }));
      y -= lineas.length * 12 + 16;
    }
    bloques.forEach(([titulo, cuerpo]) => {
      lugar(30);
      texto(titulo, M, y - 4, { font: negrita, size: 9.5, color: C.navy });
      y -= 18;
      partir(cuerpo, normal, 9.5, ANCHO).forEach((l) => {
        lugar(14);
        texto(l, M, y - 2, { size: 9.5 });
        y -= 12.5;
      });
      y -= 8;
    });
  }

  // Fotos
  const imagenes = [];
  for (const f of fotos) {
    if (!f.bytes || !(esJpg(f.bytes) || esPng(f.bytes))) continue;
    try {
      const img = esPng(f.bytes) ? await pdf.embedPng(f.bytes) : await pdf.embedJpg(f.bytes);
      const sc = secciones.find((x) => x.reg && x.reg === f.registro) || secciones.find((x) => !x.reg) || null;
      const it = f.item && sc ? sc.items.find((x) => x.id === f.item) : null;
      imagenes.push({ img, pie: [sc?.titulo ? sc.codigo : '', it?.titulo, f.nota].filter(Boolean).join(' · ') });
    } catch {
      // foto dañada: se saltea
    }
  }
  if (imagenes.length) {
    tituloSeccion(`Fotos (${imagenes.length})`, 220);
    const anchoFoto = (ANCHO - 12) / 2;
    const maxAlto = 210;
    for (let i = 0; i < imagenes.length; i += 2) {
      const par = imagenes.slice(i, i + 2).map((x) => {
        const e = Math.min(anchoFoto / x.img.width, maxAlto / x.img.height);
        return { ...x, w: x.img.width * e, h: x.img.height * e, pies: x.pie ? partir(x.pie, normal, 8.5, anchoFoto).slice(0, 2) : [] };
      });
      const alto = Math.max(...par.map((p) => p.h + p.pies.length * 11 + 4)) + 14;
      lugar(alto);
      par.forEach((p, j) => {
        const x = M + j * (anchoFoto + 12);
        page.drawRectangle({ x, y: y - maxAlto, width: anchoFoto, height: maxAlto, color: C.fondo });
        page.drawImage(p.img, { x: x + (anchoFoto - p.w) / 2, y: y - p.h - (maxAlto - p.h) / 2, width: p.w, height: p.h });
        p.pies.forEach((l, k) => texto(l, x, y - maxAlto - 12 - k * 11, { size: 8.5, color: C.gris }));
      });
      y -= maxAlto + Math.max(...par.map((p) => p.pies.length)) * 11 + 18;
    }
  }

  // Conformidad del cliente
  tituloSeccion('Conformidad del cliente', 120);
  if (inf.firma_nombre) {
    const anchoFirma = 220;
    const altoFirma = 90;
    page.drawRectangle({ x: M, y: y - altoFirma, width: anchoFirma, height: altoFirma, borderColor: C.linea, borderWidth: 0.8, color: C.blanco });
    if (firma && (esPng(firma) || esJpg(firma))) {
      try {
        const img = esPng(firma) ? await pdf.embedPng(firma) : await pdf.embedJpg(firma);
        const e = Math.min((anchoFirma - 12) / img.width, (altoFirma - 12) / img.height);
        page.drawImage(img, { x: M + (anchoFirma - img.width * e) / 2, y: y - altoFirma + (altoFirma - img.height * e) / 2, width: img.width * e, height: img.height * e });
      } catch {
        // sin imagen: queda la aclaración
      }
    }
    const xd = M + anchoFirma + 18;
    texto('Recibí conforme el mantenimiento descrito en este informe.', xd, y - 12, { size: 9, color: C.gris });
    texto(`Aclaración: ${inf.firma_nombre}`, xd, y - 32, { font: negrita, size: 10.5, color: C.navy });
    if (inf.firma_documento) texto(`Documento: ${inf.firma_documento}`, xd, y - 47, { size: 9.5 });
    if (inf.firmado_en) texto(`Firmado el ${fechaHora(inf.firmado_en)}`, xd, y - (inf.firma_documento ? 62 : 47), { size: 9, color: C.gris });
    y -= altoFirma + 12;
  } else if (inf.sin_firma_motivo) {
    const lineas = partir(`El cliente no firmó: ${inf.sin_firma_motivo}`, normal, 9.5, ANCHO - 24);
    page.drawRectangle({ x: M, y: y - lineas.length * 12 - 14, width: ANCHO, height: lineas.length * 12 + 14, color: C.fondo });
    lineas.forEach((l, j) => texto(l, M + 12, y - 15 - j * 12, { size: 9.5 }));
    y -= lineas.length * 12 + 24;
  } else {
    y -= 40;
    page.drawRectangle({ x: M, y, width: mitad, height: 0.8, color: C.texto });
    texto('Firma del cliente', M, y - 13, { font: negrita, size: 9 });
    texto('Aclaración:', M, y - 26, { size: 8.5, color: C.gris });
    y -= 40;
  }

  paginas.forEach((pg, i) => {
    page = pg;
    page.drawRectangle({ x: M, y: M - 6, width: ANCHO, height: 0.6, color: C.linea });
    const der = `Página ${i + 1} de ${paginas.length} · ${pieMarca()}`;
    const izq = partir(
      `Informe de mantenimiento${num ? ` · ${num}` : ''}${negocio.nombre ? ` · ${negocio.nombre}` : ''}`,
      normal,
      8,
      ANCHO - ancho(limpiar(der), normal, 8) - 12
    );
    texto(izq[0] + (izq.length > 1 ? '…' : ''), M, M - 20, { size: 8, color: C.gris });
    texto(der, W - M, M - 20, { size: 8, color: C.gris, derecha: true });
  });
  pdf.setTitle(`Informe de mantenimiento ${cli.nombre || ''} ${fechaCorta(inf.inicio)}`.trim());
  pdf.setAuthor(negocio.nombre || marcaActual().nombre);
  pdf.setCreator(marcaActual().nombre);
  pdf.setProducer(marcaActual().nombre);
  return pdf.save();
}

async function bajarBytes(url) {
  try {
    const r = await fetch(url);
    return r.ok ? await r.blob() : null;
  } catch {
    return null;
  }
}

/**
 * Arma el informe del ticket (baja fotos, firma y logo). Devuelve { archivo: File, inf }
 * registroId: solo ese equipo (SQL 38) · fuente: () => ({ inf, negocio, urls }) para armarlo sin sesión (link del cliente)
 */
export async function armarInformePreventivo(turnoId, { alAvanzar, registroId = null, fuente = null } = {}) {
  let inf;
  let neg;
  let urls;
  if (fuente) {
    ({ inf, negocio: neg, urls } = await fuente());
    neg = neg || {};
    urls = urls || {};
  } else {
    const params = { p_turno: turnoId };
    if (registroId) params.p_registro = registroId;
    const { data, error } = await supabase.rpc('informe_preventivo', params);
    if (error) throw error;
    inf = data;
    const [{ data: negocio }, u] = await Promise.all([
      supabase.rpc('negocio_para_documentos', { p_cuenta: inf.cuenta }),
      urlsFirmadas([...(inf.fotos || []).map((f) => f.ruta), inf.firma_ruta]),
    ]);
    neg = Array.isArray(negocio) ? negocio[0] || {} : negocio || {};
    urls = u;
  }
  const logo = await bajarLogo(neg.logo_url);
  const fotos = [];
  const lista = inf.fotos || [];
  for (let i = 0; i < lista.length; i += 1) {
    alAvanzar?.(`Bajando fotos ${i + 1} de ${lista.length}…`);
    const f = lista[i];
    const blob = urls[f.ruta] ? await bajarBytes(urls[f.ruta]) : null;
    if (!blob) continue;
    // Más livianas para el PDF (se manda por WhatsApp o mail)
    const chica = await comprimirImagen(blob, 1100, 0.72);
    fotos.push({ bytes: new Uint8Array(await chica.arrayBuffer()), nota: f.nota, item: f.item, registro: f.registro });
  }
  let firma = null;
  if (inf.firma_ruta && urls[inf.firma_ruta]) {
    const b = await bajarBytes(urls[inf.firma_ruta]);
    if (b) firma = new Uint8Array(await b.arrayBuffer());
  }
  alAvanzar?.('Armando el PDF…');
  const bytes = await crearPdfInforme({ inf, negocio: neg, logo, fotos, firma });
  const archivo = new File([bytes], nombreArchivoInforme(inf), { type: 'application/pdf' });
  return { archivo, inf, negocio: neg };
}
