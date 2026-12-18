'use client';

import { useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import Modal from './Modal';
import ArchivoListo from './ArchivoListo';
import GraficoValores from './GraficoValores';
import PlanillaTrabajo, { AvancePlanilla } from './PlanillaTrabajo';
import { supabase } from '@/lib/supabase';
import { fechaISO, sumarDias } from '@/lib/fechas';
import { ESTADOS, mensajeError } from '@/lib/util';
import { textoFechaCorta } from '@/lib/preventivos';
import { armarInformePreventivo, resultadoItem } from '@/lib/informePreventivo';
import { seriesDeValores } from '@/lib/equipos';

/** Ficha de un equipo: datos, gráficos de los valores medidos y cada mantenimiento con su informe */
export default function HistorialEquipo({ abierto, cuenta, equipo, onCerrar, onEditar }) {
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState('');
  const [ver, setVer] = useState(null);
  const [informe, setInforme] = useState(null);

  const cargar = () => {
    const hoy = new Date();
    supabase
      .rpc('historial_preventivo', {
        p_cuenta: cuenta,
        p_desde: fechaISO(sumarDias(hoy, -1095)),
        p_hasta: fechaISO(sumarDias(hoy, 60)),
        p_cliente: null,
        p_equipo: equipo.id,
      })
      .then(({ data, error: err }) => {
        if (err) setError(mensajeError(err));
        setFilas(err ? [] : data || []);
      });
  };

  useEffect(() => {
    if (!abierto || !equipo) return;
    setFilas(null);
    setError('');
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, equipo?.id]);

  const hechos = useMemo(() => (filas || []).filter((h) => h.estado === 'realizado'), [filas]);
  const series = useMemo(() => seriesDeValores(hechos), [hechos]);
  if (!abierto || !equipo) return null;
  const proximo = [...(filas || [])].reverse().find((h) => h.estado !== 'realizado' && h.estado !== 'cancelado' && new Date(h.inicio) >= new Date(new Date().toDateString()));

  return (
    <>
      <Modal abierto onCerrar={onCerrar} titulo={`${equipo.codigo} · ${equipo.nombre}`}>
        <div className="space-y-4">
          <div className="rounded-2xl bg-navy-850 p-3 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5 text-tinta-300">
                <p>
                  <b className="text-tinta-100">{equipo.tipo || 'Equipo'}</b>
                  {equipo.ubicacion ? ` · ${equipo.ubicacion}` : ''}
                </p>
                {equipo.direccion && <p className="text-xs">{equipo.direccion}</p>}
                {(equipo.marca || equipo.modelo || equipo.serie) && (
                  <p className="text-xs">{[equipo.marca, equipo.modelo, equipo.serie ? `Serie ${equipo.serie}` : ''].filter(Boolean).join(' · ')}</p>
                )}
                {(equipo.datos || []).length > 0 && <p className="text-xs">{equipo.datos.map((d) => `${d.k}: ${d.v}`).join(' · ')}</p>}
                <p className="text-xs">Planilla: {equipo.planilla || 'la de cada programación'}</p>
              </div>
              {onEditar && (
                <button type="button" className="btn btn-sec shrink-0 px-3 py-1.5 text-xs font-bold" onClick={onEditar}>
                  <Icon name="editar" className="h-4 w-4" /> Editar
                </button>
              )}
            </div>
            {proximo && (
              <p className="mt-2 text-xs text-tinta-300">
                Próximo: <b className="text-tinta-100">{textoFechaCorta(new Date(proximo.inicio))}</b>
                {proximo.asignado ? ` · ${proximo.asignado}` : ''}
              </p>
            )}
          </div>

          {series.length > 0 && (
            <section>
              <h3 className="titulo-seccion mb-2">Valores medidos</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {series.map((s) => (
                  <GraficoValores key={`${s.item.titulo}|${s.item.unidad || ''}`} serie={s} />
                ))}
              </div>
            </section>
          )}

          <section>
            <h3 className="titulo-seccion mb-2">Mantenimientos</h3>
            {filas === null ? (
              <p className="py-4 text-center text-tinta-400">Cargando…</p>
            ) : hechos.length === 0 ? (
              <p className="rounded-xl bg-navy-850 p-3 text-sm text-tinta-400">{error || 'Todavía no tiene mantenimientos finalizados.'}</p>
            ) : (
              <ul className="space-y-2">
                {hechos.map((h) => {
                  const alertas = (h.items || []).filter((it) => resultadoItem(it, (h.respuestas || {})[it.id]).estado === 'alerta');
                  return (
                    <li key={h.registro_id} className="tarjeta overflow-hidden">
                      <button type="button" className="block w-full p-3 text-left hover:bg-navy-850" onClick={() => setVer(h.turno_id)}>
                        <span className="flex items-start justify-between gap-2">
                          <b className="text-sm">
                            {textoFechaCorta(new Date(h.inicio))} {new Date(h.inicio).getFullYear()} · {h.nombre}
                          </b>
                          <span className="shrink-0 rounded-full bg-menta-500/15 px-2 py-0.5 text-[11px] font-bold text-menta-300">{ESTADOS[h.estado] || 'Hecho'}</span>
                        </span>
                        <span className="block text-xs text-tinta-400">{[h.asignado, h.firma_nombre ? `firmó ${h.firma_nombre}` : null].filter(Boolean).join(' · ')}</span>
                        <AvancePlanilla resumen={h.resumen} className="mt-2" />
                        {alertas.length > 0 && (
                          <span className="mt-1.5 line-clamp-2 block text-xs font-semibold text-red-300">
                            {alertas.map((it) => `${it.titulo}: ${resultadoItem(it, h.respuestas[it.id]).texto}`).join(' · ')}
                          </span>
                        )}
                        {h.observaciones && <span className="mt-1 block text-xs text-tinta-300">{h.observaciones}</span>}
                      </button>
                      <div className="flex justify-end border-t border-navy-800 px-3 py-2">
                        <button type="button" className="btn btn-sec px-3 py-1.5 text-xs font-bold" onClick={() => setInforme(h)}>
                          <Icon name="documento" className="h-4 w-4" /> Informe de este equipo
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </Modal>

      {ver && <PlanillaTrabajo turnoId={ver} onCerrar={() => setVer(null)} onGuardado={cargar} onFirmado={cargar} />}
      <ArchivoListo
        abierto={!!informe}
        titulo={`Informe ${equipo.codigo}`}
        ayuda="Solo este equipo, con sus controles, fotos y la firma del cliente."
        textoCompartir={`Informe de mantenimiento · ${equipo.codigo}`}
        armar={(op) => armarInformePreventivo(informe.turno_id, { ...op, registroId: informe.registro_id }).then((r) => r.archivo)}
        onCerrar={() => setInforme(null)}
      />
    </>
  );
}
