'use client';

import { useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import Modal from './Modal';
import { supabase } from '@/lib/supabase';
import { avisar } from '@/lib/avisos';
import { mensajeError } from '@/lib/util';
import { hhmm } from '@/lib/equipo';
import { AVISO_SQL_36, alerta, faltaSql36, numeroTexto, resumir, respondido, textoFechaCorta, textoRango } from '@/lib/preventivos';

const ESTADOS_CHECK = [
  { v: 'ok', texto: 'OK', icono: 'check', activo: 'border-menta-400 bg-menta-500/20 text-menta-200' },
  { v: 'falla', texto: 'Falla', icono: 'cerrar', activo: 'border-red-400 bg-red-500/20 text-red-200' },
];

/** Barra de avance de la planilla: 7 de 10 · 2 alertas */
export function AvancePlanilla({ resumen, className = '' }) {
  const total = Number(resumen?.total) || 0;
  const hechos = Number(resumen?.completos) || 0;
  const alertas = Number(resumen?.alertas) || 0;
  const faltan = (resumen?.faltan || []).length;
  const pct = total ? Math.round((hechos / total) * 100) : 0;
  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-2 text-xs font-semibold">
        <span className={faltan ? 'text-amber-300' : 'text-menta-300'}>
          {hechos} de {total} {faltan ? `· faltan ${faltan} obligatorio${faltan === 1 ? '' : 's'}` : '· completa'}
        </span>
        {alertas > 0 && <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-red-300">{alertas} alerta{alertas === 1 ? '' : 's'}</span>}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-navy-700">
        <div className={`h-full rounded-full ${faltan ? 'bg-amber-400' : 'bg-menta-400'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Chip chico para las tarjetas de los tickets */
export function ChipPlanilla({ planilla }) {
  if (!planilla) return null;
  const r = planilla.resumen || {};
  const faltan = (r.faltan || []).length;
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 text-[11px] font-bold ${faltan ? 'bg-amber-400/15 text-amber-300' : 'bg-menta-500/15 text-menta-300'}`}>
      <Icon name="documento" className="h-3 w-3" /> Planilla {r.completos ?? 0}/{r.total ?? 0}
      {r.alertas > 0 && <span className="text-red-300">· {r.alertas}!</span>}
    </span>
  );
}

function Item({ it, r, editar, marcarFalta, onCambio }) {
  const [verDetalle, setVerDetalle] = useState(!!r?.detalle);
  const hay = respondido(it, r);
  const mal = alerta(it, r);
  const na = r?.estado === 'na';
  const falta = marcarFalta && it.obligatorio !== false && !hay;
  const set = (cambios) => onCambio({ ...(r || {}), ...cambios });
  const mostrarDetalle = verDetalle || mal || !!r?.detalle;

  return (
    <li className={`rounded-2xl border p-3 ${falta ? 'border-amber-400/70 bg-amber-400/5' : mal ? 'border-red-400/50 bg-red-500/5' : 'border-navy-700 bg-navy-850'}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 font-semibold leading-snug">
          {it.titulo}
          {it.obligatorio !== false && editar && <span className="text-marca-naranja"> *</span>}
        </p>
        {hay && !mal && !na && <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-menta-400" />}
        {mal && <span className="shrink-0 rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-bold text-red-300">{it.tipo === 'numero' ? 'Fuera de rango' : 'Falla'}</span>}
        {na && <span className="shrink-0 rounded-full bg-navy-700 px-2 py-0.5 text-[11px] font-bold text-tinta-300">No aplica</span>}
      </div>
      {it.ayuda && <p className="mt-0.5 text-xs text-tinta-400">{it.ayuda}</p>}

      {editar ? (
        <div className="mt-2 space-y-2">
          {it.tipo === 'check' && (
            <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
              {ESTADOS_CHECK.map((e) => (
                <button
                  key={e.v}
                  type="button"
                  onClick={() => set({ estado: r?.estado === e.v ? null : e.v })}
                  aria-pressed={r?.estado === e.v}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-sm font-extrabold ${r?.estado === e.v ? e.activo : 'border-navy-700 bg-navy-900 text-tinta-300'}`}
                >
                  <Icon name={e.icono} className="h-4 w-4" /> {e.texto}
                </button>
              ))}
              <button
                type="button"
                onClick={() => set({ estado: na ? null : 'na' })}
                aria-pressed={na}
                className={`rounded-xl border px-3 py-2.5 text-xs font-bold ${na ? 'border-tinta-400 bg-navy-700 text-tinta-100' : 'border-navy-700 bg-navy-900 text-tinta-400'}`}
              >
                N/A
              </button>
            </div>
          )}

          {it.tipo === 'numero' && (
            <div className="flex items-center gap-1.5">
              <div className="relative min-w-0 flex-1">
                <input
                  className={`campo pr-14 text-lg font-bold tabular-nums ${mal ? 'border-red-400' : ''}`}
                  inputMode="decimal"
                  value={na ? '' : r?.valor ?? ''}
                  disabled={na}
                  onChange={(e) => set({ valor: e.target.value.replace(/[^\d.,-]/g, ''), estado: null })}
                  placeholder={na ? 'No aplica' : '0'}
                  aria-label={it.titulo}
                />
                {it.unidad && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-bold text-tinta-400">{it.unidad}</span>}
              </div>
              <button
                type="button"
                onClick={() => set({ estado: na ? null : 'na', valor: null })}
                aria-pressed={na}
                className={`shrink-0 rounded-xl border px-3 py-3 text-xs font-bold ${na ? 'border-tinta-400 bg-navy-700 text-tinta-100' : 'border-navy-700 bg-navy-900 text-tinta-400'}`}
              >
                N/A
              </button>
            </div>
          )}
          {it.tipo === 'numero' && textoRango(it) && <p className="text-xs text-tinta-400">Rango correcto: {textoRango(it)}</p>}

          {it.tipo === 'opcion' && (
            <div className="flex flex-wrap gap-1.5">
              {(it.opciones || []).map((o) => (
                <button key={o} type="button" onClick={() => set({ valor: r?.valor === o ? null : o, estado: null })} className={`chip ${r?.valor === o && !na ? 'chip-activo' : ''}`}>
                  {o}
                </button>
              ))}
              <button type="button" onClick={() => set({ estado: na ? null : 'na', valor: null })} className={`chip text-xs ${na ? 'chip-activo' : ''}`}>
                N/A
              </button>
            </div>
          )}

          {it.tipo === 'texto' && (
            <input className="campo" value={r?.valor ?? ''} onChange={(e) => set({ valor: e.target.value, estado: null })} maxLength={500} aria-label={it.titulo} />
          )}

          {mostrarDetalle ? (
            <textarea
              rows={2}
              className="campo text-sm"
              value={r?.detalle ?? ''}
              onChange={(e) => set({ detalle: e.target.value })}
              maxLength={500}
              placeholder={mal ? '¿Qué encontraste? ¿Qué hiciste?' : 'Detalle (opcional)'}
              aria-label={`Detalle de ${it.titulo}`}
            />
          ) : (
            <button type="button" className="text-xs font-bold text-menta-300" onClick={() => setVerDetalle(true)}>
              + Agregar detalle
            </button>
          )}
        </div>
      ) : (
        <div className="mt-1 text-sm">
          {!hay ? (
            <span className="text-tinta-500">Sin cargar</span>
          ) : na ? null : it.tipo === 'check' ? (
            <span className={mal ? 'font-bold text-red-300' : 'font-bold text-menta-300'}>{mal ? '✗ Falla' : '✓ OK'}</span>
          ) : it.tipo === 'numero' ? (
            <span className={`text-lg font-extrabold tabular-nums ${mal ? 'text-red-300' : 'text-tinta-100'}`}>
              {numeroTexto(r.valor)} {it.unidad || ''}
              {textoRango(it) && <span className="ml-2 text-xs font-semibold text-tinta-400">({textoRango(it)})</span>}
            </span>
          ) : (
            <span className="font-semibold text-tinta-100">{r.valor}</span>
          )}
          {r?.detalle && <p className="mt-1 whitespace-pre-line text-tinta-300">{r.detalle}</p>}
        </div>
      )}
    </li>
  );
}

