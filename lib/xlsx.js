// Generador mínimo de planillas .xlsx (abren en Excel, Google Sheets y LibreOffice).
// Sin dependencias: arma los XML del formato y los empaqueta en un ZIP sin compresión.

// ---------------------------------------------------------------- ZIP ---
const TABLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(archivos) {
  const enc = new TextEncoder();
  const partes = [];
  const central = [];
  let desplazamiento = 0;
  for (const { nombre, contenido } of archivos) {
    const nombreBytes = enc.encode(nombre);
    const datos = typeof contenido === 'string' ? enc.encode(contenido) : contenido;
    const crc = crc32(datos);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // nombres en UTF-8
    local.setUint16(8, 0, true); // sin compresión
    local.setUint16(10, 0, true);
    local.setUint16(12, 0x21, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, datos.length, true);
    local.setUint32(22, datos.length, true);
    local.setUint16(26, nombreBytes.length, true);
    local.setUint16(28, 0, true);
    partes.push(new Uint8Array(local.buffer), nombreBytes, datos);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, 0, true);
    cd.setUint16(14, 0x21, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, datos.length, true);
    cd.setUint32(24, datos.length, true);
    cd.setUint16(28, nombreBytes.length, true);
    cd.setUint16(30, 0, true);
    cd.setUint16(32, 0, true);
    cd.setUint16(34, 0, true);
    cd.setUint16(36, 0, true);
    cd.setUint32(38, 0, true);
    cd.setUint32(42, desplazamiento, true);
    central.push(new Uint8Array(cd.buffer), nombreBytes);
    desplazamiento += 30 + nombreBytes.length + datos.length;
  }
  const tamCentral = central.reduce((s, p) => s + p.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true);
  fin.setUint16(8, archivos.length, true);
  fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, tamCentral, true);
  fin.setUint32(16, desplazamiento, true);
  const todo = [...partes, ...central, new Uint8Array(fin.buffer)];
  const salida = new Uint8Array(todo.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of todo) {
    salida.set(p, pos);
    pos += p.length;
  }
  return salida;
}

// --------------------------------------------------------------- XLSX ---
const esc = (t) =>
  String(t ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // caracteres de control que el XML no admite
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

export function letraColumna(n) {
  let s = '';
  let x = n + 1;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

// Estilos disponibles para las celdas
export const ESTILO = {
  normal: 0,
  encabezado: 1,
  texto: 2,
  fecha: 3,
  decimal: 4,
  dinero: 5,
  titulo: 6,
  totalTexto: 7,
  totalDecimal: 8,
  totalDinero: 9,
  subtitulo: 10,
  horas: 11,
  totalHoras: 12,
  decimalAlerta: 13,
  textoAlerta: 14,
  textoOk: 15,
};

const ESTILOS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="4"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="#,##0.0#"/><numFmt numFmtId="166" formatCode="&quot;$&quot; #,##0"/><numFmt numFmtId="167" formatCode="[h]:mm"/></numFmts>
<fonts count="6"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFC0392B"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF1F8A5B"/><name val="Calibri"/></font></fonts>
<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF176BA8"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFDEBD9"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFDE2E2"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFB7C3D0"/></left><right style="thin"><color rgb="FFB7C3D0"/></right><top style="thin"><color rgb="FFB7C3D0"/></top><bottom style="thin"><color rgb="FFB7C3D0"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="16">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" horizontal="center"/></xf>
<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="165" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="166" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="167" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" horizontal="center"/></xf>
<xf numFmtId="167" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="165" fontId="4" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="0" fontId="4" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

// 'YYYY-MM-DD' → número de serie de Excel
export function serieFecha(iso) {
  const [a, m, d] = String(iso).split('-').map(Number);
  return Math.round((Date.UTC(a, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
}

/**
 * Celdas: { v: valor, s: estilo, f: fórmula, tipo: 'texto'|'numero'|'fecha' }
 * hoja: { nombre, columnas: [ancho...], filas: [[celda|null...]...], combinar: ['A1:J1'], fijarFilas: n }
 */
function hojaXml({ columnas = [], filas = [], combinar = [], fijarFilas = 0 }, conDibujo = false) {
  const cols = columnas.length
    ? `<cols>${columnas
        .map((c, i) => {
          const w = typeof c === 'object' && c ? c.ancho ?? 8.43 : c;
          const oculta = typeof c === 'object' && c?.oculta ? ' hidden="1"' : '';
          return `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"${oculta}/>`;
        })
        .join('')}</cols>`
    : '';
  const vista = fijarFilas
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${fijarFilas}" topLeftCell="A${fijarFilas + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
  const filasXml = filas
    .map((fila, r) => {
      const celdas = (fila || [])
        .map((c, k) => {
          if (c === null || c === undefined) return '';
          const celda = typeof c === 'object' ? c : { v: c };
          const ref = `${letraColumna(k)}${r + 1}`;
          const s = celda.s ?? 0;
          if (celda.f) {
            const valor = Number.isFinite(celda.v) ? `<v>${celda.v}</v>` : '';
            return `<c r="${ref}" s="${s}"><f>${esc(celda.f)}</f>${valor}</c>`;
          }
          if (celda.tipo === 'fecha') return `<c r="${ref}" s="${s}"><v>${serieFecha(celda.v)}</v></c>`;
          if (typeof celda.v === 'number' && Number.isFinite(celda.v)) return `<c r="${ref}" s="${s}"><v>${celda.v}</v></c>`;
          if (celda.v === '' || celda.v === null || celda.v === undefined) return `<c r="${ref}" s="${s}"/>`;
          return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(celda.v)}</t></is></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${celdas}</row>`;
    })
    .join('');
  const merges = combinar.length ? `<mergeCells count="${combinar.length}">${combinar.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>${vista}<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${filasXml}</sheetData>${merges}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/>${conDibujo ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
}

// ----------------------------------------------------------- GRÁFICOS ---
// Gráficos de líneas (DrawingML):
//   { titulo, ejeY, datos (la hoja de donde salen los datos; si no, la misma),
//     categorias: { col, desde, hasta }, series: [{ nombre, col, color, punteada }],
//     fila, columna (dónde va, desde 0), ancho, alto (en EMU) }
// Las filas desde/hasta son las de Excel (desde 1); col es el índice de columna (desde 0).
// Las series pueden salir de columnas ocultas (ej. el mínimo y el máximo como línea punteada).
const COLORES = ['176BA8', 'EC8328', '1F8A5B', '8E44AD', 'C0392B', '2C3E50'];
const nombreRef = (hoja) => `'${String(hoja).replace(/'/g, "''")}'`;
const rango = (hoja, col, desde, hasta) => `${nombreRef(hoja)}!$${letraColumna(col)}$${desde}:$${letraColumna(col)}$${hasta}`;

