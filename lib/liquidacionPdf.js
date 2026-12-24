// Planilla de liquidación B2B en PDF: los mismos datos que el Excel, para mandar por WhatsApp o mail.
// Solo lleva precios de venta: costos, márgenes y proveedores no salen.
import { equivalenteOrden, importeOrden, textoHorario, textosLiquidacion, totalesOrdenes } from './liquidacion';
import { marcaActual, pieMarca } from './marca';
import { numero, pesos, r2, totalesMateriales } from './precios';

const [W, H] = [841.89, 595.28]; // A4 apaisada
const M = 28;
const fmt = (n) => Number(n || 0).toLocaleString('es-UY', { maximumFractionDigits: 2 });
const fecha = (iso, corta = false) => {
  const [a, m, d] = String(iso).split('-');
  return corta ? `${d}/${m}` : `${d}/${m}/${a}`;
};

export async function crearPdfLiquidacion({ empresa, ordenes, anio, mes, rango = null, profesional }) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const C = {
    azul: rgb(0.09, 0.42, 0.66),
    texto: rgb(0.11, 0.15, 0.2),
    gris: rgb(0.42, 0.46, 0.52),
    linea: rgb(0.85, 0.87, 0.9),
    fondo: rgb(0.95, 0.965, 0.976),
    total: rgb(0.99, 0.92, 0.85),
    blanco: rgb(1, 1, 1),
  };

  // Saca lo que la tipografía del PDF no tiene (emojis, símbolos raros)
  const sirve = new Map();
  const limpiar = (t) =>
    Array.from(String(t ?? '').normalize('NFC').replace(/\s+/g, ' ').trim())
      .filter((ch) => {
        if (!sirve.has(ch)) {
          try {
            normal.widthOfTextAtSize(ch, 10);
            sirve.set(ch, true);
          } catch {
            sirve.set(ch, false);
          }
        }
        return sirve.get(ch);
      })
      .join('');
  function partir(t, font, size, max) {
    const lineas = [];
    let actual = '';
    limpiar(t)
      .split(' ')
      .forEach((pal) => {
        let p = pal;
        const prueba = actual ? `${actual} ${p}` : p;
        if (font.widthOfTextAtSize(prueba, size) <= max) {
          actual = prueba;
          return;
        }
        if (actual) lineas.push(actual);
        while (p.length > 1 && font.widthOfTextAtSize(p, size) > max) {
          let i = p.length - 1;
          while (i > 1 && font.widthOfTextAtSize(p.slice(0, i), size) > max) i -= 1;
          lineas.push(p.slice(0, i));
          p = p.slice(i);
        }
        actual = p;
      });
    lineas.push(actual);
    return lineas;
  }

  const paginas = [];
  let page;
  let y;
  const nuevaPagina = () => {
    page = pdf.addPage([W, H]);
    paginas.push(page);
    y = H - M;
  };
  const texto = (t, x, yy, { font = normal, size = 8, color = C.texto, derecha = false } = {}) => {
    const l = limpiar(t);
    page.drawText(l, { x: derecha ? x - font.widthOfTextAtSize(l, size) : x, y: yy, size, font, color });
  };

  // Tabla que sigue en otra página si no entra, repitiendo el encabezado
  function tabla(columnas, filas, total) {
    const suma = columnas.reduce((s, c) => s + c.ancho, 0);
    let x = M;
    const cols = columnas.map((c) => {
      const ancho = (c.ancho * (W - 2 * M)) / suma;
      const r = { ...c, x, ancho };
      x += ancho;
      return r;
    });
    const S = 7.5;
    const fila = (celdas, { font = normal, fondo = null, color = C.texto } = {}) => {
      let lineas = cols.map((c, i) => partir(celdas[i], font, S, c.ancho - 6));
      while (lineas.some((l) => l.length)) {
        const entran = Math.floor((y - (M + 16) - 8) / 9.5);
        const alto = Math.max(...lineas.map((l) => l.length));
        // la fila entera pasa a la página siguiente, salvo que no entre ni en una página vacía
        if (alto > entran && (alto <= 45 || entran < 3)) {
          nuevaPagina();
          encabezado();
        }
        const caben = Math.floor((y - (M + 16) - 8) / 9.5);
        const parte = lineas.map((l) => l.slice(0, caben));
        const h = Math.max(1, ...parte.map((l) => l.length)) * 9.5 + 6;
        if (fondo) page.drawRectangle({ x: M, y: y - h, width: W - 2 * M, height: h, color: fondo });
        parte.forEach((l, i) =>
          l.forEach((t, k) => t && texto(t, cols[i].derecha ? cols[i].x + cols[i].ancho - 3 : cols[i].x + 3, y - 10 - k * 9.5, { font, size: S, color, derecha: cols[i].derecha }))
        );
        y -= h;
        page.drawRectangle({ x: M, y, width: W - 2 * M, height: 0.5, color: C.linea });
        lineas = lineas.map((l) => l.slice(caben));
      }
    };
    const encabezado = () => fila(cols.map((c) => c.titulo), { font: negrita, fondo: C.azul, color: C.blanco });
    if (y < M + 90) nuevaPagina();
    encabezado();
    filas.forEach((f, i) => fila(f, { fondo: i % 2 ? C.fondo : null }));
    fila(total, { font: negrita, fondo: C.total });
  }

  const { titulo, subtitulo } = textosLiquidacion({ empresa, ordenes, anio, mes, rango, profesional });
  nuevaPagina();
  partir(titulo, negrita, 15, W - 2 * M).forEach((l) => {
    y -= 15;
    texto(l, M, y, { font: negrita, size: 15, color: C.azul });
    y -= 4;
  });
  partir(subtitulo, normal, 9, W - 2 * M).forEach((l) => {
    y -= 11;
    texto(l, M, y, { size: 9, color: C.gris });
  });
  y -= 12;

  const t = totalesOrdenes(ordenes);
  const plata = (n) => (n ? pesos(n, { decimales: false }) : '');
  tabla(
    [
      { titulo: 'Cód. cliente', ancho: 46 },
      { titulo: 'Cód. Bykom', ancho: 50 },
      { titulo: 'Nº ticket', ancho: 48 },
      { titulo: 'Fecha', ancho: 50 },
      { titulo: 'Horario', ancho: 34 },
      { titulo: 'Cliente', ancho: 84 },
      { titulo: 'Dirección', ancho: 104 },
      { titulo: 'Detalle de lo realizado', ancho: 143 },
      { titulo: 'Puestas', ancho: 43, derecha: true },
      { titulo: 'MOE', ancho: 28, derecha: true },
      { titulo: 'Equiv.', ancho: 33, derecha: true },
      { titulo: 'Mano de obra', ancho: 50, derecha: true },
      { titulo: 'Materiales', ancho: 50, derecha: true },
      { titulo: 'Importe', ancho: 54, derecha: true },
    ],
    ordenes.map((o) => {
      const imp = importeOrden(o);
      return [
        o.numero_cliente,
        o.codigo_bykom,
        o.numero_ticket,
        o.fecha_inicio && o.fecha_inicio !== o.fecha ? `${fecha(o.fecha_inicio, true)} al ${fecha(o.fecha, true)}` : fecha(o.fecha),
        textoHorario(o),
        o.cliente_final,
        [o.direccion, o.referencia].filter(Boolean).join(' · '),
        o.realizado || o.pedido,
        fmt(o.acondicionamientos),
        fmt(o.moes),
        fmt(r2(equivalenteOrden(o))),
        plata(numero(o.mano_obra) ?? 0),
        plata(totalesMateriales(o.materiales || []).venta),
        imp === null ? '' : pesos(imp, { decimales: false }),
      ];
    }),
    ['Totales', '', '', '', '', '', '', `${t.cantidad} ${t.cantidad === 1 ? 'trabajo' : 'trabajos'}`,
      fmt(t.acondicionamientos), fmt(t.moes), fmt(r2(t.equivalente)), pesos(t.manoObra, { decimales: false }), pesos(t.materiales, { decimales: false }), pesos(t.importe, { decimales: false })]
  );

  // Detalle de materiales (solo precio de venta)
  const materiales = ordenes.flatMap((o) =>
    (o.materiales || [])
      .filter((m) => String(m.item || '').trim())
      .map((m) => {
        const cantidad = numero(m.cantidad) ?? 0;
        const precio = numero(m.precio) ?? 0;
        return [o.numero_ticket, o.numero_cliente, o.codigo_bykom, m.item, fmt(cantidad), m.unidad || 'u', pesos(precio), pesos(r2(cantidad * precio))];
      })
  );
  if (materiales.length) {
    if (y < M + 120) nuevaPagina();
    y -= 26;
    texto('Materiales', M, y, { font: negrita, size: 12, color: C.azul });
    y -= 8;
    tabla(
      [
        { titulo: 'Nº ticket', ancho: 70 },
        { titulo: 'Cód. cliente', ancho: 65 },
        { titulo: 'Cód. Bykom', ancho: 65 },
        { titulo: 'Material', ancho: 300 },
        { titulo: 'Cantidad', ancho: 55, derecha: true },
        { titulo: 'Unidad', ancho: 45 },
        { titulo: 'Precio unitario', ancho: 80, derecha: true },
        { titulo: 'Importe', ancho: 80, derecha: true },
      ],
      materiales,
      ['Total', '', '', '', '', '', '', pesos(t.materiales)]
    );
  }

  paginas.forEach((p, i) => {
    page = p;
    texto(`Página ${i + 1} de ${paginas.length} · ${pieMarca()}`, W - M, M - 10, { size: 7.5, color: C.gris, derecha: true });
  });
  pdf.setTitle(limpiar(titulo));
  pdf.setAuthor(limpiar(profesional || marcaActual().nombre));
  pdf.setCreator(marcaActual().nombre);
  pdf.setProducer(marcaActual().nombre);
  return pdf.save();
}
