// Equipos con número (SQL 38): cada cosa que se mantiene (un sistema de cámaras, una piscina, un aire…)
// tiene su código, su planilla y su historial. El cliente lo ve con su link privado (/c/…) y cada
// equipo lleva una etiqueta con QR (/e/…).
import { supabase } from './supabase';

export const AVISO_SQL_38 = 'Falta activar los equipos: corré en Supabase el archivo 38_equipos.sql.';
export const faltaSql38 = (e) =>
  !!e && (e.code === 'PGRST202' || e.code === 'PGRST205' || e.code === '42883' || e.code === '42P01' || /equipos_cliente|tipos_equipo|portal_/.test(e.message || ''));

// Para mostrar el link y el QR siempre con el dominio de la marca (aunque se esté en otra dirección)
export function sitioActual(marca) {
  if (typeof window !== 'undefined' && /^(localhost|127\.|192\.168\.)/.test(window.location.hostname)) return window.location.origin;
  return marca?.sitio || (typeof window !== 'undefined' ? window.location.origin : '');
}
export const linkPortal = (sitio, token) => `${sitio}/c/${token}`;
export const linkEtiqueta = (sitio, qr) => `${sitio}/e/${qr}`;

export async function cargarEquipos(cuenta, clienteId = null) {
  const { data, error } = await supabase.rpc('equipos_cliente', { p_cuenta: cuenta, p_cliente: clienteId });
  return { equipos: error ? [] : data || [], error };
}

export async function cargarTipos(cuenta) {
  const { data, error } = await supabase.rpc('tipos_equipo', { p_cuenta: cuenta });
  return { tipos: error ? [] : data || [], error };
}

/** Estado del último mantenimiento de un equipo: { texto, clase } */
export function estadoEquipo(e) {
  if (!e?.activo) return { texto: 'Dado de baja', clase: 'bg-navy-700 text-tinta-400' };
  const r = e?.ultimo?.resumen;
  if (!r) return { texto: 'Sin mantenimientos', clase: 'bg-navy-700 text-tinta-300' };
  if (Number(r.alertas) > 0) return { texto: `${r.alertas} alerta${Number(r.alertas) === 1 ? '' : 's'}`, clase: 'bg-red-500/15 text-red-300' };
  return { texto: 'Al día', clase: 'bg-menta-500/15 text-menta-300' };
}

/** Las filas del historial (una por equipo) agrupadas por visita */
export function agruparVisitas(filas = []) {
  const mapa = new Map();
  for (const h of filas) {
    if (!mapa.has(h.turno_id)) mapa.set(h.turno_id, { ...h, equipos: [] });
    const v = mapa.get(h.turno_id);
    if (h.registro_id) v.equipos.push(h);
  }
  return [...mapa.values()].map((v) => {
    if (!v.equipos.length) return v;
    const suma = (k) => v.equipos.reduce((s, e) => s + (Number(e.resumen?.[k]) || 0), 0);
    return {
      ...v,
      nombre: v.equipos.length === 1 ? `${v.equipos[0].codigo} · ${v.equipos[0].nombre}` : v.equipos.map((e) => e.codigo).join(', '),
      resumen: {
        total: suma('total'),
        completos: suma('completos'),
        alertas: suma('alertas'),
        faltan: v.equipos.flatMap((e) => (e.resumen?.faltan || []).map((f) => `${e.codigo}: ${f}`)),
      },
      observaciones: v.observaciones_visita ?? v.observaciones,
      fotos: v.fotos_visita ?? v.fotos,
    };
  });
}

/** Valores numéricos de un equipo a lo largo del tiempo (para los gráficos): [{ item, puntos: [{ fecha, valor }] }] */
export function seriesDeValores(visitas = []) {
  const series = new Map();
  [...visitas]
    .sort((a, b) => String(a.inicio).localeCompare(String(b.inicio)))
    .forEach((v) => {
      (v.items || []).forEach((it) => {
        if (it.tipo !== 'numero') return;
        const r = (v.respuestas || {})[it.id];
        const valor = r && r.estado !== 'na' && r.valor !== null && r.valor !== undefined && r.valor !== '' ? Number(r.valor) : null;
        if (valor === null || !Number.isFinite(valor)) return;
        const clave = `${it.titulo}|${it.unidad || ''}`;
        if (!series.has(clave)) series.set(clave, { item: it, puntos: [] });
        const s = series.get(clave);
        s.item = it; // el rango de la versión más nueva de la planilla
        s.puntos.push({ fecha: v.inicio, valor });
      });
    });
  return [...series.values()].filter((s) => s.puntos.length > 0);
}
