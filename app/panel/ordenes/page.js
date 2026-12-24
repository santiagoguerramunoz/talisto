'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import FormTrabajoB2B from '@/components/FormTrabajoB2B';
import EnviarPlanilla from '@/components/EnviarPlanilla';
import CierrePlanilla from '@/components/CierrePlanilla';
import LeerOrdenTrabajo from '@/components/LeerOrdenTrabajo';
import { Reloj } from '@/components/ControlTiempo';
import { usePanel } from '@/components/PanelContext';
import { supabase } from '@/lib/supabase';
import { cargarClientes } from '@/lib/clientes';
import { useAlVolver } from '@/lib/useAlVolver';
import { useAjustes } from '@/lib/ajustes';
import { fechaCorta, fechaISO, sumarMeses } from '@/lib/fechas';
import { equivalenteOrden, importeOrden, nombreArchivoLiquidacion, planillaLiquidacion, textoHorario, totalesOrdenes } from '@/lib/liquidacion';
import { crearPdfLiquidacion } from '@/lib/liquidacionPdf';
import { esMesCompleto, estadoPlanilla, leerCierres, nombrePlanilla, planillaDeFecha, rangoPlanilla, textoRango, textoRangoLargo } from '@/lib/periodos';
import { pesos } from '@/lib/precios';
import { horasMinutos, minutosTrabajo, sesionAbierta, textoMinutos } from '@/lib/tiempos';
import { ESTADOS_ABIERTOS, ESTADOS_TRABAJO, esFinalizado, estadoTrabajo } from '@/lib/trabajos';
import { TIPO_XLSX } from '@/lib/xlsx';
import { mensajeError, monto } from '@/lib/util';
import { esPro, puedeLeerOrdenes, registrarExportacion } from '@/lib/planes';
import { AvisoPlan } from '@/components/BloqueoPlan';

const num = (n) => Number(n || 0).toLocaleString('es-UY', { maximumFractionDigits: 2 });

