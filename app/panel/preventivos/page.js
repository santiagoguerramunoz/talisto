'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from '@/components/Icon';
import BloqueoPlan from '@/components/BloqueoPlan';
import EditorPlanilla from '@/components/EditorPlanilla';
import FormPreventivo from '@/components/FormPreventivo';
import PlanillaTrabajo, { AvancePlanilla } from '@/components/PlanillaTrabajo';
import ArchivoListo from '@/components/ArchivoListo';
import ExcelMantenimientos from '@/components/ExcelMantenimientos';
import EnvioInformes from '@/components/EnvioInformes';
import EquiposEmpresa from '@/components/EquiposEmpresa';
import { usePanel } from '@/components/PanelContext';
import { supabase } from '@/lib/supabase';
import { esBusiness } from '@/lib/planes';
import { fechaISO, sumarDias } from '@/lib/fechas';
import { hhmm } from '@/lib/equipo';
import { mensajeError } from '@/lib/util';
import { AVISO_SQL_36, faltaSql36, textoFechaCorta, textoFechaIso, textoFrecuencia } from '@/lib/preventivos';
import { armarInformePreventivo } from '@/lib/informePreventivo';

const PESTANAS = [
  ['programados', 'Programación', 'repetir'],
  ['resultados', 'Resultados', 'documento'],
  ['equipos', 'Equipos', 'herramienta'],
  ['planillas', 'Planillas', 'editar'],
  ['informes', 'Informes', 'mail'],
];
const ESTADO_TICKET = {
  realizado: ['Hecho', 'bg-menta-500/15 text-menta-300'],
  cancelado: ['Cancelado', 'bg-navy-700 text-tinta-400'],
  suspendido: ['Suspendido', 'bg-red-500/15 text-red-300'],
  por_agendar: ['Por agendar', 'bg-amber-400/15 text-amber-300'],
};

