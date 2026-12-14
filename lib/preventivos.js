// Mantenimiento programado (SQL 36; antes "preventivo": el código conserva ese nombre): planillas de control y tickets programados
import { supabase } from './supabase';
import { DIAS_CORTOS, MESES, SEMANA_ORDEN } from './fechas';

export const TIPOS_ITEM = [
  { id: 'check', texto: 'Tilde', detalle: 'OK / falla / no aplica', icono: 'check' },
  { id: 'numero', texto: 'Valor', detalle: 'Número con unidad y rango', icono: 'calculadora' },
  { id: 'opcion', texto: 'Opciones', detalle: 'Ej. Bajo / Normal / Alto', icono: 'etiqueta' },
  { id: 'texto', texto: 'Texto', detalle: 'Para escribir', icono: 'editar' },
];

export const UNIDADES = ['V', 'A', 'W', 'pH', 'ppm', '°C', 'bar', 'psi', 'kg/cm²', 'cm', 'm', 'mm', '%', 'L', 'días', 'h'];

export const AVISO_SQL_36 = 'Falta activar el mantenimiento programado: corré en Supabase el archivo 36_mantenimiento_preventivo.sql.';
export const faltaSql36 = (e) => !!e && (e.code === 'PGRST202' || e.code === '42883' || e.code === 'PGRST205' || e.code === '42P01');

// Hasta 4 decimales, con coma
export const numeroTexto = (n) =>
  n === null || n === undefined || n === '' ? '' : Number(n).toLocaleString('es-UY', { maximumFractionDigits: 4 });

export const aNumero = (v) => {
  if (v === null || v === undefined) return null;
  const t = String(v).trim().replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};

export function textoRango(it) {
  const u = it.unidad ? ` ${it.unidad}` : '';
  const min = it.min ?? null;
  const max = it.max ?? null;
  if (min !== null && max !== null) return `${numeroTexto(min)} a ${numeroTexto(max)}${u}`;
  if (min !== null) return `mín. ${numeroTexto(min)}${u}`;
  if (max !== null) return `máx. ${numeroTexto(max)}${u}`;
  return '';
}

// Igual que la base: ¿respondido? ¿alerta?
export function respondido(it, r) {
  if (!r) return false;
  if (r.estado === 'na') return true;
  if (it.tipo === 'check') return r.estado === 'ok' || r.estado === 'falla';
  if (it.tipo === 'numero') return aNumero(r.valor) !== null;
  if (it.tipo === 'opcion') return (it.opciones || []).includes(r.valor);
  return String(r.valor ?? '').trim() !== '';
}

export function alerta(it, r) {
  if (!r || r.estado === 'na') return false;
  if (it.tipo === 'check') return r.estado === 'falla';
  if (it.tipo === 'numero') {
    const v = aNumero(r.valor);
    if (v === null) return false;
    return (it.min != null && v < Number(it.min)) || (it.max != null && v > Number(it.max));
  }
  return false;
}

export function resumir(items = [], respuestas = {}) {
  let completos = 0;
  let alertas = 0;
  const faltan = [];
  for (const it of items) {
    const r = respuestas[it.id];
    if (respondido(it, r)) completos += 1;
    else if (it.obligatorio !== false) faltan.push(it.titulo);
    if (alerta(it, r)) alertas += 1;
  }
  return { total: items.length, completos, alertas, faltan };
}

export const incompleta = (resumen) => !!resumen && (resumen.faltan || []).length > 0;

const DIAS_PLURAL = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];

// Texto de cada cuánto se repite: "Todos los sábados", "Cada 2 sábados", "Todos los 15 de cada mes"
export function textoFrecuencia(p) {
  const cada = Number(p.cada) || 1;
  if (p.frecuencia === 'semanal') {
    const dias = SEMANA_ORDEN.filter((d) => (p.dias || []).map(Number).includes(d)).map((d) => DIAS_PLURAL[d]);
    const lista = dias.length > 1 ? `${dias.slice(0, -1).join(', ')} y ${dias[dias.length - 1]}` : dias[0] || '';
    if (cada === 1) return dias.length === 7 ? 'Todos los días' : `Todos los ${lista}`;
    return dias.length === 1 ? `Cada ${cada} ${lista}` : `Cada ${cada} semanas: ${lista}`;
  }
  if (p.frecuencia === 'mensual') {
    const dia = Number(p.dia_mes) >= 29 ? `${p.dia_mes} (o el último día)` : p.dia_mes;
    return cada === 1 ? `Todos los ${dia} de cada mes` : `Cada ${cada} meses, el día ${dia}`;
  }
  return cada === 1 ? 'Todos los días' : `Cada ${cada} días`;
}

