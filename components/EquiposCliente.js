'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import Icon from './Icon';
import FormEquipo from './FormEquipo';
import HistorialEquipo from './HistorialEquipo';
import PortalCliente from './PortalCliente';
import { textoFechaCorta } from '@/lib/preventivos';
import { AVISO_SQL_38, cargarEquipos, estadoEquipo, faltaSql38 } from '@/lib/equipos';
import { mensajeError } from '@/lib/util';

/**
 * Equipos del cliente (Business): cada uno con su número (CCTV-001, PIS-002, AA-012…),
 * su último y próximo mantenimiento, su historial, la etiqueta QR y el link para el cliente.
 * abrir: id de un equipo para abrir su ficha al entrar (viene del QR)
 */
export default function EquiposCliente({ cuenta, cliente, empresa = '', puedeEditar = true, abrir = null }) {
  const [equipos, setEquipos] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null); // { equipo } · { equipo: null } nuevo
  const [ficha, setFicha] = useState(null);
  const [portal, setPortal] = useState(false);
  const [verBaja, setVerBaja] = useState(false);

  const cargar = useCallback(async () => {
    const { equipos: lista, error: err } = await cargarEquipos(cuenta, cliente.id);
    setError(err ? (faltaSql38(err) ? AVISO_SQL_38 : mensajeError(err)) : '');
    setEquipos(lista);
    return lista;
  }, [cuenta, cliente.id]);

  useEffect(() => {
    cargar().then((lista) => {
      if (abrir) {
        const e = lista.find((x) => x.id === abrir);
        if (e) setFicha(e);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cargar]);

  if (equipos === null) return null;
  const activos = equipos.filter((e) => e.activo);
  const baja = equipos.filter((e) => !e.activo);
  const mostrar = verBaja ? equipos : activos;

  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="titulo-seccion">Equipos</h2>
        <div className="flex gap-1.5">
          {activos.length > 0 && (
            <Link href={`/panel/etiquetas?cliente=${cliente.id}`} className="btn btn-sec px-3 py-1.5 text-xs font-bold" title="Etiquetas con QR para pegar en cada equipo">
              <Icon name="imprimir" className="h-4 w-4" /> QR
            </Link>
          )}
          <button type="button" className="btn btn-sec px-3 py-1.5 text-xs font-bold" onClick={() => setPortal(true)} disabled={!!error}>
            <Icon name="compartir" className="h-4 w-4" /> Link
          </button>
          {puedeEditar && (
            <button type="button" className="btn btn-menta px-3 py-1.5 text-xs font-bold" onClick={() => setForm({ equipo: null })} disabled={!!error}>
              <Icon name="mas" className="h-4 w-4" /> Equipo
            </button>
          )}
        </div>
      </div>

      {error ? (
        <p className="rounded-xl bg-navy-850 p-3 text-sm text-tinta-300">{error}</p>
      ) : mostrar.length === 0 ? (
        <p className="tarjeta p-4 text-center text-sm text-tinta-400">
          Cargá cada cosa que mantenés (el sistema de cámaras, la piscina, cada aire…) para que tenga su número, su planilla y su historial.
        </p>
      ) : (
        <ul className="space-y-2">
          {mostrar.map((e) => {
            const est = estadoEquipo(e);
            return (
              <li key={e.id}>
                <button type="button" className={`tarjeta block w-full p-3 text-left hover:bg-navy-850 ${e.activo ? '' : 'opacity-60'}`} onClick={() => setFicha(e)}>
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="shrink-0 rounded-lg bg-navy-700 px-2 py-0.5 font-mono text-xs font-extrabold text-menta-200">{e.codigo}</span>
                        <b className="truncate text-sm">{e.nombre}</b>
                      </span>
                      <span className="mt-1 block truncate text-xs text-tinta-400">{[e.tipo, e.ubicacion, e.direccion].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${est.clase}`}>{est.texto}</span>
                  </span>
                  <span className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-tinta-400">
                    <span>Último: {e.ultimo ? textoFechaCorta(new Date(e.ultimo.inicio)) : '—'}</span>
                    <span>Próximo: {e.proximo ? textoFechaCorta(new Date(e.proximo.inicio)) : e.programaciones ? '—' : 'sin programar'}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {baja.length > 0 && (
        <button type="button" className="mt-2 w-full text-center text-xs font-bold text-tinta-400" onClick={() => setVerBaja((x) => !x)}>
          {verBaja ? 'Ocultar los dados de baja' : `Ver ${baja.length} dado${baja.length === 1 ? '' : 's'} de baja`}
        </button>
      )}

      <FormEquipo
        abierto={!!form}
        cuenta={cuenta}
        cliente={cliente}
        equipo={form?.equipo || null}
        onCerrar={() => setForm(null)}
        onGuardado={async () => {
          setForm(null);
          const lista = await cargar();
          if (ficha) setFicha(lista.find((x) => x.id === ficha.id) || null);
        }}
      />
      <HistorialEquipo
        abierto={!!ficha && !form}
        cuenta={cuenta}
        equipo={ficha}
        onCerrar={() => setFicha(null)}
        onEditar={puedeEditar ? () => setForm({ equipo: ficha }) : null}
      />
      <PortalCliente abierto={portal} cuenta={cuenta} cliente={cliente} empresa={empresa} onCerrar={() => setPortal(false)} />
    </section>
  );
}