function valorCelda(filas, r, col) {
  const c = filas[r - 1]?.[col];
  if (c === null || c === undefined) return null;
  const celda = typeof c === 'object' ? c : { v: c };
  if (celda.tipo === 'fecha') return serieFecha(celda.v);
  return typeof celda.v === 'number' && Number.isFinite(celda.v) ? celda.v : null;
}

function cacheNumeros(valores, formato = 'General') {
  const pts = valores.map((v, i) => (v === null ? '' : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join('');
  return `<c:numCache><c:formatCode>${esc(formato)}</c:formatCode><c:ptCount val="${valores.length}"/>${pts}</c:numCache>`;
}

const textoRico = (t, size = 1200, negrita = true) =>
  `<c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="${negrita ? 1 : 0}"/></a:pPr><a:r><a:rPr lang="es-UY" sz="${size}" b="${negrita ? 1 : 0}"/><a:t>${esc(t)}</a:t></a:r></a:p></c:rich></c:tx>`;

function graficoXml(g, hoja, filas) {
  const { col: cc, desde, hasta } = g.categorias;
  const n = Math.max(0, hasta - desde + 1);
  const cats = Array.from({ length: n }, (_, i) => valorCelda(filas, desde + i, cc));
  const catXml = `<c:cat><c:numRef><c:f>${esc(rango(hoja, cc, desde, hasta))}</c:f>${cacheNumeros(cats, 'dd/mm/yyyy')}</c:numRef></c:cat>`;
  const linea = (color, { punteada = false, ancho = 28575 } = {}) =>
    `<a:ln w="${ancho}" cap="rnd"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill>${punteada ? '<a:prstDash val="dash"/>' : ''}<a:round/></a:ln>`;
  const series = (g.series || []).map((s, k) => {
    const color = s.color || COLORES[k % COLORES.length];
    const vals = Array.from({ length: n }, (_, i) => valorCelda(filas, desde + i, s.col));
    const marcador = s.punteada
      ? '<c:marker><c:symbol val="none"/></c:marker>'
      : `<c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></c:spPr></c:marker>`;
    return `<c:ser><c:idx val="${k}"/><c:order val="${k}"/><c:tx><c:v>${esc(s.nombre)}</c:v></c:tx><c:spPr>${linea(color, s.punteada ? { punteada: true, ancho: 15875 } : {})}</c:spPr>${marcador}${catXml}<c:val><c:numRef><c:f>${esc(rango(hoja, s.col, desde, hasta))}</c:f>${cacheNumeros(vals)}</c:numRef></c:val><c:smooth val="0"/></c:ser>`;
  });
  const tituloEje = g.ejeY ? `<c:title>${textoRico(g.ejeY, 900, false)}<c:overlay val="0"/></c:title>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart><c:title>${textoRico(g.titulo || '')}<c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${series.join('')}<c:marker val="1"/><c:axId val="500001"/><c:axId val="500002"/></c:lineChart><c:catAx><c:axId val="500001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="dd/mm/yy" sourceLinked="0"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:txPr><a:bodyPr rot="-2700000"/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="800"/></a:pPr><a:endParaRPr lang="es-UY"/></a:p></c:txPr><c:crossAx val="500002"/><c:crosses val="autoZero"/><c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx><c:valAx><c:axId val="500002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E3E8EE"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>${tituloEje}<c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="800"/></a:pPr><a:endParaRPr lang="es-UY"/></a:p></c:txPr><c:crossAx val="500001"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx></c:plotArea><c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="0"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`;
}

function dibujoXml(graficos, primerId) {
  const anclas = graficos
    .map(
      (g, i) =>
        `<xdr:oneCellAnchor><xdr:from><xdr:col>${g.columna || 0}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${g.fila || 0}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${g.ancho || 5400000}" cy="${g.alto || 2880000}"/><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Gráfico ${primerId + i}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>`
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anclas}</xdr:wsDr>`;
}

const rels = (lista) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${lista
    .map((r, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${r.tipo}" Target="${r.destino}"/>`)
    .join('')}</Relationships>`;

/** Ancho en píxeles de las primeras n columnas (para poner gráficos uno al lado del otro) */
export function columnaDesdePixeles(columnas, px, porDefecto = 8.43) {
  let total = 0;
  let k = 0;
  while (total < px && k < 200) {
    const c = columnas[k];
    const w = c === undefined || c === null ? porDefecto : typeof c === 'object' ? (c.oculta ? 0 : c.ancho ?? porDefecto) : c;
    total += w ? Math.trunc(w * 7 + 5) : 0;
    k += 1;
  }
  return k;
}

/** Nombre válido y único para cada hoja (Excel: hasta 31 caracteres, sin \\ / ? * [ ] :) */
export function nombresDeHojas(hojas) {
  const usados = new Set();
  return hojas.map((h, i) => {
    const base = String(h.nombre || `Hoja${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || `Hoja${i + 1}`;
    let nombre = base;
    for (let k = 2; usados.has(nombre.toLowerCase()); k += 1) nombre = `${base.slice(0, 31 - String(k).length - 1)}~${k}`;
    usados.add(nombre.toLowerCase());
    return nombre;
  });
}

