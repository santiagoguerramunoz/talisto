// Excel de mantenimientos programados (SQL 37): resumen, una hoja por cliente y planilla con los valores
// y sus gráficos (con el rango correcto como referencia), y los materiales usados.
import { columnaDesdePixeles, crearXlsx, ESTILO, TIPO_XLSX } from './xlsx';
import { aNumero, textoRango } from './preventivos';
import { numeroTicket, resultadoItem, textoCantidad } from './informePreventivo';
import { ESTADOS } from './util';

const ESTADO_TEXTO = { ...ESTADOS, realizado: 'Finalizado', confirmado: 'Agendado', en_curso: 'En curso' };

const dosDig = (n) => String(n).padStart(2, '0');
function fechaIso(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${dosDig(d.getMonth() + 1)}-${dosDig(d.getDate())}`;
}
const hora = (iso) => {
  const d = new Date(iso);
  return `${dosDig(d.getHours())}:${dosDig(d.getMinutes())}`;
};
const fechaTexto = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('es-UY', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

const T = (v, s = ESTILO.texto) => ({ v: v ?? '', s });
const N = (v, s = ESTILO.decimal) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? { v: '', s } : { v: Number(v), s });
const F = (iso) => ({ v: fechaIso(iso), tipo: 'fecha', s: ESTILO.fecha });
const encab = (lista) => lista.map((t) => ({ v: t, s: ESTILO.encabezado }));

function textoMateriales(h) {
  const lista = [...(h.materiales || []), ...(h.stock_usado || [])];
  return lista.map((m) => `${m.item}${textoCantidad(m) ? ` (${textoCantidad(m)})` : ''}`).join('; ');
}
const tituloGrupo = (h) => (h.codigo ? `${h.codigo} · ${h.equipo || ''}${h.nombre ? ` (${h.nombre})` : ''}` : h.nombre || 'Planilla');
const textoFirma = (h) => (h.firma_nombre ? `Firmó ${h.firma_nombre}` : h.sin_firma_motivo ? `Sin firma: ${h.sin_firma_motivo}` : '');

function puntosConAlerta(h) {
  return (h.items || [])
    .filter((it) => resultadoItem(it, (h.respuestas || {})[it.id]).estado === 'alerta')
    .map((it) => `${it.titulo}: ${resultadoItem(it, h.respuestas[it.id]).texto}`)
    .join('; ');
}

// Columnas de la planilla: las de la versión más nueva primero, después las que ya no están
function columnasDe(registros) {
  const vistas = new Map();
  [...registros].reverse().forEach((h) => {
    (h.items || []).forEach((it) => {
      if (!vistas.has(it.id)) vistas.set(it.id, it);
    });
  });
  return [...vistas.values()];
}

function hojaResumen(historial, { titulo, subtitulo }) {
  const cab = ['Fecha', 'Hora', 'Ticket', 'Cliente', 'Dirección', 'Equipo / planilla', 'Técnico', 'Estado', 'Controles', 'Alertas', 'Puntos con alerta', 'Materiales y productos', 'Fotos', 'Firma', 'Detalle técnico', 'Observaciones'];
  const filas = [[{ v: titulo, s: ESTILO.titulo }], [{ v: subtitulo, s: ESTILO.subtitulo }], [], encab(cab)];
  const ordenados = [...historial].sort((a, b) => String(b.inicio).localeCompare(String(a.inicio)));
  ordenados.forEach((h) => {
    const r = h.resumen || {};
    const alertas = Number(r.alertas) || 0;
    filas.push([
      F(h.inicio),
      T(hora(h.inicio)),
      T(numeroTicket(h.numero)),
      T(h.cliente),
      T(h.direccion),
      T(h.codigo ? `${h.codigo} · ${h.equipo || ''} (${h.nombre})` : h.nombre),
      T(h.asignado),
      T(ESTADO_TEXTO[h.estado] || h.estado),
      T(`${r.completos ?? 0} de ${r.total ?? 0}`),
      N(alertas, alertas ? ESTILO.decimalAlerta : ESTILO.decimal),
      T(puntosConAlerta(h), alertas ? ESTILO.textoAlerta : ESTILO.texto),
      T(textoMateriales(h)),
      N(h.fotos || 0),
      T(textoFirma(h)),
      T(h.resolucion),
      T([h.observaciones, h.observaciones_visita].filter(Boolean).join(' · ')),
    ]);
  });
  if (!ordenados.length) filas.push([T('No hay mantenimientos en este período.', ESTILO.normal)]);
  else {
    const ult = filas.length;
    filas.push([
      { v: 'Total', s: ESTILO.totalTexto },
      { v: '', s: ESTILO.totalTexto },
      { v: '', s: ESTILO.totalTexto },
      { v: `${ordenados.length} mantenimiento${ordenados.length === 1 ? '' : 's'}`, s: ESTILO.totalTexto },
      ...Array(5).fill({ v: '', s: ESTILO.totalTexto }),
      { f: `SUM(J5:J${ult})`, v: ordenados.reduce((s, h) => s + (Number(h.resumen?.alertas) || 0), 0), s: ESTILO.totalDecimal },
      { v: '', s: ESTILO.totalTexto },
      { v: '', s: ESTILO.totalTexto },
      { f: `SUM(M5:M${ult})`, v: ordenados.reduce((s, h) => s + (Number(h.fotos) || 0), 0), s: ESTILO.totalDecimal },
    ]);
  }
  return { nombre: 'Resumen', columnas: [11, 7, 8, 24, 28, 22, 16, 12, 10, 8, 36, 36, 7, 26, 44, 44], filas, fijarFilas: 4 };
}

function hojaPlanilla(registros) {
  const ordenados = [...registros].sort((a, b) => String(a.inicio).localeCompare(String(b.inicio)));
  const ultimo = ordenados[ordenados.length - 1];
  const items = columnasDe(ordenados);
  const fijas = ['Fecha', 'Ticket', 'Técnico', 'Estado'];
  const cab = [...fijas, ...items.map((it) => `${it.titulo}${it.unidad ? ` (${it.unidad})` : ''}`), 'Detalles', 'Observaciones'];
  const direcciones = [...new Set(ordenados.map((h) => h.direccion).filter(Boolean))].join(' / ');
  const rangoFila = [{ v: 'Rango correcto', s: ESTILO.totalTexto }, null, null, null, ...items.map((it) => (it.tipo === 'numero' && textoRango(it) ? T(textoRango(it), ESTILO.subtitulo) : null))];
  const filas = [
    [{ v: `${ultimo.cliente || 'Cliente'} · ${tituloGrupo(ultimo)}`, s: ESTILO.titulo }],
    [{ v: [direcciones, `${ordenados.length} mantenimiento${ordenados.length === 1 ? '' : 's'}`].filter(Boolean).join(' · '), s: ESTILO.subtitulo }],
    rangoFila,
    encab(cab),
  ];
  ordenados.forEach((h) => {
    const resp = h.respuestas || {};
    const detalles = items
      .map((it) => (resp[it.id]?.detalle ? `${it.titulo}: ${resp[it.id].detalle}` : ''))
      .filter(Boolean)
      .join('; ');
    filas.push([
      F(h.inicio),
      T(numeroTicket(h.numero)),
      T(h.asignado),
      T(ESTADO_TEXTO[h.estado] || h.estado),
      ...items.map((it) => {
        const enEsta = (h.items || []).find((x) => x.id === it.id) || it;
        const r = resp[it.id];
        const res = resultadoItem(enEsta, r);
        const mal = res.estado === 'alerta';
        if (it.tipo === 'numero') {
          if (res.estado === 'na') return T('N/A');
          const v = aNumero(r?.valor);
          return v === null ? T('') : N(v, mal ? ESTILO.decimalAlerta : ESTILO.decimal);
        }
        if (res.estado === 'falta') return T('');
        if (res.estado === 'na') return T('N/A');
        if (it.tipo === 'check') return T(res.texto, mal ? ESTILO.textoAlerta : ESTILO.textoOk);
        return T(res.texto);
      }),
      T(detalles),
      T([h.resolucion, h.observaciones].filter(Boolean).join(' · ')),
    ]);
  });
  const columnas = [11, 8, 16, 11, ...items.map((it) => Math.min(22, Math.max(10, Math.ceil((it.titulo.length + (it.unidad ? it.unidad.length + 3 : 0)) * 0.8)))), 40, 40];
  const hoja = { nombre: ultimo.codigo ? `${ultimo.codigo} ${ultimo.cliente || ''}`.trim() : `${ultimo.cliente || 'Cliente'} - ${ultimo.nombre || 'Planilla'}`, columnas, filas, fijarFilas: 4 };

  // Un gráfico por cada valor numérico con al menos 2 mediciones; el mínimo y el máximo
  // van en columnas ocultas al final para dibujarlos como línea punteada.
  const desde = 5;
  const hasta = 4 + ordenados.length;
  const graficos = [];
  items.forEach((it, k) => {
    if (it.tipo !== 'numero') return;
    const valores = ordenados.map((h) => (h.respuestas?.[it.id]?.estado === 'na' ? null : aNumero(h.respuestas?.[it.id]?.valor))).filter((v) => v !== null);
    if (valores.length < 2) return;
    // Si hay "N/A" en la columna, el gráfico lee una copia oculta solo con números (el texto lo dibujaría como 0)
    let colValor = fijas.length + k;
    if (ordenados.some((h) => h.respuestas?.[it.id]?.estado === 'na')) {
      colValor = columnas.length;
      columnas.push({ ancho: 8, oculta: true });
      filas[3][colValor] = { v: it.titulo, s: ESTILO.encabezado };
      ordenados.forEach((h, i) => {
        const r = h.respuestas?.[it.id];
        filas[desde - 1 + i][colValor] = N(r?.estado === 'na' ? null : aNumero(r?.valor));
      });
    }
    const series = [{ nombre: 'Medición', col: colValor, color: '176BA8' }];
    [
      ['min', 'Mínimo', 'C0392B'],
      ['max', 'Máximo', 'EC8328'],
    ].forEach(([campo, texto, color]) => {
      if (it[campo] === null || it[campo] === undefined || it[campo] === '') return;
      const col = columnas.length;
      columnas.push({ ancho: 8, oculta: true });
      filas[3][col] = { v: `${texto} ${it.titulo}`, s: ESTILO.encabezado };
      for (let r = desde; r <= hasta; r += 1) {
        filas[r - 1][col] = { v: Number(it[campo]), s: ESTILO.decimal };
      }
      series.push({ nombre: `${texto} (${String(it[campo]).replace('.', ',')}${it.unidad ? ` ${it.unidad}` : ''})`, col, color, punteada: true });
    });
    graficos.push({ titulo: `${it.titulo}${it.unidad ? ` (${it.unidad})` : ''}`, ejeY: it.unidad || '', datos: hoja, categorias: { col: 0, desde, hasta }, series });
  });
  return { hoja, graficos, titulo: `${ultimo.cliente || 'Cliente'} · ${tituloGrupo(ultimo)}` };
}

// Todos los gráficos en una hoja aparte (así no tapan los datos), dos por fila
function hojaGraficos(grupos, subtitulo) {
  const ANCHO = 5400000;
  const ALTO = 2880000;
  const FILAS_GRAFICO = 17;
  const segunda = columnaDesdePixeles([], Math.ceil(ANCHO / 9525) + 24);
  const filas = [[{ v: 'Evolución de los valores medidos', s: ESTILO.titulo }], [{ v: `${subtitulo} · La línea punteada es el rango correcto.`, s: ESTILO.subtitulo }]];
  const graficos = [];
  let fila = 3;
  grupos.forEach((g) => {
    if (!g.graficos.length) return;
    filas[fila] = [{ v: g.titulo, s: ESTILO.totalTexto }];
    fila += 2;
    g.graficos.forEach((gr, n) => {
      graficos.push({ ...gr, fila: fila + Math.floor(n / 2) * FILAS_GRAFICO, columna: n % 2 === 0 ? 0 : segunda, ancho: ANCHO, alto: ALTO });
    });
    fila += Math.ceil(g.graficos.length / 2) * FILAS_GRAFICO + 1;
  });
  if (!graficos.length) return null;
  for (let i = 0; i < fila; i += 1) filas[i] = filas[i] || [];
  return { nombre: 'Gráficos', columnas: [], filas, graficos };
}

function hojaMateriales(historial) {
  const filas = [[{ v: 'Materiales y productos usados', s: ESTILO.titulo }], [], encab(['Fecha', 'Ticket', 'Cliente', 'Material / producto', 'Cantidad', 'Unidad', 'Origen'])];
  const totales = new Map();
  const vistas = new Set(); // con equipos viene una fila por equipo: los materiales son de la visita
  [...historial]
    .sort((a, b) => String(a.inicio).localeCompare(String(b.inicio)))
    .filter((h) => (vistas.has(h.turno_id) ? false : (vistas.add(h.turno_id), true)))
    .forEach((h) => {
      [
        ...(h.materiales || []).map((m) => ({ ...m, origen: 'Cargado en la planilla' })),
        ...(h.stock_usado || []).map((m) => ({ ...m, origen: `Stock${m.codigo ? ` · ${m.codigo}` : ''}` })),
      ].forEach((m) => {
        filas.push([F(h.inicio), T(numeroTicket(h.numero)), T(h.cliente), T(m.item), N(m.cantidad), T(m.unidad), T(m.origen)]);
        const clave = `${String(m.item).toLowerCase()}|${m.unidad || ''}`;
        const t = totales.get(clave) || { item: m.item, unidad: m.unidad || '', cantidad: 0, veces: 0 };
        t.cantidad += Number(m.cantidad) || 0;
        t.veces += 1;
        totales.set(clave, t);
      });
    });
  if (filas.length === 3) filas.push([T('No se registraron materiales en este período.', ESTILO.normal)]);
  // Totales al costado
  const lista = [...totales.values()].sort((a, b) => a.item.localeCompare(b.item, 'es'));
  if (lista.length) {
    filas[2] = [...filas[2], null, ...encab(['Total por material', 'Cantidad', 'Unidad', 'Veces'])];
    lista.forEach((t, i) => {
      const r = 3 + i;
      filas[r] = filas[r] || [];
      while (filas[r].length < 8) filas[r].push(null);
      filas[r] = [...filas[r].slice(0, 8), T(t.item), N(t.cantidad), T(t.unidad), N(t.veces)];
    });
  }
  return { nombre: 'Materiales', columnas: [11, 8, 24, 34, 10, 8, 22, 3, 34, 10, 8, 7], filas, fijarFilas: 3 };
}

/**
 * historial: lo que devuelve historial_preventivo
 * opciones: { empresa, cliente, desde, hasta } (textos para el encabezado)
 * Devuelve un File .xlsx
 */
export function excelMantenimientos(historial, { empresa = '', cliente = '', desde, hasta } = {}) {
  const generado = new Date().toLocaleString('es-UY', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const subtitulo = [empresa, cliente, desde && hasta ? `${fechaTexto(desde)} al ${fechaTexto(hasta)}` : '', `Generado ${generado}`].filter(Boolean).join(' · ');
  const grupos = new Map();
  historial.forEach((h) => {
    // con equipos (SQL 38): una hoja por equipo; si no, por cliente y planilla
    const clave = h.equipo_id ? `eq|${h.equipo_id}` : `${h.cliente_id || h.cliente || '-'}|${h.planilla_id || h.nombre}`;
    if (!grupos.has(clave)) grupos.set(clave, []);
    grupos.get(clave).push(h);
  });
  const planillas = [...grupos.values()]
    .sort((a, b) => `${a[0].cliente} ${a[0].codigo || a[0].nombre}`.localeCompare(`${b[0].cliente} ${b[0].codigo || b[0].nombre}`, 'es'))
    .slice(0, 150)
    .map(hojaPlanilla);
  const graficos = hojaGraficos(planillas, subtitulo);
  const hojas = [
    hojaResumen(historial, { titulo: cliente ? `Mantenimientos · ${cliente}` : 'Mantenimientos programados', subtitulo }),
    ...(graficos ? [graficos] : []),
    ...planillas.map((p) => p.hoja),
    hojaMateriales(historial),
  ];
  const bytes = crearXlsx(hojas);
  const base = (cliente || empresa || 'Mantenimientos')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const nombre = `Mantenimientos-${base || 'empresa'}-${desde || ''}${hasta ? `-a-${hasta}` : ''}.xlsx`.replace(/-+\./, '.');
  return new File([bytes], nombre, { type: TIPO_XLSX });
}