function TarjetaTrabajo({ o, onAbrir }) {
  const estado = estadoTrabajo(o.estado);
  const info = ESTADOS_TRABAJO[estado] || ESTADOS_TRABAJO.pendiente;
  const imp = importeOrden(o);
  const min = minutosTrabajo(o);
  return (
    <button onClick={() => onAbrir(o)} className={`tarjeta w-full p-3 text-left hover:bg-navy-850 ${estado === 'cancelado' ? 'opacity-50' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-bold">{o.numero_ticket ? `Ticket ${o.numero_ticket}` : 'Sin ticket'}</p>
          {(o.numero_cliente || o.codigo_bykom) && (
            <p className="truncate text-xs font-semibold text-tinta-300">
              {[o.numero_cliente && `Cliente ${o.numero_cliente}`, o.codigo_bykom && `Bykom ${o.codigo_bykom}`].filter(Boolean).join(' · ')}
            </p>
          )}
          <p className="truncate text-xs text-tinta-400">
            {o.fecha_inicio && o.fecha_inicio !== o.fecha ? `${fechaCorta(`${o.fecha_inicio}T00:00`)} al ` : ''}
            {fechaCorta(`${o.fecha}T00:00`)}
            {textoHorario(o) ? ` · ${textoHorario(o)}` : ''}
            {o.direccion ? ` · ${o.direccion}` : ''}
          </p>
          {(o.realizado || o.pedido) && <p className="mt-0.5 line-clamp-1 text-sm text-tinta-300">{o.realizado || o.pedido}</p>}
          {estado === 'suspendido' && o.nota_estado && <p className="mt-0.5 text-xs text-red-300">Motivo: {o.nota_estado}</p>}
        </div>
        <div className="shrink-0 text-right">
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${info.clase}`}>
            {estado === 'en_curso' && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#0a84ff]" />}
            {info.texto}
          </span>
          <p className="mt-1 text-xs font-semibold text-tinta-300">
            {Number(o.acondicionamientos) ? `${num(o.acondicionamientos)} P` : ''}
            {Number(o.acondicionamientos) && Number(o.moes) ? ' + ' : ''}
            {Number(o.moes) ? `${num(o.moes)} MOE` : ''}
          </p>
          {sesionAbierta(o.tiempos) ? (
            <Reloj tiempos={o.tiempos} className="text-[11px] font-bold text-[#8cc8ff]" />
          ) : min > 0 ? (
            <p className="text-[11px] text-tinta-500">{textoMinutos(min)}</p>
          ) : null}
          {imp !== null && <p className="text-[11px] font-semibold text-menta-300">{pesos(imp, { decimales: false })}</p>}
        </div>
      </div>
    </button>
  );
}

function Trabajos() {
  const params = useSearchParams();
  const { profesional, plan, recargarPlan, empresa: enEmpresa, yo, permisos } = usePanel();
  const { ajustes } = useAjustes(profesional.id);
  const [empresas, setEmpresas] = useState(null);
  const [errorPlan, setErrorPlan] = useState(null);
  const [envio, setEnvio] = useState(false); // ventana con la planilla lista para mandar
  const [preparando, setPreparando] = useState(false);
  const [errorEnvio, setErrorEnvio] = useState('');
  const [empresaId, setEmpresaId] = useState(params.get('empresa') || '');
  const [periodoElegido, setPeriodoElegido] = useState(null); // null: la planilla abierta hoy
  const [ordenes, setOrdenes] = useState([]);
  const [abiertos, setAbiertos] = useState([]);
  const [modal, setModal] = useState(null);
  const [editarCierre, setEditarCierre] = useState(false);
  const [leerOrden, setLeerOrden] = useState(false);
  const [precioMes, setPrecioMes] = useState('');
  const [aviso, setAviso] = useState({});
  const [faltaSql, setFaltaSql] = useState(false);

  // Clientes B2B
  useEffect(() => {
    cargarClientes(profesional.id).then(({ data }) => {
      const lista = (data || []).filter((c) => c.es_empresa);
      if ((data || []).length && !('es_empresa' in (data[0] || {}))) setFaltaSql(true);
      setEmpresas(lista);
      setEmpresaId((id) => (lista.some((e) => e.id === id) ? id : lista[0]?.id || ''));
    });
  }, [profesional.id]);

  const empresa = (empresas || []).find((e) => e.id === empresaId);
  // La planilla va de cierre a cierre (por defecto, el mes calendario)
  const hoy = fechaISO(new Date());
  const cierres = leerCierres(empresa?.cierre_planilla);
  const periodo = periodoElegido || planillaDeFecha(cierres, hoy);
  const rango = rangoPlanilla(cierres, periodo);
  const { desde, hasta } = rango;
  const nombre = nombrePlanilla(periodo);
  const puedeLeerOrden = puedeLeerOrdenes({ plan, empresa: enEmpresa, yo, profesional, permisos });

  // Espera a la empresa: sin ella no se sabe de qué fecha a qué fecha va la planilla
  const empresaLista = !!empresa;
  const pedido = useRef(0);
  const cargar = useCallback(async () => {
    if (!empresaLista) return;
    const numero = ++pedido.current;
    const [mes, abiertosR] = await Promise.all([
      supabase
        .from('ordenes')
        .select('*')
        .eq('profesional_id', profesional.id)
        .eq('empresa_id', empresaId)
        .gte('fecha', desde)
        .lt('fecha', hasta)
        .order('fecha')
        .order('hora_inicio', { nullsFirst: false }),
      supabase
        .from('ordenes')
        .select('*')
        .eq('profesional_id', profesional.id)
        .eq('empresa_id', empresaId)
        .in('estado', ESTADOS_ABIERTOS)
        .order('fecha'),
    ]);
    if (numero !== pedido.current) return; // llegó una respuesta más nueva
    if (mes.error) {
      if (/does not exist|could not find/i.test(mes.error.message || '')) setFaltaSql(true);
      else setAviso({ error: mensajeError(mes.error) });
      return;
    }
    setOrdenes(mes.data || []);
    setAbiertos(abiertosR.data || []);
  }, [profesional.id, empresaLista, empresaId, desde, hasta]);

  useEffect(() => {
    cargar();
  }, [cargar]);
  useAlVolver(cargar, 60000);

  useEffect(() => {
    setPrecioMes(empresa?.precio_acondicionamiento ?? '');
  }, [empresa?.id, empresa?.precio_acondicionamiento]);

  const finalizados = useMemo(() => ordenes.filter(esFinalizado), [ordenes]);
  const sinTerminar = ordenes.filter((o) => !esFinalizado(o) && estadoTrabajo(o.estado) !== 'cancelado');
  const totales = totalesOrdenes(finalizados);

  function moverMes(delta) {
    setPeriodoElegido(sumarMeses(periodo, delta));
  }

  function elegirEmpresa(id) {
    setEmpresaId(id);
    setPeriodoElegido(null);
  }

  async function aplicarPrecio() {
    setAviso({});
    if (precioMes === '' || Number(precioMes) < 0) return setAviso({ error: 'Poné un precio válido.' });
    const precio = Number(precioMes);
    const [r1, r2] = await Promise.all([
      supabase
        .from('ordenes')
        .update({ precio_acondicionamiento: precio })
        .eq('profesional_id', profesional.id)
        .eq('empresa_id', empresaId)
        .gte('fecha', desde)
        .lt('fecha', hasta),
      supabase.from('clientes').update({ precio_acondicionamiento: precio }).eq('id', empresaId),
    ]);
    if (r1.error || r2.error) return setAviso({ error: mensajeError(r1.error || r2.error) });
    setEmpresas((lista) => lista.map((e) => (e.id === empresaId ? { ...e, precio_acondicionamiento: precio } : e)));
    setAviso({ ok: `Precio de ${monto(precio)} por puesta aplicado a los trabajos de la planilla de ${nombre} y guardado para los próximos.` });
    cargar();
  }

  const datosPlanilla = () => ({
    empresa,
    ordenes: finalizados,
    anio: periodo.anio,
    mes: periodo.mes,
    rango: esMesCompleto(rango) ? null : textoRangoLargo(rango),
    profesional: profesional.nombre_publico,
  });

  function armarPlanilla() {
    return new File([planillaLiquidacion(datosPlanilla())], nombreArchivoLiquidacion(empresa, periodo.anio, periodo.mes), { type: TIPO_XLSX });
  }

  async function armarPdf() {
    const bytes = await crearPdfLiquidacion(datosPlanilla());
    return new File([bytes], nombreArchivoLiquidacion(empresa, periodo.anio, periodo.mes, 'pdf'), { type: 'application/pdf' });
  }

  // Free: cada planilla cuenta para el límite del mes (lo controla la base)
  async function contar() {
    setErrorPlan(null);
    const r = await registrarExportacion(empresa?.nombre, enEmpresa ? profesional.id : null);
    if (!r.ok) {
      setErrorPlan(r.error);
      return false;
    }
    if (!esPro(plan?.plan)) recargarPlan();
    return true;
  }

  // Cuenta la planilla (una sola vez aunque se toque dos veces) y después hace lo pedido
  async function preparar(accion) {
    if (preparando) return;
    setPreparando(true);
    setErrorEnvio('');
    try {
      if (await contar()) accion();
    } catch (e) {
      setErrorEnvio(`No se pudo armar la planilla: ${mensajeError(e)}`);
    } finally {
      setPreparando(false);
    }
  }

  function bajar(archivo) {
    const url = URL.createObjectURL(archivo);
    const a = document.createElement('a');
    a.href = url;
    a.download = archivo.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  const descargar = () => preparar(() => bajar(armarPlanilla()));
  // Se manda desde una ventana aparte: el celular exige un toque directo para abrir WhatsApp o el mail.
  // Va en PDF porque Chrome no deja compartir archivos Excel desde una web.
  const compartir = () => preparar(() => setEnvio(true));

  if (empresas === null) return <p className="p-4 text-tinta-400">Cargando…</p>;

  const abiertosFuera = abiertos.filter((a) => !ordenes.some((o) => o.id === a.id));

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-navy-800 bg-navy-950/95 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <Link href={empresa ? `/panel/clientes/${empresa.id}` : '/panel/finanzas'} className="rounded-full p-1.5 text-tinta-300 hover:bg-navy-800" aria-label="Volver">
            <Icon name="izq" />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-tinta-400">Trabajos B2B</p>
            <h1 className="truncate text-xl font-extrabold">{empresa ? empresa.nombre : 'Clientes B2B'}</h1>
          </div>
          {empresa && (
            <button className="btn btn-menta py-2" onClick={() => setModal({ inicial: { empresa_id: empresa.id, fecha: fechaISO(new Date()) } })}>
              <Icon name="mas" /> Nuevo
            </button>
          )}
        </div>
        {empresas.length > 1 && (
          <div className="mt-3 flex gap-1.5 overflow-x-auto">
            {empresas.map((e) => (
              <button key={e.id} onClick={() => elegirEmpresa(e.id)} className={`chip shrink-0 ${e.id === empresaId ? 'chip-activo' : ''}`}>
                {e.nombre}
              </button>
            ))}
          </div>
        )}
        {empresa && (
          <div className="mt-3 flex items-center gap-2">
            <button onClick={() => moverMes(-1)} className="btn btn-sec px-2.5 py-2" aria-label="Planilla anterior"><Icon name="izq" /></button>
            <button onClick={() => moverMes(1)} className="btn btn-sec px-2.5 py-2" aria-label="Planilla siguiente"><Icon name="der" /></button>
            <div className="min-w-0 flex-1 px-1">
              <p className="truncate font-bold leading-tight">{nombre}</p>
              <p className="truncate text-xs text-tinta-400">Del {textoRango(rango)}</p>
            </div>
            <button onClick={() => setEditarCierre(true)} className="btn btn-sec shrink-0 px-3 py-2 text-sm">
              <Icon name="agenda" className="h-4 w-4" /> Cierre
            </button>
          </div>
        )}
      </header>

      <div className="space-y-5 px-4 pt-4">
        {faltaSql && (
          <p className="rounded-xl bg-amber-400/10 p-3 text-sm text-amber-200">
            Falta correr en Supabase el archivo <b>03_ordenes_empresa.sql</b> (y después el <b>04_trabajos_finanzas.sql</b>).
          </p>
        )}

        {!empresa ? (
          <div className="tarjeta p-6 text-center">
            <Icon name="maletin" className="mx-auto h-8 w-8 text-marca-naranja" />
            <p className="mt-2 font-bold">Todavía no tenés clientes B2B</p>
            <p className="mt-1 text-sm text-tinta-400">
              Entrá a la ficha del cliente, activá <b>“Cliente B2B”</b> y poné el precio por puesta.
            </p>
            <Link href="/panel/clientes" className="btn btn-sec mt-4">Ir a clientes</Link>
          </div>
        ) : (
          <>
            {puedeLeerOrden && (
              <button className="btn btn-sec w-full" onClick={() => setLeerOrden(true)}>
                <Icon name="camara" className="h-5 w-5 text-menta-400" /> Cargar orden de trabajo con IA
              </button>
            )}
            {(!enEmpresa || yo?.id === profesional?.id || (permisos || []).includes('tickets_asignar')) && (
              <Link href="/panel/correo" className="btn btn-sec w-full">
                <Icon name="mail" className="h-5 w-5 text-menta-400" /> Correo de órdenes: que te lleguen solas por mail
              </Link>
            )}

            {/* Abiertos de otras planillas: en curso, suspendidos o multi día */}
            {abiertosFuera.length > 0 && (
              <section>
                <h2 className="titulo-seccion mb-2">Sin terminar de otras planillas</h2>
                <ul className="lista-pc space-y-2">
                  {abiertosFuera.map((o) => (
                    <li key={o.id}><TarjetaTrabajo o={o} onAbrir={(x) => setModal({ orden: x })} /></li>
                  ))}
                </ul>
              </section>
            )}

            {/* Liquidación de la planilla */}
            <section className="tarjeta p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="titulo-seccion">Liquidación</p>
                <p className="shrink-0 text-xs font-semibold text-tinta-300">{estadoPlanilla(rango, hoy)}</p>
              </div>
              <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                {[
                  [num(totales.acondicionamientos), 'Puestas'],
                  [num(totales.moes), 'MOE'],
                  [num(totales.equivalente), 'Equiv.'],
                  [`${horasMinutos(totales.minutos)} h`, 'Tiempo'],
                ].map(([valor, texto]) => (
                  <div key={texto} className="rounded-xl bg-navy-850 p-2">
                    <p className="text-base font-extrabold">{valor}</p>
                    <p className="text-[11px] text-tinta-400">{texto}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 space-y-1 text-sm text-tinta-300">
                <div className="flex justify-between"><span>Puestas y MOE</span><span>{pesos(totales.puestas)}</span></div>
                {totales.manoObra > 0 && <div className="flex justify-between"><span>Mano de obra</span><span>{pesos(totales.manoObra)}</span></div>}
                {totales.materiales > 0 && (
                  <div className="flex justify-between">
                    <span>Materiales <span className="text-xs text-tinta-500">(costo {pesos(totales.costoMateriales)})</span></span>
                    <span>{pesos(totales.materiales)}</span>
                  </div>
                )}
              </div>
              <div className="mt-3 flex items-end justify-between border-t border-navy-800 pt-3">
                <div>
                  <p className="text-xs text-tinta-400">{totales.cantidad} {totales.cantidad === 1 ? 'trabajo finalizado' : 'trabajos finalizados'}</p>
                  <p className="text-2xl font-extrabold text-menta-300">{pesos(totales.importe, { decimales: false })}</p>
                </div>
                {sinTerminar.length > 0 && (
                  <p className="max-w-[45%] text-right text-xs text-amber-300">{sinTerminar.length} sin finalizar: entran cuando los finalizás</p>
                )}
              </div>
              {totales.sinPrecio > 0 && <p className="mt-2 text-xs text-amber-300">{totales.sinPrecio} sin precio por puesta: definilo abajo.</p>}

              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <button className="btn btn-menta" onClick={descargar} disabled={!finalizados.length || preparando}>
                  <Icon name="descargar" /> Descargar planilla (.xlsx)
                </button>
                <button className="btn btn-sec" onClick={compartir} disabled={!finalizados.length || preparando}>
                  <Icon name="whatsapp" /> {preparando ? 'Preparando…' : 'Enviar planilla'}
                </button>
              </div>
              {!finalizados.length && (
                <p className="mt-2 text-xs text-amber-300">
                  Esta planilla no tiene trabajos finalizados, por eso no se puede enviar. Para mandar la anterior, tocá la flecha ‹ de arriba.
                </p>
              )}
              {errorEnvio && <p className="mt-3 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{errorEnvio}</p>}
              <AvisoPlan error={errorPlan} className="mt-3" />
              <p className="mt-2 text-xs text-tinta-500">Abre en Excel, Google Sheets y LibreOffice. Lleva solo precios finales: sin costos ni proveedores.</p>
              {!esPro(plan?.plan) && plan?.limite_exportaciones != null && (
                <p className="mt-1 text-xs text-tinta-500">
                  Plan Free: usaste {plan.exportaciones_mes} de {plan.limite_exportaciones} planillas este mes.{' '}
                  <Link href="/panel/planes" className="font-semibold text-marca-naranja">Sin límite con Pro</Link>
                </p>
              )}
            </section>

            {/* Precio por puesta */}
            <section className="tarjeta p-4">
              <p className="titulo-seccion">Precio por puesta</p>
              <div className="mt-3 flex gap-2">
                <input type="number" inputMode="decimal" min="0" className="campo" value={precioMes} onChange={(e) => setPrecioMes(e.target.value)} placeholder="UYU" aria-label="Precio por puesta" />
                <button className="btn btn-sec shrink-0" onClick={aplicarPrecio}>Aplicar a la planilla</button>
              </div>
              <p className="mt-2 text-xs text-tinta-400">
                Cambia el precio de todos los trabajos de la planilla de {nombre} y queda para los nuevos. 1 MOE = {num(empresa.factor_moe ?? 1.75)} puestas.
              </p>
            </section>

            {aviso.error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{aviso.error}</p>}
            {aviso.ok && <p className="rounded-xl bg-menta-500/10 p-3 text-sm text-menta-300">{aviso.ok}</p>}

            {/* Lista de la planilla */}
            <section>
              <h2 className="titulo-seccion mb-2">Trabajos de la planilla ({textoRango(rango)})</h2>
              {ordenes.length === 0 ? (
                <p className="tarjeta p-4 text-sm text-tinta-400">No hay trabajos cargados en esta planilla.</p>
              ) : (
                <ul className="lista-pc space-y-2">
                  {ordenes.map((o) => (
                    <li key={o.id}><TarjetaTrabajo o={o} onAbrir={(x) => setModal({ orden: x })} /></li>
                  ))}
                </ul>
              )}
              {ordenes.length > 0 && (
                <p className="mt-2 text-xs text-tinta-500">
                  {num(ordenes.reduce((s, o) => s + (esFinalizado(o) ? equivalenteOrden(o) : 0), 0))} puestas equivalentes finalizadas en la planilla.
                </p>
              )}
            </section>
          </>
        )}
      </div>

      <FormTrabajoB2B
        abierto={!!modal}
        onCerrar={() => setModal(null)}
        onGuardado={cargar}
        profesionalId={profesional.id}
        empresas={empresas}
        orden={modal?.orden}
        inicial={modal?.inicial}
        margenDefecto={ajustes.margen_materiales}
      />
      <EnviarPlanilla
        abierto={envio}
        armarPdf={armarPdf}
        armarExcel={armarPlanilla}
        onCerrar={() => setEnvio(false)}
      />
      <CierrePlanilla
        abierto={editarCierre}
        onCerrar={() => setEditarCierre(false)}
        onGuardado={(cierre_planilla) => {
          setEmpresas((lista) => lista.map((e) => (e.id === empresaId ? { ...e, cierre_planilla } : e)));
        }}
        empresa={empresa}
        periodo={periodo}
      />
      <LeerOrdenTrabajo
        abierto={leerOrden}
        onCerrar={() => setLeerOrden(false)}
        onListo={cargar}
        cuenta={profesional.id}
        empresas={empresas}
        empresaId={empresaId}
      />
    </>
  );
}

export default function PaginaTrabajosB2B() {
  return (
    <Suspense fallback={<p className="p-4 text-tinta-400">Cargando…</p>}>
      <Trabajos />
    </Suspense>
  );
}
