'use client';

import { useEffect, useState } from 'react';
import Icon from './Icon';
import Modal from './Modal';
import { supabase } from '@/lib/supabase';
import { mensajeError } from '@/lib/util';
import { TIPOS_ITEM, UNIDADES, aNumero, numeroTexto } from '@/lib/preventivos';

let sec = 0;
const nuevaClave = () => `k${++sec}`;

// Del formato guardado al del formulario (los números y opciones como texto para poder editarlos)
const aFila = (it = {}) => ({
  k: nuevaClave(),
  id: it.id || '',
  tipo: it.tipo || 'check',
  titulo: it.titulo || '',
  unidad: it.unidad || '',
  min: it.min === null || it.min === undefined ? '' : numeroTexto(it.min).replace(/\./g, ''),
  max: it.max === null || it.max === undefined ? '' : numeroTexto(it.max).replace(/\./g, ''),
  opciones: (it.opciones || []).join(', '),
  obligatorio: it.obligatorio !== false,
  ayuda: it.ayuda || '',
});

const aItem = (f) => ({
  id: f.id || undefined,
  tipo: f.tipo,
  titulo: f.titulo.trim(),
  unidad: f.tipo === 'numero' ? f.unidad.trim() || undefined : undefined,
  min: f.tipo === 'numero' ? aNumero(f.min) : undefined,
  max: f.tipo === 'numero' ? aNumero(f.max) : undefined,
  opciones: f.tipo === 'opcion' ? f.opciones.split(/[,;\n]/).map((o) => o.trim()).filter(Boolean) : undefined,
  obligatorio: f.obligatorio,
  ayuda: f.ayuda.trim() || undefined,
});

function FilaItem({ f, n, total, onCambio, onMover, onBorrar }) {
  const [verAyuda, setVerAyuda] = useState(!!f.ayuda);
  return (
    <li className="rounded-2xl border border-navy-700 bg-navy-850 p-3">
      <div className="flex items-center gap-1.5">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-navy-700 text-xs font-bold text-tinta-300">{n}</span>
        <input
          className="campo min-w-0 flex-1 px-2.5 py-2 font-semibold"
          value={f.titulo}
          onChange={(e) => onCambio({ titulo: e.target.value })}
          maxLength={120}
          placeholder="Ej. Tensión de salida de la fuente"
          aria-label={`Ítem ${n}`}
        />
        <button type="button" className="rounded-lg p-1.5 text-tinta-400 hover:bg-navy-700 disabled:opacity-30" onClick={() => onMover(-1)} disabled={n === 1} aria-label="Subir">
          <Icon name="arriba" className="h-4 w-4" />
        </button>
        <button type="button" className="rounded-lg p-1.5 text-tinta-400 hover:bg-navy-700 disabled:opacity-30" onClick={() => onMover(1)} disabled={n === total} aria-label="Bajar">
          <Icon name="abajo" className="h-4 w-4" />
        </button>
        <button type="button" className="rounded-lg p-1.5 text-red-300 hover:bg-red-500/10" onClick={onBorrar} aria-label="Quitar ítem">
          <Icon name="borrar" className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-2 grid grid-cols-4 gap-1 rounded-xl bg-navy-900 p-1">
        {TIPOS_ITEM.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onCambio({ tipo: t.id })}
            title={t.detalle}
            className={`rounded-lg py-1.5 text-xs font-bold ${f.tipo === t.id ? 'bg-navy-700 text-tinta-100' : 'text-tinta-400'}`}
          >
            {t.texto}
          </button>
        ))}
      </div>

      {f.tipo === 'numero' && (
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          <label className="text-[11px] font-bold text-tinta-400">
            Unidad
            <input className="campo mt-0.5 px-2 py-1.5 text-sm" list="unidades-planilla" value={f.unidad} onChange={(e) => onCambio({ unidad: e.target.value })} maxLength={12} placeholder="V" />
          </label>
          <label className="text-[11px] font-bold text-tinta-400">
            Mínimo
            <input className="campo mt-0.5 px-2 py-1.5 text-sm" inputMode="decimal" value={f.min} onChange={(e) => onCambio({ min: e.target.value.replace(/[^\d.,-]/g, '') })} placeholder="—" />
          </label>
          <label className="text-[11px] font-bold text-tinta-400">
            Máximo
            <input className="campo mt-0.5 px-2 py-1.5 text-sm" inputMode="decimal" value={f.max} onChange={(e) => onCambio({ max: e.target.value.replace(/[^\d.,-]/g, '') })} placeholder="—" />
          </label>
          <p className="col-span-3 text-[11px] text-tinta-500">Si el valor queda fuera del rango, la planilla lo marca como alerta.</p>
        </div>
      )}

      {f.tipo === 'opcion' && (
        <input
          className="campo mt-2 px-2.5 py-2 text-sm"
          value={f.opciones}
          onChange={(e) => onCambio({ opciones: e.target.value })}
          placeholder="Opciones separadas por coma: Bajo, Normal, Alto"
          aria-label="Opciones"
        />
      )}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-xs font-semibold text-tinta-300">
          <input type="checkbox" className="h-4 w-4 accent-[#2cc79b]" checked={f.obligatorio} onChange={(e) => onCambio({ obligatorio: e.target.checked })} />
          Obligatorio para finalizar
        </label>
        {!verAyuda && (
          <button type="button" className="text-xs font-bold text-menta-300" onClick={() => setVerAyuda(true)}>
            + Ayuda para el operario
          </button>
        )}
      </div>
      {verAyuda && (
        <input
          className="campo mt-2 px-2.5 py-1.5 text-sm"
          value={f.ayuda}
          onChange={(e) => onCambio({ ayuda: e.target.value })}
          maxLength={200}
          placeholder="Ej. Medir con tester en bornes de salida, con 220 V conectado"
          aria-label="Ayuda para el operario"
        />
      )}
    </li>
  );
}

