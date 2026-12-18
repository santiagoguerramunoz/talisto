'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import Modal from './Modal';
import { supabase } from '@/lib/supabase';
import { avisar } from '@/lib/avisos';
import { mensajeError } from '@/lib/util';
import { textoFechaCorta } from '@/lib/preventivos';
import { AVISO_SQL_38, cargarEquipos, cargarTipos, estadoEquipo, faltaSql38 } from '@/lib/equipos';

/** Tipo de equipo: nombre, prefijo del código y la planilla que usa por defecto */
function FormTipo({ abierto, cuenta, tipo, planillas, onCerrar, onGuardado }) {
  const [f, setF] = useState({ nombre: '', prefijo: '', planilla_id: '' });
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    if (!abierto) return;
    setError('');
    setF({ nombre: tipo?.nombre || '', prefijo: tipo?.prefijo || '', planilla_id: tipo?.planilla_id || '' });
  }, [abierto, tipo]);
  if (!abierto) return null;

  async function guardar() {
    setGuardando(true);
    const { error: err } = await supabase.rpc('guardar_tipo_equipo', {
      p_cuenta: cuenta,
      p_id: tipo?.id || null,
      p_nombre: f.nombre,
      p_prefijo: f.prefijo,
      p_planilla: f.planilla_id || null,
    });
    setGuardando(false);
    if (err) return setError(mensajeError(err));
    avisar();
    onGuardado();
  }

  async function borrar() {
    if (!window.confirm(`¿Borrar el tipo ${tipo.nombre}?`)) return;
    const { error: err } = await supabase.rpc('borrar_tipo_equipo', { p_id: tipo.id });
    if (err) return setError(mensajeError(err));
    onGuardado();
  }

  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo={tipo ? `Tipo ${tipo.prefijo}` : 'Nuevo tipo de equipo'}
      pie={
        <div className="flex gap-2">
          {tipo && !tipo.equipos && (
            <button type="button" className="btn btn-sec px-4 text-red-300" onClick={borrar} aria-label="Borrar tipo">
              <Icon name="borrar" className="h-4 w-4" />
            </button>
          )}
          <button type="button" className="btn btn-menta flex-1 py-3 font-extrabold" onClick={guardar} disabled={guardando}>
            <Icon name="check" /> {guardando ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <div>
          <label className="etiqueta" htmlFor="ft-nombre">Nombre</label>
          <input id="ft-nombre" className="campo" value={f.nombre} maxLength={60} onChange={(e) => setF((x) => ({ ...x, nombre: e.target.value }))} placeholder="Ej. Aire acondicionado" />
        </div>
        <div>
          <label className="etiqueta" htmlFor="ft-pre">Prefijo del código</label>
          <input
            id="ft-pre"
            className="campo font-mono uppercase"
            value={f.prefijo}
            maxLength={6}
            onChange={(e) => setF((x) => ({ ...x, prefijo: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') }))}
            placeholder="Ej. AA"
          />
          <p className="mt-1 text-xs text-tinta-500">Los equipos nuevos salen {f.prefijo || 'AA'}-001, {f.prefijo || 'AA'}-002… Cambiarlo no cambia los que ya existen.</p>
        </div>
        <div>
          <label className="etiqueta" htmlFor="ft-pla">Planilla por defecto</label>
          <select id="ft-pla" className="campo" value={f.planilla_id} onChange={(e) => setF((x) => ({ ...x, planilla_id: e.target.value }))}>
            <option value="">— Ninguna —</option>
            {planillas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </div>
        {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      </div>
    </Modal>
  );
}

/** Pestaña Equipos de Mantenimientos: todos los equipos de la empresa y los tipos (prefijos y planillas) */
export default function EquiposEmpresa({ cuenta, esDueno, planillas = [] }) {
  const [equipos, setEquipos] = useState(null);
  const [tipos, setTipos] = useState([]);
  const [error, setError] = useState('');
  const [buscar, setBuscar] = useState('');
  const [tipoForm, setTipoForm] = useState(null); // { tipo }

  const cargar = useCallback(async () => {
    const [e, t] = await Promise.all([cargarEquipos(cuenta), cargarTipos(cuenta)]);
    const err = e.error || t.error;
    setError(err ? (faltaSql38(err) ? AVISO_SQL_38 : mensajeError(err)) : '');
    setEquipos(e.equipos);
    setTipos(t.tipos);
  }, [cuenta]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const lista = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return (equipos || []).filter((e) => !q || [e.codigo, e.nombre, e.cliente, e.ubicacion, e.direccion].filter(Boolean).join(' ').toLowerCase().includes(q));
  }, [equipos, buscar]);

  if (equipos === null) return <p className="py-6 text-center text-tinta-400">Cargando…</p>;
  if (error) return <p className="rounded-xl bg-navy-850 p-3 text-sm text-tinta-300">{error}</p>;

  return (
    <div className="space-y-3">
      <section className="tarjeta p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold">Tipos de equipo</h2>
          {esDueno && (
            <button type="button" className="text-xs font-bold text-menta-300" onClick={() => setTipoForm({ tipo: null })}>
              + Tipo
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {tipos.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`chip ${esDueno ? '' : 'cursor-default'}`}
              onClick={() => esDueno && setTipoForm({ tipo: t })}
              title={t.planilla ? `Planilla: ${t.planilla}` : 'Sin planilla por defecto'}
            >
              <b className="font-mono">{t.prefijo}</b> {t.nombre}
              {t.equipos ? <span className="text-tinta-400"> · {t.equipos}</span> : null}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-tinta-500">
          {esDueno ? 'Tocá un tipo para cambiar su prefijo o la planilla que usa por defecto.' : 'Los tipos los arma la cuenta principal de la empresa.'} Los equipos se cargan desde la ficha de cada cliente.
        </p>
      </section>

      {equipos.length > 6 && <input className="campo" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar por código, cliente o lugar" aria-label="Buscar equipo" />}

      {equipos.length === 0 ? (
        <p className="tarjeta p-6 text-center text-sm text-tinta-400">
          Todavía no hay equipos. Entrá a un cliente (Clientes) y cargá lo que mantenés: el sistema de cámaras, la piscina, cada aire… Cada uno sale con su número.
        </p>
      ) : (
        <ul className="lista-pc space-y-2">
          {lista.map((e) => {
            const est = estadoEquipo(e);
            return (
              <li key={e.id}>
                <Link href={`/panel/clientes/${e.cliente_id}?equipo=${e.id}`} className={`tarjeta block p-3 hover:bg-navy-850 ${e.activo ? '' : 'opacity-60'}`}>
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="shrink-0 rounded-lg bg-navy-700 px-2 py-0.5 font-mono text-xs font-extrabold text-menta-200">{e.codigo}</span>
                        <b className="truncate text-sm">{e.nombre}</b>
                      </span>
                      <span className="mt-1 block truncate text-xs text-tinta-400">{[e.cliente, e.ubicacion, e.direccion].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${est.clase}`}>{est.texto}</span>
                  </span>
                  <span className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-tinta-400">
                    <span>Último: {e.ultimo ? textoFechaCorta(new Date(e.ultimo.inicio)) : '—'}</span>
                    <span>Próximo: {e.proximo ? textoFechaCorta(new Date(e.proximo.inicio)) : e.programaciones ? '—' : 'sin programar'}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <FormTipo
        abierto={!!tipoForm}
        cuenta={cuenta}
        tipo={tipoForm?.tipo || null}
        planillas={planillas.filter((p) => p.activa)}
        onCerrar={() => setTipoForm(null)}
        onGuardado={() => {
          setTipoForm(null);
          cargar();
        }}
      />
    </div>
  );
}