// Mismas reglas que la base (_preventivo_toca), para mostrar las próximas fechas mientras se edita
const lunes = (d) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = x.getDay();
  x.setDate(x.getDate() + (dow === 0 ? -6 : 1 - dow));
  return x;
};
const diasEntre = (a, b) => Math.round((b - a) / 86400000);

export function toca(p, d, desde) {
  if (d < desde) return false;
  if (p.hasta) {
    const [a, m, dd] = p.hasta.split('-').map(Number);
    if (d > new Date(a, m - 1, dd)) return false;
  }
  const cada = Math.max(1, Number(p.cada) || 1);
  if (p.frecuencia === 'dias') return diasEntre(desde, d) % cada === 0;
  if (p.frecuencia === 'semanal') {
    if (!(p.dias || []).map(Number).includes(d.getDay())) return false;
    return (diasEntre(lunes(desde), lunes(d)) / 7) % cada === 0;
  }
  const meses = d.getFullYear() * 12 + d.getMonth() - (desde.getFullYear() * 12 + desde.getMonth());
  if (meses % cada !== 0) return false;
  const ultimo = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return d.getDate() === Math.min(Number(p.dia_mes) || 1, ultimo);
}

export function proximasFechas(p, n = 4) {
  if (!p.desde) return [];
  const [a, m, dd] = p.desde.split('-').map(Number);
  const desde = new Date(a, m - 1, dd);
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const d = new Date(Math.max(desde, hoy));
  const sal = [];
  for (let i = 0; i < 800 && sal.length < n; i += 1) {
    if (toca(p, d, desde)) sal.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return sal;
}

export const textoFechaCorta = (d) => `${DIAS_CORTOS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`;
export const textoFechaIso = (iso) => {
  if (!iso) return '';
  const [a, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return textoFechaCorta(new Date(a, m - 1, d));
};
export const textoMes = (d) => `${d.getDate()} de ${MESES[d.getMonth()]}`;

// Las planillas de los tickets de una lista (lo que ve el operario en Mis tickets)
// firma: true (firmó o quedó el motivo) · false (falta) · null (sin el SQL 37 todavía)
export async function planillasDeTurnos(ids = []) {
  if (!ids.length) return {};
  let { data, error } = await supabase.from('preventivo_registros').select('turno_id, nombre, resumen, firma_ruta, sin_firma_motivo').in('turno_id', ids);
  if (error) ({ data, error } = await supabase.from('preventivo_registros').select('turno_id, nombre, resumen').in('turno_id', ids));
  if (error) return {};
  return Object.fromEntries(
    (data || []).map((r) => [
      r.turno_id,
      {
        nombre: r.nombre,
        resumen: r.resumen || {},
        firma: 'firma_ruta' in r ? !!(r.firma_ruta || r.sin_firma_motivo) : null,
        firma_ruta: r.firma_ruta || null,
      },
    ])
  );
}

// Para cerrar: planilla completa y (desde el SQL 37) la firma del cliente o el motivo
export const faltaFirma = (planilla) => !!planilla && planilla.firma === false;

// Crea los tickets programados que falten (como mucho una vez cada media hora por cuenta y dispositivo)
export async function generarPendientes(cuenta) {
  if (!cuenta) return 0;
  const clave = `talisto_preventivos_${cuenta}`;
  try {
    const ultimo = Number(window.localStorage.getItem(clave) || 0);
    if (Date.now() - ultimo < 30 * 60000) return 0;
    window.localStorage.setItem(clave, String(Date.now()));
  } catch {
    /* sin almacenamiento: se intenta igual */
  }
  const { data, error } = await supabase.rpc('preventivos_generar', { p_cuenta: cuenta });
  return error ? 0 : data || 0;
}
