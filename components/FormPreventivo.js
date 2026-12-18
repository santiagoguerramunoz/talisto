'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import Modal from './Modal';
import { usePanel } from './PanelContext';
import { supabase } from '@/lib/supabase';
import { avisar } from '@/lib/avisos';
import { combinar, DIA_LETRA, fechaISO, SEMANA_ORDEN, sumarDias } from '@/lib/fechas';
import { useEquipoAsignable } from '@/lib/equipo';
import { mensajeError } from '@/lib/util';
import { AVISO_SQL_36, faltaSql36, proximasFechas, textoFechaCorta, textoFrecuencia } from '@/lib/preventivos';
import { cargarEquipos } from '@/lib/equipos';
import FormEquipo from './FormEquipo';

const DURACIONES = [
  [30, '30 min'],
  [60, '1 h'],
  [90, '1 h 30'],
  [120, '2 h'],
  [180, '3 h'],
  [240, '4 h'],
  [480, 'Día entero'],
];
const FRECUENCIAS = [
  ['semanal', 'Semanal'],
  ['mensual', 'Mensual'],
  ['dias', 'Cada N días'],
];

function Contador({ valor, min = 1, max = 60, onChange, sufijo }) {
  const v = Number(valor) || min;
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" className="grid h-9 w-9 place-items-center rounded-xl bg-navy-700 text-lg font-bold disabled:opacity-40" onClick={() => onChange(Math.max(min, v - 1))} disabled={v <= min} aria-label="Menos">
        −
      </button>
      <span className="min-w-8 text-center text-lg font-extrabold tabular-nums">{v}</span>
      <button type="button" className="grid h-9 w-9 place-items-center rounded-xl bg-navy-700 text-lg font-bold disabled:opacity-40" onClick={() => onChange(Math.min(max, v + 1))} disabled={v >= max} aria-label="Más">
        +
      </button>
      {sufijo && <span className="text-sm text-tinta-300">{sufijo}</span>}
    </div>
  );
}

/**
 * Ticket de Mantenimiento programado: una sola vez o con repetición
 * (todos los sábados, cada 2 sábados, todos los 15 de cada mes, cada N días).
 */
