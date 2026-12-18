'use client';

import { useCallback, useEffect, useState } from 'react';
import Icon from './Icon';
import ArchivoListo from './ArchivoListo';
import ExcelMantenimientos from './ExcelMantenimientos';
import PlanillaTrabajo, { AvancePlanilla } from './PlanillaTrabajo';
import { supabase } from '@/lib/supabase';
import { fechaISO, sumarDias } from '@/lib/fechas';
import { hhmm } from '@/lib/equipo';
import { ESTADOS } from '@/lib/util';
import { textoFechaCorta } from '@/lib/preventivos';
import { armarInformePreventivo, resultadoItem } from '@/lib/informePreventivo';
import { agruparVisitas } from '@/lib/equipos';

const VISIBLES = 8;

/**
 * Historial de mantenimientos programados de un cliente (SQL 37): cada visita con su planilla,
 * el informe PDF para mandarle y el Excel con los valores y gráficos.
 * Si no hay mantenimientos (o el SQL 37 no está), no muestra nada.
 */
export default function HistorialMantenimiento({ cuenta, clienteId, clienteNombre, empresa }) {
  const [lista, setLista] = useState(null);
  const [todos, setTodos] = useState(false);
  const [ver, setVer] = useState(null);
  const [informe, setInforme] = useState(null);
  const [excel, setExcel] = useState(false);

  const cargar = useCallback(async () => {
    const hoy = new Date();
    const { data, error } = await supabase.rpc('historial_preventivo', {
      p_cuenta: cuenta,
      p_desde: fechaISO(sumarDias(hoy, -1095)),
      p_hasta: fechaISO(sumarDias(hoy, 60)),
      p_cliente: clienteId,
    });
    // con equipos (SQL 38) viene una fila por equipo: se muestran juntas, una tarjeta por visita
    setLista(error ? [] : agruparVisitas(data || []));
  }, [cuenta, clienteId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  if (!lista || !lista.length) return null;
  const ahora = Date.now();
  const hechos = lista.filter((h) => h.estado === 'realizado' || new Date(h.inicio).getTime() < ahora);
  const proximo = [...lista].reverse().find((h) => !(h.estado === 'realizado' || new Date(h.inicio).getTime() < ahora));
  const mostrar = todos ? hechos : hechos.slice(0, VISIBLES);

  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="titulo-seccion">Mantenimientos</h2>
        <button type="button" className="btn btn-sec px-3 py-1.5 text-xs font-bold" onClick={() => setExcel(true)}>
          <Icon name="grafico" className="h-4 w-4" /> Excel
        </button>
      </div>
      {proximo && (
        <p className="mb-2 rounded-xl bg-navy-850 px-3 py-2 text-xs text-tinta-300">
          Próximo: <b className="text-tinta-100">{textoFechaCorta(new Date(proximo.inicio))} {hhmm(proximo.inicio)}</b> · {proximo.nombre}
          {proximo.asignado ? ` · ${proximo.asignado}` : ''}
        </p>
      )}
      {hechos.length === 0 ? (
        <p className="tarjeta p-4 text-center text-sm text-tinta-400">Todavía no hay mantenimientos hechos.</p>
      ) : (
        <ul className="space-y-2">
          {mostrar.map((h) => {
            const alertas = (h.equipos?.length ? h.equipos : [h]).flatMap((e) =>
              (e.items || [])
                .filter((it) => resultadoItem(it, (e.respuestas || {})[it.id]).estado === 'alerta')
                .map((it) => `${e.codigo ? `${e.codigo} ` : ''}${it.titulo}: ${resultadoItem(it, e.respuestas[it.id]).texto}`)
            );
            return (
              <li key={h.turno_id} className="tarjeta overflow-hidden">
                <button type="button" className="block w-full p-3 text-left hover:bg-navy-850" onClick={() => setVer(h.turno_id)}>
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <b className="block truncate text-sm">
                        {textoFechaCorta(new Date(h.inicio))} · {h.nombre}
                      </b>
                      <span className="block truncate text-xs text-tinta-400">{[h.asignado, h.direccion].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${h.estado === 'realizado' ? 'bg-menta-500/15 text-menta-300' : 'bg-navy-700 text-tinta-300'}`}>
                      {h.estado === 'realizado' ? 'Hecho' : ESTADOS[h.estado] || h.estado}
                    </span>
                  </span>
                  <AvancePlanilla resumen={h.resumen} className="mt-2" />
                  {alertas.length > 0 && (
                    <span className="mt-1.5 line-clamp-2 block text-xs font-semibold text-red-300">
                      {alertas.join(' · ')}
                    </span>
                  )}
                </button>
                <div className="flex items-center justify-between gap-2 border-t border-navy-800 px-3 py-2">
                  <span className="flex flex-wrap gap-x-3 text-xs font-semibold">
                    <span className="text-tinta-400">
                      <Icon name="camara" className="mr-0.5 inline h-3.5 w-3.5" /> {h.fotos || 0}
                    </span>
                    {(h.materiales || []).length + (h.stock_usado || []).length > 0 && (
                      <span className="text-tinta-400">
                        {(h.materiales || []).length + (h.stock_usado || []).length} material{(h.materiales || []).length + (h.stock_usado || []).length === 1 ? '' : 'es'}
                      </span>
                    )}
                    <span className={h.firma_nombre ? 'text-menta-300' : 'text-tinta-500'}>{h.firma_nombre ? `✓ ${h.firma_nombre}` : h.sin_firma_motivo ? 'Sin firma' : 'Sin firmar'}</span>
                  </span>
                  <button type="button" className="btn btn-sec shrink-0 px-3 py-1.5 text-xs font-bold" onClick={() => setInforme(h)}>
                    <Icon name="documento" className="h-4 w-4" /> PDF
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {hechos.length > VISIBLES && (
        <button type="button" className="mt-2 w-full text-center text-sm font-bold text-menta-300" onClick={() => setTodos((x) => !x)}>
          {todos ? 'Ver menos' : `Ver los ${hechos.length} mantenimientos`}
        </button>
      )}

      {ver && <PlanillaTrabajo turnoId={ver} onCerrar={() => setVer(null)} onGuardado={cargar} onFirmado={cargar} />}
      <ArchivoListo
        abierto={!!informe}
        titulo="Informe para el cliente"
        ayuda={informe?.estado === 'realizado' ? 'Mandáselo al cliente por WhatsApp o mail.' : 'El ticket todavía está abierto: el PDF sale como BORRADOR.'}
        textoCompartir={`Informe de mantenimiento · ${clienteNombre || ''}`}
        armar={(op) => armarInformePreventivo(informe.turno_id, op).then((r) => r.archivo)}
        onCerrar={() => setInforme(null)}
      />
      <ExcelMantenimientos abierto={excel} cuenta={cuenta} empresa={empresa} clienteId={clienteId} clienteNombre={clienteNombre} onCerrar={() => setExcel(false)} />
    </section>
  );
}
