'use client';

import { useEffect, useState } from 'react';
import Icon from './Icon';
import Modal from './Modal';
import { supabase } from '@/lib/supabase';
import { avisar } from '@/lib/avisos';
import { mensajeError } from '@/lib/util';
import { AVISO_SQL_38, cargarTipos, faltaSql38 } from '@/lib/equipos';

const vacio = (cliente) => ({
  tipo_id: '',
  nombre: '',
  direccion_id: cliente?.direcciones?.[0]?.id || '',
  ubicacion: '',
  marca: '',
  modelo: '',
  serie: '',
  instalado_en: '',
  planilla_id: '',
  codigo: '',
  notas: '',
  datos: [],
  activo: true,
});

/**
 * Alta y edición de un equipo (lo que se mantiene: un sistema de cámaras, una piscina, un aire…).
 * El código (AA-001) sale solo del tipo; al editar se puede cambiar.
 */
export default function FormEquipo({ abierto, cuenta, cliente, equipo = null, onCerrar, onGuardado }) {
  const [tipos, setTipos] = useState([]);
  const [planillas, setPlanillas] = useState([]);
  const [f, setF] = useState(null);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [mas, setMas] = useState(false);

  useEffect(() => {
    if (!abierto) {
      setF(null);
      return;
    }
    setError('');
    setMas(false);
    cargarTipos(cuenta).then(({ tipos: t, error: err }) => {
      if (err) setError(faltaSql38(err) ? AVISO_SQL_38 : mensajeError(err));
      setTipos(t);
      if (!equipo && t.length) setF((x) => (x && !x.tipo_id ? { ...x, tipo_id: t[0].id, nombre: x.nombre } : x));
    });
    supabase
      .from('planillas')
      .select('id, nombre, activa')
      .eq('profesional_id', cuenta)
      .order('nombre')
      .then(({ data }) => setPlanillas(data || []));
    setF(
      equipo
        ? {
            tipo_id: equipo.tipo_id || '',
            nombre: equipo.nombre || '',
            direccion_id: equipo.direccion_id || '',
            ubicacion: equipo.ubicacion || '',
            marca: equipo.marca || '',
            modelo: equipo.modelo || '',
            serie: equipo.serie || '',
            instalado_en: equipo.instalado_en || '',
            planilla_id: equipo.planilla_propia ? equipo.planilla_id || '' : '',
            codigo: equipo.codigo || '',
            notas: equipo.notas || '',
            datos: (equipo.datos || []).map((d) => ({ k: d.k, v: d.v })),
            activo: equipo.activo !== false,
          }
        : vacio(cliente)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, equipo?.id]);

  if (!abierto || !f) return null;
  const set = (c) => setF((x) => ({ ...x, ...c }));
  const tipo = tipos.find((t) => t.id === f.tipo_id);
  const direcciones = cliente?.direcciones || [];

  async function guardar() {
    setError('');
    if (!f.nombre.trim() && !tipo) return setError('Ponele un nombre al equipo.');
    setGuardando(true);
    const p = {
      cliente_id: cliente.id,
      direccion_id: f.direccion_id || null,
      tipo_id: f.tipo_id || null,
      nombre: f.nombre.trim() || tipo?.nombre || '',
      ubicacion: f.ubicacion,
      marca: f.marca,
      modelo: f.modelo,
      serie: f.serie,
      instalado_en: f.instalado_en || null,
      planilla_id: f.planilla_id || null,
      notas: f.notas,
      datos: f.datos.filter((d) => String(d.k || '').trim()),
      activo: f.activo,
    };
    if (equipo && f.codigo.trim()) p.codigo = f.codigo.trim();
    const { data, error: err } = await supabase.rpc('guardar_equipo', { p_cuenta: cuenta, p_id: equipo?.id || null, p });
    setGuardando(false);
    if (err) return setError(faltaSql38(err) ? AVISO_SQL_38 : mensajeError(err));
    avisar();
    onGuardado?.(data);
  }

  async function borrar() {
    if (!window.confirm(`¿Borrar ${equipo.codigo}? Si ya tiene mantenimientos hechos queda dado de baja y su historial no se pierde.`)) return;
    setGuardando(true);
    const { data, error: err } = await supabase.rpc('borrar_equipo', { p_id: equipo.id });
    setGuardando(false);
    if (err) return setError(mensajeError(err));
    avisar();
    onGuardado?.(data);
  }

  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo={equipo ? `Equipo ${equipo.codigo}` : 'Nuevo equipo'}
      pie={
        <div className="flex gap-2">
          {equipo && (
            <button type="button" className="btn btn-sec px-4 text-red-300" onClick={borrar} disabled={guardando} aria-label="Borrar equipo">
              <Icon name="borrar" className="h-4 w-4" />
            </button>
          )}
          <button type="button" className="btn btn-menta flex-1 py-3 font-extrabold" onClick={guardar} disabled={guardando}>
            <Icon name="check" /> {guardando ? 'Guardando…' : equipo ? 'Guardar' : 'Agregar equipo'}
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-tinta-300">
          De <b className="text-tinta-100">{cliente?.nombre}</b>. Cada equipo tiene su número, su planilla y su historial de mantenimientos.
        </p>

        <div>
          <label className="etiqueta" htmlFor="fe-tipo">Tipo</label>
          <select id="fe-tipo" className="campo" value={f.tipo_id} onChange={(e) => set({ tipo_id: e.target.value })}>
            {tipos.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nombre} ({t.prefijo})
              </option>
            ))}
          </select>
          {!equipo && tipo && <p className="mt-1 text-xs text-tinta-500">Va a quedar con el próximo número libre: {tipo.prefijo}-0xx.</p>}
        </div>

        <div>
          <label className="etiqueta" htmlFor="fe-nombre">Nombre</label>
          <input id="fe-nombre" className="campo" value={f.nombre} maxLength={120} onChange={(e) => set({ nombre: e.target.value })} placeholder={tipo ? `Ej. ${tipo.nombre} sala de ventas` : 'Ej. Aire sala de ventas'} />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="etiqueta" htmlFor="fe-dir">Dirección</label>
            <select id="fe-dir" className="campo" value={f.direccion_id} onChange={(e) => set({ direccion_id: e.target.value })}>
              <option value="">— Sin dirección —</option>
              {direcciones.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.etiqueta ? `${d.etiqueta}: ` : ''}
                  {d.direccion}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="etiqueta" htmlFor="fe-ubic">Ubicación</label>
            <input id="fe-ubic" className="campo" value={f.ubicacion} maxLength={120} onChange={(e) => set({ ubicacion: e.target.value })} placeholder="Ej. Azotea, depósito" />
          </div>
        </div>

        <div>
          <label className="etiqueta" htmlFor="fe-pla">Planilla de control</label>
          <select id="fe-pla" className="campo" value={f.planilla_id} onChange={(e) => set({ planilla_id: e.target.value })}>
            <option value="">{tipo?.planilla ? `La del tipo: ${tipo.planilla}` : '— La de la programación —'}</option>
            {planillas
              .filter((p) => p.activa || p.id === f.planilla_id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
          </select>
        </div>

        <button type="button" className="text-sm font-bold text-menta-300" onClick={() => setMas((x) => !x)}>
          {mas ? '− Menos datos' : '+ Marca, modelo, serie y más datos'}
        </button>

        {mas && (
          <div className="space-y-3 rounded-2xl bg-navy-850 p-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="etiqueta" htmlFor="fe-marca">Marca</label>
                <input id="fe-marca" className="campo" value={f.marca} maxLength={80} onChange={(e) => set({ marca: e.target.value })} />
              </div>
              <div>
                <label className="etiqueta" htmlFor="fe-modelo">Modelo</label>
                <input id="fe-modelo" className="campo" value={f.modelo} maxLength={80} onChange={(e) => set({ modelo: e.target.value })} />
              </div>
              <div>
                <label className="etiqueta" htmlFor="fe-serie">Nº de serie</label>
                <input id="fe-serie" className="campo" value={f.serie} maxLength={80} onChange={(e) => set({ serie: e.target.value })} />
              </div>
              <div>
                <label className="etiqueta" htmlFor="fe-inst">Instalado el</label>
                <input id="fe-inst" type="date" className="campo" value={f.instalado_en} onChange={(e) => set({ instalado_en: e.target.value })} />
              </div>
            </div>
            <div>
              <p className="etiqueta">Otros datos</p>
              <div className="space-y-1.5">
                {f.datos.map((d, k) => (
                  <div key={k} className="flex items-center gap-1.5">
                    <input className="campo w-2/5" value={d.k} maxLength={40} placeholder="Ej. Frigorías" onChange={(e) => set({ datos: f.datos.map((x, i) => (i === k ? { ...x, k: e.target.value } : x)) })} aria-label="Dato" />
                    <input className="campo min-w-0 flex-1" value={d.v} maxLength={120} placeholder="Ej. 12.000" onChange={(e) => set({ datos: f.datos.map((x, i) => (i === k ? { ...x, v: e.target.value } : x)) })} aria-label="Valor" />
                    <button type="button" className="rounded-full p-2 text-tinta-400 hover:bg-navy-800 hover:text-red-300" onClick={() => set({ datos: f.datos.filter((_, i) => i !== k) })} aria-label="Quitar dato">
                      <Icon name="borrar" className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                {f.datos.length < 20 && (
                  <button type="button" className="btn btn-sec w-full py-2 text-sm font-bold" onClick={() => set({ datos: [...f.datos, { k: '', v: '' }] })}>
                    + Agregar dato
                  </button>
                )}
              </div>
            </div>
            {equipo && (
              <div>
                <label className="etiqueta" htmlFor="fe-cod">Código</label>
                <input id="fe-cod" className="campo uppercase" value={f.codigo} maxLength={20} onChange={(e) => set({ codigo: e.target.value.toUpperCase() })} />
                <p className="mt-1 text-xs text-tinta-500">Si lo cambiás, la etiqueta QR sigue andando.</p>
              </div>
            )}
            <div>
              <label className="etiqueta" htmlFor="fe-notas">Notas internas</label>
              <textarea id="fe-notas" rows={2} className="campo" value={f.notas} maxLength={1000} onChange={(e) => set({ notas: e.target.value })} />
            </div>
          </div>
        )}

        {equipo && (
          <label className="flex items-start gap-3 rounded-xl bg-navy-850 p-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-menta-500" checked={!f.activo} onChange={(e) => set({ activo: !e.target.checked })} />
            <span>
              <b>Dado de baja</b>
              <span className="block text-xs text-tinta-400">Deja de salir en las programaciones nuevas. Su historial queda.</span>
            </span>
          </label>
        )}

        {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      </div>
    </Modal>
  );
}
