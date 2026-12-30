'use client';

import { useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import Modal from './Modal';
import { EnviosDelTicket } from './EnvioInformes';
import ArchivoListo from './ArchivoListo';
import FirmaCliente from './FirmaCliente';
import { BotonFoto, MiniFotos, VisorFoto } from './FotosPreventivo';
import { supabase } from '@/lib/supabase';
import { avisar } from '@/lib/avisos';
import { mensajeError } from '@/lib/util';
import { hhmm } from '@/lib/equipo';
import { puedeContactar } from '@/lib/empresa';
import { usePanel } from './PanelContext';
import { AVISO_SQL_36, UNIDADES, alerta, faltaSql36, numeroTexto, resumir, respondido, textoFechaCorta, textoRango } from '@/lib/preventivos';
import { armarInformePreventivo, quitarFotoPreventivo, subirFotoPreventivo, textoCantidad, urlsFirmadas } from '@/lib/informePreventivo';
import { cargarEquipos } from '@/lib/equipos';

const UNIDADES_MATERIAL = ['u', 'kg', 'g', 'L', 'ml', 'm', 'm²', 'cm', 'rollo', 'caja', 'bolsa', 'h', ...UNIDADES.filter((u) => !['L', 'm', 'cm', 'h'].includes(u))];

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

function Item({ it, r, editar, marcarFalta, onCambio, fotos = [], urls = {}, conFotos = false, onFotos, onVer, subiendo }) {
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
          ) : null}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {!mostrarDetalle && (
              <button type="button" className="text-xs font-bold text-menta-300" onClick={() => setVerDetalle(true)}>
                + Agregar detalle
              </button>
            )}
            {conFotos && (
              <BotonFoto className="flex items-center gap-1 text-xs font-bold text-menta-300" onArchivos={onFotos} disabled={subiendo}>
                <Icon name="camara" className="h-3.5 w-3.5" /> {fotos.length ? 'Otra foto' : 'Foto'}
              </BotonFoto>
            )}
          </div>
          <MiniFotos fotos={fotos} urls={urls} onVer={onVer} chicas />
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
          {fotos.length > 0 && (
            <div className="mt-2">
              <MiniFotos fotos={fotos} urls={urls} onVer={onVer} chicas />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** Materiales y productos usados en el mantenimiento */
function Materiales({ lista, editar, stock = [], onCambio }) {
  const set = (k, cambios) => onCambio(lista.map((m, i) => (i === k ? { ...m, ...cambios } : m)));
  return (
    <div className="space-y-2">
      {lista.length === 0 && !editar && stock.length === 0 && <p className="rounded-xl bg-navy-850 p-3 text-sm text-tinta-400">No se cargaron materiales.</p>}
      {lista.map((m, k) =>
        editar ? (
          <div key={k} className="flex items-center gap-1.5">
            <input className="campo min-w-0 flex-1" value={m.item} maxLength={120} onChange={(e) => set(k, { item: e.target.value })} placeholder="Material o producto" aria-label="Material" />
            <input className="campo w-16 shrink-0 px-2 text-center tabular-nums" inputMode="decimal" value={m.cantidad ?? ''} onChange={(e) => set(k, { cantidad: e.target.value.replace(/[^\d.,]/g, '') })} placeholder="Cant." aria-label="Cantidad" />
            <input className="campo w-16 shrink-0 px-2 text-center" list="unidades-material" value={m.unidad ?? ''} maxLength={12} onChange={(e) => set(k, { unidad: e.target.value })} placeholder="u" aria-label="Unidad" />
            <button type="button" className="shrink-0 rounded-full p-2 text-tinta-400 hover:bg-navy-800 hover:text-red-300" onClick={() => onCambio(lista.filter((_, i) => i !== k))} aria-label="Quitar material">
              <Icon name="borrar" className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div key={k} className="flex items-center justify-between gap-3 rounded-xl bg-navy-850 px-3 py-2 text-sm">
            <span className="min-w-0 font-semibold">{m.item}</span>
            <span className="shrink-0 font-bold tabular-nums text-tinta-200">{textoCantidad(m)}</span>
          </div>
        )
      )}
      {editar && (
        <>
          <datalist id="unidades-material">
            {UNIDADES_MATERIAL.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
          {lista.length < 100 && (
            <button type="button" className="btn btn-sec w-full py-2 text-sm font-bold" onClick={() => onCambio([...lista, { item: '', cantidad: '', unidad: '' }])}>
              + Agregar material o producto
            </button>
          )}
        </>
      )}
      {stock.length > 0 && (
        <div className="rounded-xl border border-navy-700 p-2.5">
          <p className="mb-1 text-xs font-bold uppercase tracking-wide text-tinta-400">Salió del stock para este trabajo</p>
          {stock.map((m, k) => (
            <p key={k} className="flex justify-between gap-3 text-sm">
              <span className="min-w-0">{m.item}</span>
              <span className="shrink-0 font-bold tabular-nums">{textoCantidad(m)}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

const sinVacios = (lista) => lista.filter((m) => String(m.item || '').trim());

/** Resumen de varios equipos (igual que la base): faltan con el código adelante */
function resumirEquipos(equipos, eq) {
  const total = { total: 0, completos: 0, alertas: 0, faltan: [] };
  equipos.forEach((e) => {
    const r = resumir(e.items || [], eq[e.id]?.respuestas || {});
    total.total += r.total;
    total.completos += r.completos;
    total.alertas += r.alertas;
    total.faltan.push(...r.faltan.map((f) => `${e.codigo}: ${f}`));
  });
  return total;
}

/** Elegir qué equipos del cliente revisa este ticket (coordinación) */
function ElegirEquipos({ abierto, cuenta, clienteId, actuales = [], onCerrar, onListo }) {
  const [lista, setLista] = useState(null);
  const [elegidos, setElegidos] = useState([]);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    if (!abierto) return;
    setError('');
    setElegidos(actuales);
    cargarEquipos(cuenta, clienteId).then(({ equipos, error: err }) => {
      if (err) setError(mensajeError(err));
      setLista(equipos.filter((e) => e.activo || actuales.includes(e.id)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, cuenta, clienteId]);
  if (!abierto) return null;
  async function guardar() {
    setGuardando(true);
    const { error: err } = await supabase.rpc('equipos_del_ticket', { p_turno: onListo.turnoId, p_equipos: elegidos });
    setGuardando(false);
    if (err) return setError(mensajeError(err));
    onListo.fn();
  }
  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo="Equipos de este ticket"
      pie={
        <button type="button" className="btn btn-menta w-full py-3 font-extrabold" onClick={guardar} disabled={guardando || lista === null}>
          <Icon name="check" /> {guardando ? 'Guardando…' : 'Listo'}
        </button>
      }
    >
      {lista === null ? (
        <p className="py-6 text-center text-tinta-400">Cargando…</p>
      ) : lista.length === 0 ? (
        <p className="rounded-xl bg-navy-850 p-3 text-sm text-tinta-300">{error || 'Este cliente no tiene equipos cargados. Cargalos desde su ficha (Clientes).'}</p>
      ) : (
        <div className="space-y-1.5">
          <p className="mb-2 text-sm text-tinta-300">Cada equipo elegido tiene su planilla. Los que ya tienen algo cargado no se pueden sacar.</p>
          {lista.map((e) => {
            const si = elegidos.includes(e.id);
            return (
              <button
                key={e.id}
                type="button"
                onClick={() => setElegidos((x) => (si ? x.filter((y) => y !== e.id) : [...x, e.id]))}
                className={`flex w-full items-center gap-3 rounded-xl border p-2.5 text-left ${si ? 'border-menta-400 bg-menta-500/10' : 'border-navy-700 bg-navy-850'}`}
              >
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded border ${si ? 'border-menta-400 bg-menta-400 text-navy-950' : 'border-tinta-500'}`}>
                  {si && <Icon name="check" className="h-3.5 w-3.5" />}
                </span>
                <span className="font-mono text-xs font-extrabold text-menta-200">{e.codigo}</span>
                <span className="min-w-0 flex-1 truncate text-sm">{e.nombre}</span>
              </button>
            );
          })}
          {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
        </div>
      )}
    </Modal>
  );
}

/**
 * Planilla de mantenimiento de un ticket: el operario tilda y carga los valores, saca fotos,
 * anota los materiales y el cliente firma; coordinación la ve y puede corregirla.
 * Con equipos (SQL 38) hay una planilla por equipo; la firma, los materiales y las fotos generales son de la visita.
 * onGuardado(resumen) · onFirmado({ firmado, sin_firma, firma_ruta })
 */
export default function PlanillaTrabajo({ turnoId, abierto = true, onCerrar, onGuardado, onFirmado }) {
  const contacto = puedeContactar(usePanel()); // Producción no le manda el informe al cliente
  const [datos, setDatos] = useState(null);
  const [respuestas, setRespuestas] = useState({});
  const [eq, setEq] = useState({}); // { [id del registro del equipo]: { respuestas, observaciones } }
  const [sel, setSel] = useState(null); // equipo elegido
  const [observaciones, setObservaciones] = useState('');
  const [materiales, setMateriales] = useState([]);
  const [fotos, setFotos] = useState([]);
  const [urls, setUrls] = useState({});
  const [firma, setFirma] = useState({});
  const [subiendo, setSubiendo] = useState(0);
  const [visor, setVisor] = useState(null);
  const [firmando, setFirmando] = useState(false);
  const [informe, setInforme] = useState(false);
  const [elegir, setElegir] = useState(false);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [marcarFalta, setMarcarFalta] = useState(false);
  const [cambios, setCambios] = useState(false);
  const [recargar, setRecargar] = useState(0);

  useEffect(() => {
    if (!abierto || !turnoId) return undefined;
    let vivo = true;
    setDatos(null);
    setError('');
    setMarcarFalta(false);
    setCambios(false);
    setVisor(null);
    supabase.rpc('planilla_de_turno', { p_turno: turnoId }).then(async ({ data, error: err }) => {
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
      setEq(Object.fromEntries((data.equipos || []).map((e) => [e.id, { respuestas: e.respuestas || {}, observaciones: e.observaciones || '' }])));
      setSel((x) => ((data.equipos || []).some((e) => e.id === x) ? x : data.equipos?.[0]?.id || null));
      setObservaciones(data.observaciones || '');
      setMateriales((data.materiales || []).map((m) => ({ ...m, cantidad: m.cantidad === null || m.cantidad === undefined ? '' : String(m.cantidad).replace('.', ',') })));
      setFotos(data.fotos || []);
      setFirma({ ruta: data.firma_ruta, nombre: data.firma_nombre, documento: data.firma_documento, en: data.firmado_en, motivo: data.sin_firma_motivo });
      const mapa = await urlsFirmadas([...(data.fotos || []).map((f) => f.ruta), data.firma_ruta]);
      if (vivo) setUrls(mapa);
    });
    return () => {
      vivo = false;
    };
  }, [abierto, turnoId, recargar]);

  const equipos = useMemo(() => datos?.equipos || [], [datos]);
  const conEquipos = equipos.length > 0;
  const items = useMemo(() => datos?.items || [], [datos]);
  const resumen = useMemo(() => (conEquipos ? resumirEquipos(equipos, eq) : resumir(items, respuestas)), [conEquipos, equipos, eq, items, respuestas]);

  if (!abierto) return null;
  const editar = !!datos?.puede_editar;
  // SQL 37: fotos, materiales y firma
  const conInforme = !!datos && !datos.vacio && Array.isArray(datos.fotos);
  const firmado = !!firma.ruta;
  const sinFirma = !firmado && !!firma.motivo;
  const actual = conEquipos ? equipos.find((e) => e.id === sel) || equipos[0] : null;
  const posActual = actual ? equipos.indexOf(actual) : -1;

  async function guardar() {
    setError('');
    setGuardando(true);
    const params = { p_turno: turnoId, p_respuestas: conEquipos ? {} : respuestas, p_observaciones: observaciones };
    if (conInforme) params.p_materiales = sinVacios(materiales).map((m) => ({ ...m, cantidad: String(m.cantidad ?? '').replace(',', '.') }));
    if (conEquipos) params.p_equipos = Object.fromEntries(equipos.map((e) => [e.id, { respuestas: eq[e.id]?.respuestas || {}, observaciones: eq[e.id]?.observaciones || '' }]));
    const { data, error: err } = await supabase.rpc('guardar_planilla_turno', params);
    setGuardando(false);
    if (err) return setError(mensajeError(err));
    avisar();
    setCambios(false);
    if ((data?.faltan || []).length) setMarcarFalta(true);
    onGuardado?.(data);
  }

  async function subir(archivos, item = null, registro = null) {
    setError('');
    for (const archivo of archivos) {
      setSubiendo((n) => n + 1);
      try {
        const foto = await subirFotoPreventivo({ cuenta: datos.cuenta, turnoId, archivo, item, registro });
        setFotos((x) => [...x, foto]);
        setUrls((u) => ({ ...u, [foto.ruta]: URL.createObjectURL(archivo) }));
      } catch (e) {
        setError(mensajeError(e));
        setSubiendo((n) => n - 1);
        break;
      }
      setSubiendo((n) => n - 1);
    }
    avisar();
  }

  async function quitarFoto(foto) {
    try {
      await quitarFotoPreventivo(turnoId, foto.id);
      setFotos((x) => x.filter((f) => f.id !== foto.id));
      setVisor(null);
    } catch (e) {
      setError(mensajeError(e));
      setVisor(null);
    }
  }

  async function notaFoto(foto, nota) {
    const { error: err } = await supabase.rpc('nota_foto_preventivo', { p_turno: turnoId, p_foto: foto.id, p_nota: nota });
    if (err) return setError(mensajeError(err));
    const limpia = nota.trim() || undefined;
    setFotos((x) => x.map((f) => (f.id === foto.id ? { ...f, nota: limpia } : f)));
    setVisor((v) => (v ? { ...v, nota: limpia } : v));
  }

  function cerrar() {
    if (cambios && editar && !window.confirm('Tenés cambios sin guardar en la planilla. ¿Salir igual?')) return;
    onCerrar?.();
  }

  const fecha = datos?.inicio ? new Date(datos.inicio) : null;
  const esDeEquipo = (f) => !!f.registro && equipos.some((e) => e.id === f.registro);
  const fotosGenerales = conEquipos ? fotos.filter((f) => !esDeEquipo(f)) : fotos.filter((f) => !f.item || !items.some((it) => it.id === f.item));
  const tituloFoto = (f) => {
    if (!f) return null;
    if (f.registro) {
      const e = equipos.find((x) => x.id === f.registro);
      if (e) return [e.codigo, f.item ? e.items.find((it) => it.id === f.item)?.titulo : null].filter(Boolean).join(' · ');
    }
    return f.item ? items.find((it) => it.id === f.item)?.titulo : null;
  };
  const resumenDe = (e) => resumir(e.items || [], eq[e.id]?.respuestas || {});

  const listaItems = (lista, resps, onResp, fotosDe, alSubir, prefijo = '') => (
    <ul className="space-y-2">
      {lista.map((it) => (
        <Item
          key={`${prefijo}${it.id}`}
          it={it}
          r={resps[it.id]}
          editar={editar}
          marcarFalta={marcarFalta}
          conFotos={conInforme}
          fotos={fotosDe(it)}
          urls={urls}
          subiendo={subiendo > 0}
          onFotos={(l) => alSubir(l, it.id)}
          onVer={setVisor}
          onCambio={(r) => {
            setCambios(true);
            onResp(it.id, r);
          }}
        />
      ))}
    </ul>
  );

  return (
    <>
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
              {resumen.faltan.length > 0 ? (
                <p className="text-center text-xs text-tinta-400">Podés guardar a medias. Para finalizar el ticket tienen que estar todos los marcados con *{conEquipos && equipos.length > 1 ? ' en todos los equipos' : ''}.</p>
              ) : conInforme && !firmado && !sinFirma ? (
                <p className="text-center text-xs text-tinta-400">Para finalizar el ticket falta la firma del cliente.</p>
              ) : null}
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
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold">{datos.cliente || 'Trabajo'}</p>
                  <p className="text-xs text-tinta-400">
                    {[datos.numero ? `Ticket Nº ${String(datos.numero).padStart(4, '0')}` : null, fecha ? `${textoFechaCorta(fecha)} ${hhmm(datos.inicio)}` : null, datos.asignado]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {datos.direccion && <p className="mt-0.5 text-xs text-tinta-400">{datos.direccion}</p>}
                </div>
                {conInforme && contacto && (
                  <button type="button" className="btn btn-sec shrink-0 px-3 py-1.5 text-xs font-bold" onClick={() => setInforme(true)} disabled={cambios} title={cambios ? 'Guardá la planilla primero' : 'Informe PDF para el cliente'}>
                    <Icon name="documento" className="h-4 w-4" /> Informe
                  </button>
                )}
              </div>
              <AvancePlanilla resumen={resumen} className="mt-2.5" />
              {conInforme && (
                <p className="mt-1.5 flex flex-wrap gap-x-3 text-xs font-semibold">
                  <span className="text-tinta-400">
                    <Icon name="camara" className="mr-0.5 inline h-3.5 w-3.5" /> {fotos.length} foto{fotos.length === 1 ? '' : 's'}
                  </span>
                  <span className={firmado ? 'text-menta-300' : sinFirma ? 'text-tinta-300' : 'text-amber-300'}>
                    {firmado ? `✓ Firmó ${firma.nombre}` : sinFirma ? 'Sin firma (con motivo)' : 'Falta la firma del cliente'}
                  </span>
                </p>
              )}
            </div>

            {!editar && datos.estado === 'realizado' && (
              <p className="rounded-xl bg-navy-850 p-2.5 text-xs text-tinta-400">Ticket cerrado. Solo coordinación puede corregir la planilla.</p>
            )}

            {conEquipos ? (
              <>
                {/* Un botón por equipo: verde completo, ámbar le falta, rojo con alertas */}
                <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
                  {equipos.map((e) => {
                    const r = resumenDe(e);
                    const completo = r.faltan.length === 0;
                    return (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => setSel(e.id)}
                        aria-pressed={actual?.id === e.id}
                        className={`shrink-0 rounded-xl border px-3 py-1.5 text-left ${actual?.id === e.id ? 'border-menta-400 bg-menta-500/10' : 'border-navy-700 bg-navy-850'}`}
                      >
                        <span className="block font-mono text-xs font-extrabold text-menta-200">{e.codigo}</span>
                        <span className={`block text-[11px] font-bold ${r.alertas ? 'text-red-300' : completo ? 'text-menta-300' : 'text-amber-300'}`}>
                          {r.alertas ? `${r.alertas} alerta${r.alertas === 1 ? '' : 's'}` : completo ? '✓ Completo' : `${r.completos}/${r.total}`}
                        </span>
                      </button>
                    );
                  })}
                  {datos.puede_cambiar_equipos && (
                    <button type="button" className="shrink-0 rounded-xl border border-dashed border-navy-600 px-3 py-1.5 text-xs font-bold text-tinta-300" onClick={() => setElegir(true)} disabled={cambios} title={cambios ? 'Guardá la planilla primero' : 'Elegir equipos'}>
                      <Icon name="editar" className="mr-1 inline h-3.5 w-3.5" /> Equipos
                    </button>
                  )}
                </div>

                {actual && (
                  <div className="space-y-2.5 rounded-2xl border border-navy-700 p-3">
                    <div>
                      <p className="font-bold">
                        <span className="mr-1.5 rounded-lg bg-navy-700 px-2 py-0.5 font-mono text-xs font-extrabold text-menta-200">{actual.codigo}</span>
                        {actual.equipo}
                      </p>
                      <p className="mt-1 text-xs text-tinta-400">
                        {[actual.tipo, actual.ubicacion, actual.marca, actual.modelo, `Planilla: ${actual.nombre}`].filter(Boolean).join(' · ')}
                      </p>
                      <AvancePlanilla resumen={resumenDe(actual)} className="mt-2" />
                    </div>
                    {(actual.items || []).length === 0 ? (
                      <p className="rounded-xl bg-navy-850 p-3 text-sm text-tinta-400">Este equipo no tiene planilla de control: elegile una en su ficha (Clientes) o en su tipo de equipo.</p>
                    ) : (
                      listaItems(
                        actual.items,
                        eq[actual.id]?.respuestas || {},
                        (itemId, r) => setEq((x) => ({ ...x, [actual.id]: { ...(x[actual.id] || {}), respuestas: { ...(x[actual.id]?.respuestas || {}), [itemId]: r } } })),
                        (it) => fotos.filter((f) => f.registro === actual.id && f.item === it.id),
                        (l, itemId) => subir(l, itemId, actual.id),
                        `${actual.id}-`
                      )
                    )}
                    <div>
                      <label className="etiqueta" htmlFor="pl-obs-eq">Observaciones de {actual.codigo}</label>
                      {editar ? (
                        <textarea
                          id="pl-obs-eq"
                          rows={2}
                          className="campo"
                          value={eq[actual.id]?.observaciones || ''}
                          maxLength={2000}
                          onChange={(e) => {
                            setCambios(true);
                            const v = e.target.value;
                            setEq((x) => ({ ...x, [actual.id]: { ...(x[actual.id] || {}), observaciones: v } }));
                          }}
                          placeholder="Lo que viste o hiciste en este equipo"
                        />
                      ) : (
                        <p className="whitespace-pre-line rounded-xl bg-navy-850 p-3 text-sm text-tinta-200">{eq[actual.id]?.observaciones || 'Sin observaciones.'}</p>
                      )}
                    </div>
                    {conInforme && (
                      <div>
                        <MiniFotos fotos={fotos.filter((f) => f.registro === actual.id && !f.item)} urls={urls} onVer={setVisor} />
                        {editar && (
                          <BotonFoto className="btn btn-sec mt-2 w-full py-2 text-sm font-bold" onArchivos={(l) => subir(l, null, actual.id)} maximo={40 - fotos.length} disabled={subiendo > 0 || fotos.length >= 40}>
                            <Icon name="camara" className="h-4 w-4" /> Fotos de {actual.codigo}
                          </BotonFoto>
                        )}
                      </div>
                    )}
                    {equipos.length > 1 && (
                      <div className="flex justify-between gap-2 text-sm font-bold">
                        <button type="button" className="text-tinta-300 disabled:opacity-30" onClick={() => setSel(equipos[posActual - 1]?.id)} disabled={posActual <= 0}>
                          ← {equipos[posActual - 1]?.codigo || ''}
                        </button>
                        <button type="button" className="text-menta-300 disabled:opacity-30" onClick={() => setSel(equipos[posActual + 1]?.id)} disabled={posActual >= equipos.length - 1}>
                          {equipos[posActual + 1]?.codigo || ''} →
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
                {items.length === 0 && datos.puede_cambiar_equipos && (
                  <button type="button" className="btn btn-sec w-full py-2.5 text-sm font-bold" onClick={() => setElegir(true)}>
                    <Icon name="mas" className="h-4 w-4" /> Elegir los equipos que se revisan
                  </button>
                )}
                {listaItems(
                  items,
                  respuestas,
                  (itemId, r) => setRespuestas((x) => ({ ...x, [itemId]: r })),
                  (it) => fotos.filter((f) => f.item === it.id),
                  (l, itemId) => subir(l, itemId)
                )}
              </>
            )}

            <div>
              <label className="etiqueta" htmlFor="pl-obs">{conEquipos ? 'Observaciones generales' : 'Observaciones'}</label>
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

            {conInforme && (
              <>
                <div>
                  <p className="etiqueta">Materiales y productos usados</p>
                  <Materiales
                    lista={materiales}
                    editar={editar}
                    stock={datos.stock_usado || []}
                    onCambio={(l) => {
                      setCambios(true);
                      setMateriales(l);
                    }}
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <p className="etiqueta mb-0">{conEquipos ? 'Fotos generales de la visita' : 'Fotos de evidencia'}</p>
                    {subiendo > 0 && <span className="text-xs font-semibold text-menta-300">Subiendo {subiendo}…</span>}
                  </div>
                  <MiniFotos fotos={fotosGenerales} urls={urls} onVer={setVisor} />
                  {editar ? (
                    <BotonFoto className="btn btn-sec mt-2 w-full py-2.5 text-sm font-bold" onArchivos={(l) => subir(l)} maximo={40 - fotos.length} disabled={subiendo > 0 || fotos.length >= 40}>
                      <Icon name="camara" className="h-4 w-4" /> {fotos.length >= 40 ? 'Llegaste a 40 fotos' : 'Sacar fotos'}
                    </BotonFoto>
                  ) : (
                    fotosGenerales.length === 0 && <p className="rounded-xl bg-navy-850 p-3 text-sm text-tinta-400">Sin fotos generales.</p>
                  )}
                  {editar && <p className="mt-1 text-xs text-tinta-500">Antes y después, el equipo funcionando, el valor en el instrumento… Para la foto de un control usá el botón “Foto” de ese control.</p>}
                </div>

                <div className={`rounded-2xl border p-3 ${firmado || sinFirma ? 'border-navy-700 bg-navy-850' : 'border-amber-400/50 bg-amber-400/5'}`}>
                  <p className="text-sm font-bold">Firma del cliente</p>
                  {firmado ? (
                    <div className="mt-2 flex items-center gap-3">
                      <div className="grid h-20 w-36 shrink-0 place-items-center rounded-xl bg-white p-1">
                        {urls[firma.ruta] ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={urls[firma.ruta]} alt={`Firma de ${firma.nombre}`} className="max-h-full max-w-full object-contain" />
                        ) : (
                          <span className="text-xs text-slate-400">Firma</span>
                        )}
                      </div>
                      <div className="min-w-0 text-sm">
                        <p className="font-bold">{firma.nombre}</p>
                        {firma.documento && <p className="text-xs text-tinta-400">Doc. {firma.documento}</p>}
                        {firma.en && <p className="text-xs text-tinta-400">{new Date(firma.en).toLocaleString('es-UY', { dateStyle: 'short', timeStyle: 'short' })}</p>}
                      </div>
                    </div>
                  ) : sinFirma ? (
                    <p className="mt-1 text-sm text-tinta-300">No firmó: {firma.motivo}</p>
                  ) : (
                    <p className="mt-1 text-sm text-amber-200">{editar ? 'Al terminar, pasale el celular al cliente para que firme. Sin firma no se cierra el ticket.' : 'Todavía no firmó.'}</p>
                  )}
                  {editar && (
                    <button type="button" className={`btn mt-2.5 w-full py-2.5 font-bold ${firmado || sinFirma ? 'btn-sec' : 'bg-amber-400 text-navy-950 hover:bg-amber-300'}`} onClick={() => setFirmando(true)}>
                      <Icon name="editar" className="h-4 w-4" /> {firmado ? 'Volver a firmar' : sinFirma ? 'Que firme ahora' : 'Firma del cliente'}
                    </button>
                  )}
                </div>
              </>
            )}

            {datos.estado === 'realizado' && datos.puede_editar && <EnviosDelTicket turnoId={turnoId} />}
            {datos.actualizado_en && (
              <p className="text-xs text-tinta-500">
                Última carga: {datos.actualizado_por || 'alguien del equipo'} · {new Date(datos.actualizado_en).toLocaleString('es-UY', { dateStyle: 'short', timeStyle: 'short' })}
              </p>
            )}
            {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
          </div>
        )}
      </Modal>

      <VisorFoto foto={visor} url={visor ? urls[visor.ruta] : null} titulo={tituloFoto(visor)} editar={editar} onCerrar={() => setVisor(null)} onQuitar={quitarFoto} onNota={notaFoto} />

      <FirmaCliente
        abierto={firmando}
        cuenta={datos?.cuenta}
        turnoId={turnoId}
        anterior={firma.ruta}
        cliente={datos?.cliente}
        onCerrar={() => setFirmando(false)}
        onListo={async (r) => {
          setFirmando(false);
          setFirma({ ruta: r.firma_ruta, nombre: r.firma_nombre, documento: r.firma_documento, en: r.firmado_en || new Date().toISOString(), motivo: r.sin_firma_motivo });
          if (r.firma_ruta) {
            const mapa = await urlsFirmadas([r.firma_ruta]);
            setUrls((u) => ({ ...u, ...mapa }));
          }
          onFirmado?.({ firmado: !!r.firma_ruta, sin_firma: !!r.sin_firma_motivo, firma_ruta: r.firma_ruta || null });
        }}
      />

      <ElegirEquipos
        abierto={elegir}
        cuenta={datos?.cuenta}
        clienteId={datos?.cliente_id}
        actuales={equipos.map((e) => e.equipo_id).filter(Boolean)}
        onCerrar={() => setElegir(false)}
        onListo={{
          turnoId,
          fn: () => {
            setElegir(false);
            setRecargar((n) => n + 1);
          },
        }}
      />

      <ArchivoListo
        abierto={informe}
        titulo="Informe para el cliente"
        ayuda={datos?.estado === 'realizado' ? 'Mandáselo al cliente por WhatsApp o mail.' : 'El ticket todavía está abierto: el PDF sale como BORRADOR.'}
        textoCompartir={`Informe de mantenimiento${datos?.cliente ? ` · ${datos.cliente}` : ''}`}
        armar={(op) => armarInformePreventivo(turnoId, op).then((r) => r.archivo)}
        onCerrar={() => setInforme(false)}
      />
    </>
  );
}