/** Armar o editar una planilla de control (solo la cuenta principal) */
export default function EditorPlanilla({ abierto, cuenta, planilla = null, rubros = [], modelos = [], onCerrar, onGuardado }) {
  const [paso, setPaso] = useState('editar'); // modelo · editar
  const [nombre, setNombre] = useState('');
  const [rubro, setRubro] = useState('');
  const [activa, setActiva] = useState(true);
  const [filas, setFilas] = useState([]);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!abierto) return;
    setError('');
    if (planilla) {
      setPaso('editar');
      setNombre(planilla.nombre || '');
      setRubro(planilla.categoria_id ? String(planilla.categoria_id) : '');
      setActiva(planilla.activa !== false);
      setFilas((planilla.items || []).map(aFila));
    } else {
      setPaso('modelo');
      setNombre('');
      setRubro('');
      setActiva(true);
      setFilas([]);
    }
  }, [abierto, planilla]);

  if (!abierto) return null;

  function usarModelo(m) {
    if (m) {
      setNombre(m.nombre);
      const r = rubros.find((x) => (m.rubros || []).includes(x.slug));
      setRubro(r ? String(r.id) : '');
      setFilas((m.items || []).map((it) => aFila({ ...it, id: '' })));
    } else {
      setFilas([aFila({ tipo: 'check' })]);
    }
    setPaso('editar');
  }

  const cambiar = (k, cambios) => setFilas((fs) => fs.map((f) => (f.k === k ? { ...f, ...cambios } : f)));
  const mover = (i, d) =>
    setFilas((fs) => {
      const j = i + d;
      if (j < 0 || j >= fs.length) return fs;
      const x = [...fs];
      [x[i], x[j]] = [x[j], x[i]];
      return x;
    });

  async function guardar() {
    setError('');
    if (!nombre.trim()) return setError('Ponele nombre a la planilla.');
    const validas = filas.filter((f) => f.titulo.trim());
    if (!validas.length) return setError('Agregá al menos un ítem con nombre.');
    const sinOpciones = validas.find((f) => f.tipo === 'opcion' && f.opciones.split(/[,;\n]/).filter((o) => o.trim()).length < 2);
    if (sinOpciones) return setError(`En "${sinOpciones.titulo}" poné al menos 2 opciones separadas por coma.`);
    setGuardando(true);
    const { data, error: err } = await supabase.rpc('guardar_planilla', {
      p_cuenta: cuenta,
      p_id: planilla?.id || null,
      p_nombre: nombre.trim(),
      p_categoria: rubro ? Number(rubro) : null,
      p_items: validas.map(aItem),
      p_activa: activa,
    });
    setGuardando(false);
    if (err) return setError(mensajeError(err));
    onGuardado?.(data);
  }

  async function borrar() {
    if (!planilla?.id || !window.confirm(`¿Borrar la planilla "${planilla.nombre}"? Los tickets ya hechos conservan lo que se cargó.`)) return;
    setGuardando(true);
    const { error: err } = await supabase.rpc('borrar_planilla', { p_id: planilla.id });
    setGuardando(false);
    if (err) return setError(mensajeError(err));
    onGuardado?.(null);
  }

  if (paso === 'modelo') {
    return (
      <Modal abierto onCerrar={onCerrar} titulo="Nueva planilla">
        <div className="space-y-3">
          <p className="text-sm text-tinta-300">Arrancá desde un modelo de tu rubro y después lo ajustás: agregás, sacás o cambiás lo que quieras.</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {modelos.map((m) => (
              <li key={m.slug}>
                <button type="button" onClick={() => usarModelo(m)} className="tarjeta flex w-full items-start gap-3 p-3 text-left hover:bg-navy-850">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-menta-500/15 text-menta-300">
                    <Icon name="documento" className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <b className="block">{m.nombre}</b>
                    <span className="line-clamp-2 text-xs text-tinta-400">{(m.items || []).map((it) => it.titulo).join(' · ')}</span>
                  </span>
                </button>
              </li>
            ))}
            <li>
              <button type="button" onClick={() => usarModelo(null)} className="tarjeta flex w-full items-center gap-3 border-dashed p-3 text-left hover:bg-navy-850">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-navy-700 text-tinta-300">
                  <Icon name="mas" className="h-5 w-5" />
                </span>
                <b>En blanco</b>
              </button>
            </li>
          </ul>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      abierto
      onCerrar={() => !guardando && onCerrar()}
      titulo={planilla ? 'Editar planilla' : 'Nueva planilla'}
      pie={
        <div className="flex gap-2">
          {planilla?.id && (
            <button type="button" className="btn btn-peligro px-3" onClick={borrar} disabled={guardando} aria-label="Borrar planilla">
              <Icon name="borrar" />
            </button>
          )}
          <button type="button" className="btn btn-menta flex-1 py-3 font-extrabold" onClick={guardar} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar planilla'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-[1fr_12rem]">
          <div>
            <label className="etiqueta" htmlFor="ep-nombre">Nombre</label>
            <input id="ep-nombre" className="campo" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} placeholder="Ej. Alarma con monitoreo" />
          </div>
          <div>
            <label className="etiqueta" htmlFor="ep-rubro">Rubro</label>
            <select id="ep-rubro" className="campo" value={rubro} onChange={(e) => setRubro(e.target.value)}>
              <option value="">— Cualquiera —</option>
              {rubros.map((r) => (
                <option key={r.id} value={r.id}>{r.nombre}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <p className="etiqueta">Lo que revisa el operario ({filas.length})</p>
          <ul className="space-y-2">
            {filas.map((f, i) => (
              <FilaItem
                key={f.k}
                f={f}
                n={i + 1}
                total={filas.length}
                onCambio={(c) => cambiar(f.k, c)}
                onMover={(d) => mover(i, d)}
                onBorrar={() => setFilas((fs) => fs.filter((x) => x.k !== f.k))}
              />
            ))}
          </ul>
          <datalist id="unidades-planilla">
            {UNIDADES.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {TIPOS_ITEM.map((t) => (
              <button
                key={t.id}
                type="button"
                className="btn btn-sec py-2 text-sm"
                onClick={() => setFilas((fs) => [...fs, aFila({ tipo: t.id, obligatorio: t.id !== 'texto' })])}
                disabled={filas.length >= 80}
              >
                <Icon name={t.icono} className="h-4 w-4" /> {t.texto}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-tinta-500">
            Tilde: OK / falla / no aplica. Valor: número con unidad (V, pH, ppm…) y rango. Todos los ítems tienen su campo de detalle, y la planilla sus observaciones.
          </p>
        </div>

        {planilla?.id && (
          <label className="flex items-start gap-3 rounded-xl bg-navy-850 p-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#2cc79b]" checked={activa} onChange={(e) => setActiva(e.target.checked)} />
            <span>
              <b className="text-tinta-100">Activa</b>
              <span className="block text-tinta-400">Si la apagás, no aparece para elegir en tickets nuevos. Los que ya la tienen la siguen usando.</span>
            </span>
          </label>
        )}
        {planilla?.id && (
          <p className="text-xs text-tinta-500">Los cambios también se aplican a los tickets que todavía no se empezaron a completar.</p>
        )}

        {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      </div>
    </Modal>
  );
}