export default function FormPreventivo({ abierto, cuenta, programacion = null, inicial = null, onCerrar, onGuardado }) {
  const panel = usePanel();
  const equipo = useEquipoAsignable();
  const [clientes, setClientes] = useState([]);
  const [planillas, setPlanillas] = useState([]);
  const [f, setF] = useState(null);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [hecho, setHecho] = useState(null);
  // Equipos del cliente (SQL 38): null = todavía no se corrió el SQL (se programa como antes)
  const [equiposCli, setEquiposCli] = useState(null);
  const [nuevoEquipo, setNuevoEquipo] = useState(false);
  const esDueno = panel?.yo?.id === cuenta;

  useEffect(() => {
    if (!abierto) {
      setF(null);
      return;
    }
    setError('');
    setHecho(null);
    supabase
      .from('clientes')
      .select('id, nombre, es_empresa, direcciones(id, etiqueta, direccion)')
      .eq('profesional_id', cuenta)
      .order('nombre')
      .then(({ data }) => setClientes(data || []));
    supabase
      .from('planillas')
      .select('id, nombre, activa, items')
      .eq('profesional_id', cuenta)
      .order('nombre')
      .then(({ data, error: err }) => {
        if (err && faltaSql36(err)) setError(AVISO_SQL_36);
        setPlanillas(data || []);
      });
    const p = programacion;
    const manana = fechaISO(sumarDias(new Date(), 1));
    setF({
      modo: p ? 'repite' : inicial?.modo || 'repite',
      cliente_id: p?.cliente_id || inicial?.cliente_id || '',
      direccion_id: p?.direccion_id || '',
      planilla_id: p?.planilla_id || '',
      equipos: (p?.equipos || []).map((e) => e.id),
      asignado_a: p?.asignado_a || '',
      notas: p?.notas || '',
      frecuencia: p?.frecuencia || 'semanal',
      cada: p?.cada || 1,
      dias: (p?.dias || [6]).map(Number),
      dia_mes: p?.dia_mes || new Date().getDate(),
      hora: p?.hora || '09:00',
      minutos: p?.minutos || 60,
      desde: p?.desde || fechaISO(new Date()),
      hasta: p?.hasta || '',
      anticipacion: p?.anticipacion ?? 7,
      activo: p ? p.activo !== false : true,
      fecha: inicial?.fecha || manana,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, programacion?.id]);

  const cliente = useMemo(() => clientes.find((c) => c.id === f?.cliente_id), [clientes, f?.cliente_id]);
  // la primera dirección del cliente, si no eligió
  useEffect(() => {
    if (!f || !cliente || f.direccion_id) return;
    if (cliente.direcciones?.[0]) setF((x) => ({ ...x, direccion_id: cliente.direcciones[0].id }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente]);

  // los equipos del cliente elegido
  useEffect(() => {
    if (!abierto || !f?.cliente_id) {
      setEquiposCli((x) => (x === null ? null : []));
      return;
    }
    cargarEquipos(cuenta, f.cliente_id).then(({ equipos, error: err }) => setEquiposCli(err ? null : equipos));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, cuenta, f?.cliente_id]);

  const proximas = useMemo(() => (f && f.modo === 'repite' ? proximasFechas(f, 4) : []), [f]);

  if (!abierto || !f) return null;
  const set = (c) => setF((x) => ({ ...x, ...c }));
  const operarios = (equipo.equipo || []).filter((p) => p.trabaja || p.usuario_id === f.asignado_a);
  const elegibles = planillas.filter((p) => p.activa || p.id === f.planilla_id);
  const repite = f.modo === 'repite';

  function alternarDia(d) {
    const dias = f.dias.includes(d) ? f.dias.filter((x) => x !== d) : [...f.dias, d];
    set({ dias });
  }

  async function guardar() {
    setError('');
    if (!f.cliente_id) return setError('Elegí el cliente.');
    const conEquipos = equiposCli !== null;
    if (!f.planilla_id && !(conEquipos && f.equipos.length) && !window.confirm('No elegiste equipos ni planilla: el operario no va a tener nada para tildar ni valores para cargar. ¿Seguir igual?')) return;
    setGuardando(true);
    if (!repite) {
      const { data, error: err } = await supabase.rpc('generar_ticket_preventivo', {
        p_cuenta: cuenta,
        p_planilla: f.planilla_id || null,
        p_cliente: f.cliente_id,
        p_direccion_id: f.direccion_id || null,
        p_inicio: combinar(f.fecha, f.hora).toISOString(),
        p_minutos: Number(f.minutos) || 60,
        p_asignado: f.asignado_a || null,
        p_titulo: 'Mantenimiento programado',
        p_pedido: f.notas.trim() || null,
        ...(conEquipos ? { p_equipos: f.equipos } : {}),
      });
      setGuardando(false);
      if (err) return setError(faltaSql36(err) ? AVISO_SQL_36 : mensajeError(err));
      avisar();
      return setHecho({ suelto: true, numero: data?.numero, estado: data?.estado });
    }
    if (f.frecuencia === 'semanal' && !f.dias.length) {
      setGuardando(false);
      return setError('Elegí al menos un día de la semana.');
    }
    const { data, error: err } = await supabase.rpc('guardar_preventivo', {
      p_cuenta: cuenta,
      p_id: programacion?.id || null,
      p: {
        cliente_id: f.cliente_id,
        direccion_id: f.direccion_id || null,
        planilla_id: f.planilla_id || null,
        asignado_a: f.asignado_a || null,
        notas: f.notas.trim() || null,
        frecuencia: f.frecuencia,
        cada: Number(f.cada) || 1,
        dias: f.dias,
        dia_mes: Number(f.dia_mes) || 1,
        hora: f.hora,
        minutos: Number(f.minutos) || 60,
        desde: f.desde,
        hasta: f.hasta || null,
        anticipacion: Number(f.anticipacion) || 0,
        activo: f.activo,
        ...(conEquipos ? { equipos: f.equipos } : {}),
      },
    });
    setGuardando(false);
    if (err) return setError(faltaSql36(err) ? AVISO_SQL_36 : mensajeError(err));
    avisar();
    setHecho({ creados: data?.creados || 0, reemplazados: data?.reemplazados || 0 });
  }

  async function borrar() {
    if (!programacion?.id) return;
    if (!window.confirm('¿Borrar esta programación? Se borran los tickets que ya estaban creados y todavía no se hicieron. Los hechos quedan con su planilla.')) return;
    setGuardando(true);
    const { error: err } = await supabase.rpc('borrar_preventivo', { p_id: programacion.id });
    setGuardando(false);
    if (err) return setError(mensajeError(err));
    avisar();
    onGuardado?.();
    onCerrar();
  }

  if (hecho) {
    return (
      <Modal
        abierto
        onCerrar={() => (onGuardado?.(), onCerrar())}
        titulo="Listo"
        pie={
          <button type="button" className="btn btn-menta w-full" onClick={() => (onGuardado?.(), onCerrar())}>
            Listo
          </button>
        }
      >
        <div className="flex items-start gap-3 rounded-2xl border border-menta-500/40 bg-menta-500/10 p-4">
          <Icon name="check" className="mt-0.5 h-6 w-6 shrink-0 text-menta-300" />
          <p className="text-sm text-tinta-100">
            {hecho.suelto ? (
              <>
                <b className="block text-lg">Ticket Nº {String(hecho.numero || 0).padStart(4, '0')}</b>
                {hecho.estado === 'por_agendar'
                  ? 'Quedó por agendar: coordinación ya recibió el aviso.'
                  : f.asignado_a
                    ? 'Quedó agendado y la persona asignada recibió el aviso.'
                    : 'Quedó agendado, sin asignar.'}
              </>
            ) : (
              <>
                <b className="block text-lg">{textoFrecuencia(f)} a las {f.hora}</b>
                {!f.activo
                  ? 'La programación quedó pausada: no se crean tickets nuevos.'
                  : hecho.creados > 0
                    ? `Se ${hecho.creados === 1 ? 'creó 1 ticket' : `crearon ${hecho.creados} tickets`} (los de los próximos ${f.anticipacion} días). Los siguientes se crean solos.`
                    : `Los tickets se crean solos ${f.anticipacion} días antes de cada fecha.`}
                {hecho.reemplazados > 0 && ` Se rehicieron ${hecho.reemplazados} que todavía no se habían empezado.`}
              </>
            )}
          </p>
        </div>
      </Modal>
    );
  }

  return (
    <>
    <Modal
      abierto
      onCerrar={() => !guardando && onCerrar()}
      titulo={programacion ? 'Editar mantenimiento programado' : 'Mantenimiento programado'}
      pie={
        <div className="flex gap-2">
          {programacion?.id && (
            <button type="button" className="btn btn-peligro px-3" onClick={borrar} disabled={guardando} aria-label="Borrar programación">
              <Icon name="borrar" />
            </button>
          )}
          <button type="button" className="btn btn-menta flex-1 py-3 font-extrabold" onClick={guardar} disabled={guardando}>
            <Icon name={repite ? 'repetir' : 'maletin'} className="h-5 w-5" />
            {guardando ? 'Guardando…' : programacion ? 'Guardar cambios' : repite ? 'Programar' : 'Generar ticket'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {!programacion && (
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-navy-850 p-1.5">
            {[
              ['repite', 'Se repite'],
              ['una', 'Una sola vez'],
            ].map(([v, t]) => (
              <button key={v} type="button" onClick={() => set({ modo: v })} className={`rounded-xl py-2 text-sm font-bold ${f.modo === v ? 'bg-navy-700 text-tinta-100' : 'text-tinta-400'}`}>
                {t}
              </button>
            ))}
          </div>
        )}

        {/* Cliente y lugar */}
        <section className="space-y-2">
          <label className="etiqueta" htmlFor="fp-cli">Cliente</label>
          <select id="fp-cli" className="campo" value={f.cliente_id} onChange={(e) => set({ cliente_id: e.target.value, direccion_id: '', equipos: [] })}>
            <option value="">— Elegí el cliente —</option>
            {clientes.map((c) => (
              <option key={c.id} value={c.id}>{c.nombre}{c.es_empresa ? ' (empresa)' : ''}</option>
            ))}
          </select>
          {cliente &&
            (cliente.direcciones?.length ? (
              <select className="campo" value={f.direccion_id} onChange={(e) => set({ direccion_id: e.target.value })} aria-label="Dirección">
                {cliente.direcciones.map((d) => (
                  <option key={d.id} value={d.id}>{d.etiqueta ? `${d.etiqueta}: ` : ''}{d.direccion}</option>
                ))}
                <option value="">Sin dirección</option>
              </select>
            ) : (
              <p className="text-xs text-tinta-400">
                Este cliente no tiene direcciones.{' '}
                <Link href={`/panel/clientes/${cliente.id}`} className="font-bold text-menta-300">Agregá una en su ficha</Link> para que el operario la vea en el mapa.
              </p>
            ))}
          {!clientes.length && (
            <p className="text-xs text-tinta-400">
              Todavía no hay clientes. <Link href="/panel/clientes" className="font-bold text-menta-300">Cargalos en Clientes</Link>.
            </p>
          )}
        </section>

        {/* Equipos (SQL 38): cada uno con su planilla */}
        {equiposCli !== null && f.cliente_id && (
          <section className="space-y-1.5">
            <p className="etiqueta">Equipos que se revisan</p>
            {equiposCli.filter((e) => e.activo || f.equipos.includes(e.id)).length === 0 ? (
              <p className="rounded-xl bg-navy-850 p-3 text-xs text-tinta-300">Este cliente todavía no tiene equipos cargados.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {equiposCli
                  .filter((e) => e.activo || f.equipos.includes(e.id))
                  .map((e) => {
                    const si = f.equipos.includes(e.id);
                    return (
                      <button
                        key={e.id}
                        type="button"
                        className={`chip ${si ? 'chip-activo' : ''}`}
                        onClick={() => set({ equipos: si ? f.equipos.filter((x) => x !== e.id) : [...f.equipos, e.id] })}
                        aria-pressed={si}
                        title={[e.nombre, e.ubicacion, e.planilla ? `Planilla: ${e.planilla}` : 'Sin planilla propia'].filter(Boolean).join(' · ')}
                      >
                        <b className="font-mono">{e.codigo}</b> {e.nombre}
                      </button>
                    );
                  })}
              </div>
            )}
            <button type="button" className="text-xs font-bold text-menta-300" onClick={() => setNuevoEquipo(true)}>
              + Cargar un equipo nuevo
            </button>
            {f.equipos.length > 0 && <p className="text-xs text-tinta-500">Cada equipo lleva su planilla (la suya o la de su tipo). La de abajo es para los que no tienen.</p>}
          </section>
        )}

        {/* Planilla */}
        <section className="space-y-1.5">
          <label className="etiqueta" htmlFor="fp-pla">{equiposCli !== null && f.equipos.length ? 'Planilla para los equipos que no tienen una' : 'Planilla de control'}</label>
          <select id="fp-pla" className="campo" value={f.planilla_id} onChange={(e) => set({ planilla_id: e.target.value })}>
            <option value="">— Sin planilla —</option>
            {elegibles.map((p) => (
              <option key={p.id} value={p.id}>{p.nombre} ({(p.items || []).length} ítems)</option>
            ))}
          </select>
          {!planillas.length && (
            <p className="text-xs text-tinta-400">
              {esDueno ? (
                <>
                  Todavía no armaste planillas.{' '}
                  <Link href="/panel/preventivos?tab=planillas" className="font-bold text-menta-300" onClick={onCerrar}>Armar la primera</Link> (con modelos por rubro).
                </>
              ) : (
                'Las planillas las arma la cuenta principal de la empresa.'
              )}
            </p>
          )}
        </section>

        {/* Quién */}
        {equipo.hayEquipo && equipo.disponible && (
          <section>
            <label className="etiqueta" htmlFor="fp-op">Operario</label>
            <select id="fp-op" className="campo" value={f.asignado_a} onChange={(e) => set({ asignado_a: e.target.value })}>
              <option value="">Sin asignar (lo asigna coordinación)</option>
              {operarios.map((p) => (
                <option key={p.usuario_id} value={p.usuario_id}>{p.nombre.replace(' (cuenta principal)', '')}</option>
              ))}
            </select>
          </section>
        )}

        {/* Cuándo */}
        {repite ? (
          <section className="space-y-3 rounded-2xl border border-navy-700 p-3">
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-navy-850 p-1">
              {FRECUENCIAS.map(([v, t]) => (
                <button key={v} type="button" onClick={() => set({ frecuencia: v, cada: 1 })} className={`rounded-lg py-1.5 text-xs font-bold ${f.frecuencia === v ? 'bg-navy-700 text-tinta-100' : 'text-tinta-400'}`}>
                  {t}
                </button>
              ))}
            </div>

            {f.frecuencia === 'semanal' && (
              <>
                <div className="grid grid-cols-7 gap-1">
                  {SEMANA_ORDEN.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => alternarDia(d)}
                      aria-pressed={f.dias.includes(d)}
                      className={`rounded-xl py-2 text-sm font-extrabold ${f.dias.includes(d) ? 'bg-menta-500 text-navy-950' : 'bg-navy-850 text-tinta-400'}`}
                    >
                      {DIA_LETRA[d]}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm text-tinta-300">
                  Cada <Contador valor={f.cada} max={12} onChange={(cada) => set({ cada })} sufijo={Number(f.cada) === 1 ? 'semana' : 'semanas'} />
                </div>
              </>
            )}
            {f.frecuencia === 'mensual' && (
              <div className="space-y-2 text-sm text-tinta-300">
                <div className="flex flex-wrap items-center gap-2">
                  El día <Contador valor={f.dia_mes} max={31} onChange={(dia_mes) => set({ dia_mes })} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  Cada <Contador valor={f.cada} max={12} onChange={(cada) => set({ cada })} sufijo={Number(f.cada) === 1 ? 'mes' : 'meses'} />
                </div>
                {Number(f.dia_mes) >= 29 && <p className="text-xs text-tinta-500">En los meses más cortos va el último día.</p>}
              </div>
            )}
            {f.frecuencia === 'dias' && (
              <div className="flex flex-wrap items-center gap-2 text-sm text-tinta-300">
                Cada <Contador valor={f.cada} max={60} onChange={(cada) => set({ cada })} sufijo="días" />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <input type="time" step="900" className="campo min-w-0" value={f.hora} onChange={(e) => e.target.value && set({ hora: e.target.value })} aria-label="Hora" />
              <select className="campo min-w-0" value={f.minutos} onChange={(e) => set({ minutos: Number(e.target.value) })} aria-label="Duración">
                {DURACIONES.map(([m, t]) => (
                  <option key={m} value={m}>{t}</option>
                ))}
              </select>
              <label className="text-[11px] font-bold text-tinta-400">
                Empieza
                <input type="date" className="campo mt-0.5 min-w-0" value={f.desde} onChange={(e) => e.target.value && set({ desde: e.target.value })} />
              </label>
              <label className="text-[11px] font-bold text-tinta-400">
                Termina (opcional)
                <input type="date" className="campo mt-0.5 min-w-0" value={f.hasta} min={f.desde} onChange={(e) => set({ hasta: e.target.value })} />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-sm text-tinta-300">
              Crear cada ticket <Contador valor={f.anticipacion} min={0} max={60} onChange={(anticipacion) => set({ anticipacion })} sufijo="días antes" />
            </div>

            <div className="rounded-xl bg-menta-500/10 p-2.5 text-sm">
              <b className="text-menta-200">{textoFrecuencia(f)} · {f.hora}</b>
              <p className="mt-0.5 text-xs text-tinta-300">
                {proximas.length ? `Próximos: ${proximas.map(textoFechaCorta).join(' · ')}` : 'No hay fechas en ese rango.'}
              </p>
            </div>

            {programacion && (
              <label className="flex items-start gap-3 rounded-xl bg-navy-850 p-3 text-sm">
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#2cc79b]" checked={f.activo} onChange={(e) => set({ activo: e.target.checked })} />
                <span>
                  <b className="text-tinta-100">Activa</b>
                  <span className="block text-tinta-400">Pausada no crea tickets nuevos y saca los que estaban creados y todavía no se hicieron.</span>
                </span>
              </label>
            )}
            {programacion && <p className="text-xs text-tinta-500">Al guardar cambios, los tickets futuros que nadie empezó se rehacen con lo nuevo.</p>}
          </section>
        ) : (
          <section className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_7rem_7rem]">
            <input type="date" className="campo col-span-2 min-w-0 sm:col-span-1" value={f.fecha} onChange={(e) => e.target.value && set({ fecha: e.target.value })} aria-label="Día" />
            <input type="time" step="900" className="campo min-w-0" value={f.hora} onChange={(e) => e.target.value && set({ hora: e.target.value })} aria-label="Hora" />
            <select className="campo min-w-0" value={f.minutos} onChange={(e) => set({ minutos: Number(e.target.value) })} aria-label="Duración">
              {DURACIONES.map(([m, t]) => (
                <option key={m} value={m}>{t}</option>
              ))}
            </select>
          </section>
        )}

        <section>
          <label className="etiqueta" htmlFor="fp-notas">Indicaciones para el operario</label>
          <textarea id="fp-notas" rows={2} className="campo" value={f.notas} onChange={(e) => set({ notas: e.target.value })} maxLength={2000} placeholder="Ej. Pedir la llave en portería. Revisar también la bomba del sótano." />
          <p className="mt-1 text-xs text-tinta-500">La tarea es siempre "Mantenimiento programado"{f.equipos?.length ? ' con la planilla de cada equipo' : f.planilla_id ? ' con su planilla' : ''}.</p>
        </section>

        {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      </div>
    </Modal>
    <FormEquipo
      abierto={nuevoEquipo}
      cuenta={cuenta}
      cliente={cliente}
      onCerrar={() => setNuevoEquipo(false)}
      onGuardado={async (r) => {
        setNuevoEquipo(false);
        const { equipos } = await cargarEquipos(cuenta, f.cliente_id);
        setEquiposCli(equipos);
        if (r?.id) setF((x) => ({ ...x, equipos: [...x.equipos, r.id] }));
      }}
    />
    </>
  );
}