/**
 * Planilla de mantenimiento de un ticket: el operario tilda y carga los valores;
 * coordinación la ve y puede corregirla.
 */
export default function PlanillaTrabajo({ turnoId, abierto = true, onCerrar, onGuardado }) {
  const [datos, setDatos] = useState(null);
  const [respuestas, setRespuestas] = useState({});
  const [observaciones, setObservaciones] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [marcarFalta, setMarcarFalta] = useState(false);
  const [cambios, setCambios] = useState(false);

  useEffect(() => {
    if (!abierto || !turnoId) return undefined;
    let vivo = true;
    setDatos(null);
    setError('');
    setMarcarFalta(false);
    setCambios(false);
    supabase.rpc('planilla_de_turno', { p_turno: turnoId }).then(({ data, error: err }) => {
      if (!vivo) return;
      if (err) {
        setError(faltaSql36(err) ? AVISO_SQL_36 : mensajeError(err));
        setDatos({ vacio: true });
        return;
      }
      if (!data) {
        setDatos({ vacio: true });
        return;
      }
      setDatos(data);
      setRespuestas(data.respuestas || {});
      setObservaciones(data.observaciones || '');
    });
    return () => {
      vivo = false;
    };
  }, [abierto, turnoId]);

  const items = useMemo(() => datos?.items || [], [datos]);
  const resumen = useMemo(() => resumir(items, respuestas), [items, respuestas]);

  if (!abierto) return null;
  const editar = !!datos?.puede_editar;

  async function guardar() {
    setError('');
    setGuardando(true);
    const { data, error: err } = await supabase.rpc('guardar_planilla_turno', {
      p_turno: turnoId,
      p_respuestas: respuestas,
      p_observaciones: observaciones,
    });
    setGuardando(false);
    if (err) return setError(mensajeError(err));
    avisar();
    setCambios(false);
    if ((data?.faltan || []).length) setMarcarFalta(true);
    onGuardado?.(data);
  }

  function cerrar() {
    if (cambios && editar && !window.confirm('Tenés cambios sin guardar en la planilla. ¿Salir igual?')) return;
    onCerrar?.();
  }

  const fecha = datos?.inicio ? new Date(datos.inicio) : null;

  return (
    <Modal
      abierto
      onCerrar={cerrar}
      titulo={datos?.nombre ? `Planilla · ${datos.nombre}` : 'Planilla de mantenimiento'}
      pie={
        editar ? (
          <div className="space-y-1.5">
            <button type="button" className="btn btn-menta w-full py-3 font-extrabold" onClick={guardar} disabled={guardando}>
              <Icon name="check" /> {guardando ? 'Guardando…' : 'Guardar planilla'}
            </button>
            {resumen.faltan.length > 0 && (
              <p className="text-center text-xs text-tinta-400">Podés guardar a medias. Para finalizar el ticket tienen que estar todos los marcados con *.</p>
            )}
          </div>
        ) : null
      }
    >
      {!datos ? (
        <p className="py-8 text-center text-tinta-400">Cargando…</p>
      ) : datos.vacio ? (
        <p className="rounded-xl bg-navy-850 p-4 text-sm text-tinta-300">{error || 'Este ticket no tiene planilla.'}</p>
      ) : (
        <div className="space-y-3">
          <div className="rounded-2xl bg-navy-850 p-3">
            <p className="font-bold">{datos.cliente || 'Trabajo'}</p>
            <p className="text-xs text-tinta-400">
              {[datos.numero ? `Ticket Nº ${String(datos.numero).padStart(4, '0')}` : null, fecha ? `${textoFechaCorta(fecha)} ${hhmm(datos.inicio)}` : null, datos.asignado]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {datos.direccion && <p className="mt-0.5 text-xs text-tinta-400">{datos.direccion}</p>}
            <AvancePlanilla resumen={resumen} className="mt-2.5" />
          </div>

          {!editar && datos.estado === 'realizado' && (
            <p className="rounded-xl bg-navy-850 p-2.5 text-xs text-tinta-400">Ticket cerrado. Solo coordinación puede corregir la planilla.</p>
          )}

          <ul className="space-y-2">
            {items.map((it) => (
              <Item
                key={it.id}
                it={it}
                r={respuestas[it.id]}
                editar={editar}
                marcarFalta={marcarFalta}
                onCambio={(r) => {
                  setCambios(true);
                  setRespuestas((x) => ({ ...x, [it.id]: r }));
                }}
              />
            ))}
          </ul>

          <div>
            <label className="etiqueta" htmlFor="pl-obs">Observaciones</label>
            {editar ? (
              <textarea
                id="pl-obs"
                rows={3}
                className="campo"
                value={observaciones}
                maxLength={2000}
                onChange={(e) => {
                  setCambios(true);
                  setObservaciones(e.target.value);
                }}
                placeholder="Algo más que tenga que saber la empresa o el cliente"
              />
            ) : (
              <p className="whitespace-pre-line rounded-xl bg-navy-850 p-3 text-sm text-tinta-200">{observaciones || 'Sin observaciones.'}</p>
            )}
          </div>

          {datos.actualizado_en && (
            <p className="text-xs text-tinta-500">
              Última carga: {datos.actualizado_por || 'alguien del equipo'} · {new Date(datos.actualizado_en).toLocaleString('es-UY', { dateStyle: 'short', timeStyle: 'short' })}
            </p>
          )}
          {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
        </div>
      )}
    </Modal>
  );
}