export default function Preventivos() {
  const router = useRouter();
  const panel = usePanel();
  const { profesional, empresa, yo, permisos } = panel;
  const cuenta = profesional.id;
  const esDueno = yo?.id === cuenta;
  const coordina = esDueno || ['agenda', 'tickets_asignar'].some((p) => (permisos || []).includes(p));
  const configuraInforme = esDueno || (permisos || []).includes('equipo');
  const business = esBusiness(panel.plan?.plan);

  const [pestana, setPestana] = useState('programados');
  const [programas, setProgramas] = useState({ cargando: true, lista: [], error: '' });
  const [resultados, setResultados] = useState({ cargando: true, lista: [], error: '' });
  const [planillas, setPlanillas] = useState({ cargando: true, lista: [], error: '' });
  const [modelos, setModelos] = useState([]);
  const [rubros, setRubros] = useState([]);
  const [filtroCliente, setFiltroCliente] = useState('');
  const [form, setForm] = useState(null); // { programacion } | { inicial }
  const [editor, setEditor] = useState(null); // { planilla }
  const [verPlanilla, setVerPlanilla] = useState(null); // turno_id
  const [informe, setInforme] = useState(null); // { turno_id, cliente }
  const [excel, setExcel] = useState(false);

  // ?tab=planillas · ?nuevo=1
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      const tab = q.get('tab');
      if (PESTANAS.some(([v]) => v === tab)) setPestana(tab);
      if (q.get('nuevo')) setForm({ inicial: { modo: q.get('nuevo') === 'una' ? 'una' : 'repite' } });
      if (tab || q.get('nuevo')) window.history.replaceState(null, '', window.location.pathname);
    } catch {
      /* nada */
    }
  }, []);

  const cargarProgramas = useCallback(async () => {
    const { data, error } = await supabase.rpc('mis_preventivos', { p_cuenta: cuenta });
    setProgramas({ cargando: false, lista: data || [], error: error ? (faltaSql36(error) ? AVISO_SQL_36 : mensajeError(error)) : '' });
  }, [cuenta]);

  const cargarResultados = useCallback(async () => {
    const hoy = new Date();
    const { data, error } = await supabase.rpc('resultados_preventivos', {
      p_cuenta: cuenta,
      p_desde: fechaISO(sumarDias(hoy, -90)),
      p_hasta: fechaISO(sumarDias(hoy, 14)),
      p_cliente: null,
    });
    setResultados({ cargando: false, lista: data || [], error: error ? (faltaSql36(error) ? AVISO_SQL_36 : mensajeError(error)) : '' });
  }, [cuenta]);

  const cargarPlanillas = useCallback(async () => {
    const { data, error } = await supabase
      .from('planillas')
      .select('id, nombre, categoria_id, items, activa, actualizado_en')
      .eq('profesional_id', cuenta)
      .order('nombre');
    setPlanillas({ cargando: false, lista: data || [], error: error ? (faltaSql36(error) ? AVISO_SQL_36 : mensajeError(error)) : '' });
  }, [cuenta]);

  useEffect(() => {
    if (!business || !coordina) return;
    // primero crea lo que falte de las programaciones, después muestra
    supabase.rpc('preventivos_generar', { p_cuenta: cuenta }).then(() => {
      cargarProgramas();
      cargarResultados();
    });
    cargarPlanillas();
    supabase.from('planillas_modelo').select('slug, nombre, rubros, items').order('orden').then(({ data }) => setModelos(data || []));
    supabase.from('categorias').select('id, nombre, slug').eq('activa', true).order('orden').then(({ data }) => setRubros(data || []));
  }, [business, coordina, cuenta, cargarProgramas, cargarResultados, cargarPlanillas]);

  const clientesResultados = useMemo(() => {
    const m = new Map();
    resultados.lista.forEach((r) => r.cliente_id && m.set(r.cliente_id, r.cliente));
    return [...m.entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  }, [resultados.lista]);
  const ahora = Date.now();
  const listaResultados = resultados.lista.filter((r) => !filtroCliente || r.cliente_id === filtroCliente);
  const hechos = listaResultados.filter((r) => r.estado === 'realizado' || new Date(r.inicio).getTime() < ahora);
  const proximos = listaResultados.filter((r) => !(r.estado === 'realizado' || new Date(r.inicio).getTime() < ahora)).reverse();
  const nombreRubro = (id) => rubros.find((r) => r.id === id)?.nombre || '';

  const encabezado = (
    <header className="sticky top-0 z-30 border-b border-navy-800 bg-navy-950/95 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur">
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => router.back()} className="rounded-full p-1.5 text-tinta-300 hover:bg-navy-800" aria-label="Volver">
          <Icon name="izq" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold leading-tight">Mantenimientos programados</h1>
          {empresa && <p className="truncate text-xs font-semibold text-menta-300">{empresa.nombre}</p>}
        </div>
      </div>
      {business && coordina && (
        <div className="[scrollbar-width:none] mt-3 flex gap-1 overflow-x-auto rounded-xl bg-navy-900 p-1 text-sm font-bold" role="tablist">
          {PESTANAS.filter(([v]) => v !== 'informes' || configuraInforme).map(([v, t, ic]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={pestana === v}
              onClick={() => setPestana(v)}
              className={`flex flex-1 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 ${pestana === v ? 'bg-navy-700 text-tinta-100' : 'text-tinta-400'}`}
            >
              <Icon name={ic} className="hidden h-4 w-4 sm:block" /> {t}
            </button>
          ))}
        </div>
      )}
    </header>
  );

  if (!business) {
    return (
      <>
        {encabezado}
        <div className="px-4 pt-4">
          <BloqueoPlan
            plan="business"
            titulo="Mantenimiento programado"
            texto="Tickets que se crean solos para cada cliente, con la planilla que completa el operario."
            puntos={[
              'Programado: todos los sábados, cada 2 semanas, todos los 15 de cada mes…',
              'Planillas por rubro: tildes, voltajes, pH, niveles y medidas con su rango',
              'Alertas cuando un valor queda fuera de rango',
              'Historial de cada cliente con todo lo que se revisó',
            ]}
          />
        </div>
      </>
    );
  }

  if (!coordina) {
    return (
      <>
        {encabezado}
        <p className="m-4 rounded-xl bg-navy-850 p-4 text-sm text-tinta-300">
          Los mantenimientos programados los organiza coordinación. Tus tickets de mantenimiento te aparecen en Mis tickets, con su planilla para completar.
        </p>
      </>
    );
  }

  return (
    <>
      {encabezado}
      <div className="space-y-3 px-4 pt-4">
        {/* ---------------- Programación ---------------- */}
        {pestana === 'programados' && (
          <>
            {programas.error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{programas.error}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn btn-menta py-2.5 font-extrabold" onClick={() => setForm({ inicial: { modo: 'repite' } })}>
                <Icon name="repetir" className="h-5 w-5" /> Programar
              </button>
              <button type="button" className="btn btn-sec py-2.5" onClick={() => setForm({ inicial: { modo: 'una' } })}>
                <Icon name="maletin" className="h-5 w-5" /> Ticket suelto
              </button>
            </div>
            {programas.cargando ? (
              <p className="py-6 text-center text-tinta-400">Cargando…</p>
            ) : programas.lista.length === 0 && !programas.error ? (
              <section className="tarjeta p-6 text-center">
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-menta-500/15 text-menta-300">
                  <Icon name="repetir" />
                </span>
                <h2 className="mt-3 text-lg font-extrabold">Sin mantenimientos programados</h2>
                <p className="mt-1 text-sm text-tinta-400">
                  Programá el mantenimiento de cada cliente (todos los sábados, cada 2 semanas, el 15 de cada mes…) y los tickets se crean solos, con la planilla para el operario.
                </p>
                {esDueno && planillas.lista.length === 0 && (
                  <button type="button" className="btn btn-sec mt-4" onClick={() => setPestana('planillas')}>
                    <Icon name="editar" className="h-4 w-4" /> Primero armá una planilla
                  </button>
                )}
              </section>
            ) : (
              <ul className="lista-pc space-y-2.5">
                {programas.lista.map((p) => (
                  <li key={p.id} className={`tarjeta overflow-hidden ${p.activo ? '' : 'opacity-60'}`}>
                    <button type="button" onClick={() => setForm({ programacion: p })} className="flex w-full gap-3 p-3.5 text-left hover:bg-navy-850/60">
                      <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: p.color || '#2dd4bf' }} />
                      <span className="block min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <b className="truncate leading-tight">{p.cliente}</b>
                          {!p.activo && <span className="shrink-0 rounded-full bg-navy-700 px-2 py-0.5 text-[11px] font-bold text-tinta-300">Pausada</span>}
                        </span>
                        {p.direccion && <span className="block truncate text-xs text-tinta-400">{p.direccion}</span>}
                        <span className="mt-1 block text-sm font-semibold text-menta-200">
                          {textoFrecuencia(p)} · {p.hora}
                        </span>
                        <span className="mt-0.5 block text-xs text-tinta-400">
                          {[
                            p.equipos?.length ? `Equipos: ${p.equipos.map((e) => e.codigo).join(', ')}` : p.planilla ? `Planilla: ${p.planilla}` : 'Sin planilla',
                            p.asignado || 'Sin asignar',
                          ].join(' · ')}
                        </span>
                        {p.activo && (
                          <span className="mt-1 block text-xs text-tinta-300">
                            {p.proximo ? (
                              <>
                                Próximo ticket: <b>{textoFechaCorta(new Date(p.proximo.inicio))} {hhmm(p.proximo.inicio)}</b>
                                {p.proximo.estado === 'por_agendar' && <span className="text-amber-300"> · por agendar</span>}
                              </>
                            ) : p.proximas?.length ? (
                              <>Próxima fecha: <b>{textoFechaIso(p.proximas[0])}</b></>
                            ) : (
                              'Sin fechas por delante'
                            )}
                          </span>
                        )}
                      </span>
                      <Icon name="editar" className="mt-0.5 h-4 w-4 shrink-0 text-tinta-500" />
                    </button>
                    {p.ultimo && (
                      <button type="button" onClick={() => setVerPlanilla(p.ultimo.turno_id)} className="block w-full border-t border-navy-800 px-3.5 py-2.5 text-left hover:bg-navy-850/60">
                        <span className="text-[11px] font-bold uppercase tracking-wide text-tinta-500">Último: {textoFechaCorta(new Date(p.ultimo.inicio))}</span>
                        <AvancePlanilla resumen={p.ultimo.resumen} className="mt-1" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {/* ---------------- Resultados ---------------- */}
        {pestana === 'resultados' && (
          <>
            {resultados.error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{resultados.error}</p>}
            <button type="button" className="btn btn-sec w-full py-2.5 font-bold" onClick={() => setExcel(true)}>
              <Icon name="grafico" className="h-4 w-4" /> Excel con valores y gráficos
            </button>
            {clientesResultados.length > 1 && (
              <select className="campo" value={filtroCliente} onChange={(e) => setFiltroCliente(e.target.value)} aria-label="Cliente">
                <option value="">Todos los clientes</option>
                {clientesResultados.map(([id, nombre]) => (
                  <option key={id} value={id}>{nombre}</option>
                ))}
              </select>
            )}
            {resultados.cargando ? (
              <p className="py-6 text-center text-tinta-400">Cargando…</p>
            ) : listaResultados.length === 0 && !resultados.error ? (
              <p className="tarjeta p-6 text-center text-sm text-tinta-400">Todavía no hay planillas de mantenimiento en los últimos 3 meses.</p>
            ) : (
              <>
                {proximos.length > 0 && <p className="pt-1 text-[11px] font-bold uppercase tracking-wide text-tinta-500">Próximos 14 días</p>}
                <ListaResultados lista={proximos} onVer={setVerPlanilla} onInforme={setInforme} />
                {hechos.length > 0 && <p className="pt-2 text-[11px] font-bold uppercase tracking-wide text-tinta-500">Hechos (últimos 3 meses)</p>}
                <ListaResultados lista={hechos} onVer={setVerPlanilla} onInforme={setInforme} />
              </>
            )}
          </>
        )}

        {/* ---------------- Equipos (SQL 38) ---------------- */}
        {pestana === 'informes' && configuraInforme && <EnvioInformes cuenta={cuenta} />}
        {pestana === 'equipos' && <EquiposEmpresa cuenta={cuenta} esDueno={esDueno} planillas={planillas.lista} />}

        {/* ---------------- Planillas ---------------- */}
        {pestana === 'planillas' && (
          <>
            {planillas.error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{planillas.error}</p>}
            {esDueno ? (
              <button type="button" className="btn btn-menta w-full py-2.5 font-extrabold" onClick={() => setEditor({ planilla: null })}>
                <Icon name="mas" className="h-5 w-5" /> Nueva planilla
              </button>
            ) : (
              <p className="rounded-xl bg-navy-850 p-3 text-sm text-tinta-300">Las planillas las arma y las edita la cuenta principal de la empresa.</p>
            )}
            {planillas.cargando ? (
              <p className="py-6 text-center text-tinta-400">Cargando…</p>
            ) : planillas.lista.length === 0 && !planillas.error ? (
              <p className="tarjeta p-6 text-center text-sm text-tinta-400">
                Armá la planilla de lo que se revisa en cada visita: tildes, voltajes, pH, niveles, medidas… Hay modelos por rubro para arrancar.
              </p>
            ) : (
              <ul className="lista-pc space-y-2">
                {planillas.lista.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => esDueno && setEditor({ planilla: p })}
                      className={`tarjeta flex w-full items-start gap-3 p-3.5 text-left ${esDueno ? 'hover:bg-navy-850' : 'cursor-default'} ${p.activa ? '' : 'opacity-60'}`}
                    >
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-menta-500/15 text-menta-300">
                        <Icon name="documento" className="h-5 w-5" />
                      </span>
                      <span className="block min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <b className="truncate">{p.nombre}</b>
                          {!p.activa && <span className="shrink-0 rounded-full bg-navy-700 px-2 py-0.5 text-[11px] font-bold text-tinta-300">Apagada</span>}
                        </span>
                        <span className="block text-xs text-tinta-400">
                          {[nombreRubro(p.categoria_id), `${(p.items || []).length} ítems`].filter(Boolean).join(' · ')}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-xs text-tinta-300">{(p.items || []).map((it) => it.titulo).join(' · ')}</span>
                      </span>
                      {esDueno && <Icon name="editar" className="mt-0.5 h-4 w-4 shrink-0 text-tinta-500" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <div className="h-4" />
      </div>

      <FormPreventivo
        abierto={!!form}
        cuenta={cuenta}
        programacion={form?.programacion || null}
        inicial={form?.inicial || null}
        onCerrar={() => setForm(null)}
        onGuardado={() => {
          cargarProgramas();
          cargarResultados();
        }}
      />
      <EditorPlanilla
        abierto={!!editor}
        cuenta={cuenta}
        planilla={editor?.planilla || null}
        modelos={modelos}
        rubros={rubros}
        onCerrar={() => setEditor(null)}
        onGuardado={() => {
          setEditor(null);
          cargarPlanillas();
          cargarProgramas();
        }}
      />
      {verPlanilla && (
        <PlanillaTrabajo
          turnoId={verPlanilla}
          onCerrar={() => setVerPlanilla(null)}
          onGuardado={() => {
            cargarResultados();
            cargarProgramas();
          }}
          onFirmado={() => cargarResultados()}
        />
      )}
      <ArchivoListo
        abierto={!!informe}
        titulo="Informe para el cliente"
        ayuda={informe?.estado === 'realizado' ? 'Mandáselo al cliente por WhatsApp o mail.' : 'El ticket todavía está abierto: el PDF sale como BORRADOR.'}
        textoCompartir={`Informe de mantenimiento${informe?.cliente ? ` · ${informe.cliente}` : ''}`}
        armar={(op) => armarInformePreventivo(informe.turno_id, op).then((r) => r.archivo)}
        onCerrar={() => setInforme(null)}
      />
      <ExcelMantenimientos
        abierto={excel}
        cuenta={cuenta}
        empresa={empresa?.nombre || ''}
        clienteId={filtroCliente || null}
        clienteNombre={filtroCliente ? (clientesResultados.find(([id]) => id === filtroCliente) || [])[1] || '' : ''}
        onCerrar={() => setExcel(false)}
      />
    </>
  );
}

function ListaResultados({ lista, onVer, onInforme }) {
  if (!lista.length) return null;
  return (
    <ul className="lista-pc space-y-2">
      {lista.map((r) => {
        const e = ESTADO_TICKET[r.estado];
        const conInforme = r.fotos !== undefined;
        return (
          <li key={r.turno_id} className="tarjeta overflow-hidden">
            <button type="button" onClick={() => onVer(r.turno_id)} className="block w-full p-3 text-left hover:bg-navy-850">
              <span className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <b className="block truncate">{r.cliente || 'Trabajo'}</b>
                  <span className="block truncate text-xs text-tinta-400">
                    {[`${textoFechaCorta(new Date(r.inicio))} ${hhmm(r.inicio)}`, r.nombre, r.asignado].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {e && <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${e[1]}`}>{e[0]}</span>}
              </span>
              <AvancePlanilla resumen={r.resumen} className="mt-2" />
              {r.observaciones && <span className="mt-1.5 line-clamp-2 block text-xs text-tinta-300">{r.observaciones}</span>}
            </button>
            {conInforme && (
              <div className="flex items-center justify-between gap-2 border-t border-navy-800 px-3 py-2">
                <span className="flex flex-wrap gap-x-3 text-xs font-semibold">
                  <span className="text-tinta-400">
                    <Icon name="camara" className="mr-0.5 inline h-3.5 w-3.5" /> {r.fotos}
                  </span>
                  <span className={r.firmado ? 'text-menta-300' : r.sin_firma ? 'text-tinta-300' : 'text-tinta-500'}>
                    {r.firmado ? '✓ Firmado' : r.sin_firma ? 'Sin firma (motivo)' : 'Sin firmar'}
                  </span>
                </span>
                <button type="button" className="btn btn-sec shrink-0 px-3 py-1.5 text-xs font-bold" onClick={() => onInforme({ turno_id: r.turno_id, cliente: r.cliente, estado: r.estado })}>
                  <Icon name="documento" className="h-4 w-4" /> Informe PDF
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