export function crearXlsx(hojas) {
  const nombres = nombresDeHojas(hojas);
  const nombreHoja = (_, i) => esc(nombres[i]);
  // Dibujos y gráficos
  const extras = [];
  const tiposExtra = [];
  let nDibujo = 0;
  let nGrafico = 0;
  const conDibujo = hojas.map((h, i) => {
    const graficos = (h.graficos || []).filter((g) => g && g.categorias && (g.series || []).length);
    if (!graficos.length) return false;
    nDibujo += 1;
    const primero = nGrafico + 1;
    graficos.forEach((g) => {
      nGrafico += 1;
      const origen = g.datos ? hojas.indexOf(g.datos) : i;
      const k = origen >= 0 ? origen : i;
      extras.push({ nombre: `xl/charts/chart${nGrafico}.xml`, contenido: graficoXml(g, nombres[k], hojas[k].filas || []) });
      tiposExtra.push(`<Override PartName="/xl/charts/chart${nGrafico}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
    });
    extras.push({ nombre: `xl/drawings/drawing${nDibujo}.xml`, contenido: dibujoXml(graficos, primero) });
    extras.push({ nombre: `xl/drawings/_rels/drawing${nDibujo}.xml.rels`, contenido: rels(graficos.map((_, k) => ({ tipo: 'chart', destino: `../charts/chart${primero + k}.xml` }))) });
    extras.push({ nombre: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, contenido: rels([{ tipo: 'drawing', destino: `../drawings/drawing${nDibujo}.xml` }]) });
    tiposExtra.push(`<Override PartName="/xl/drawings/drawing${nDibujo}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
    return true;
  });
  const archivos = [
    {
      nombre: '[Content_Types].xml',
      contenido: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${hojas
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${tiposExtra.join('')}</Types>`,
    },
    {
      nombre: '_rels/.rels',
      contenido: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      nombre: 'xl/workbook.xml',
      contenido: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${hojas
        .map((h, i) => `<sheet name="${nombreHoja(h.nombre, i)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    },
    {
      nombre: 'xl/_rels/workbook.xml.rels',
      contenido: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${hojas
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('')}<Relationship Id="rId${hojas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    { nombre: 'xl/styles.xml', contenido: ESTILOS_XML },
    ...hojas.map((h, i) => ({ nombre: `xl/worksheets/sheet${i + 1}.xml`, contenido: hojaXml(h, conDibujo[i]) })),
    ...extras,
  ];
  return zip(archivos);
}

export const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
