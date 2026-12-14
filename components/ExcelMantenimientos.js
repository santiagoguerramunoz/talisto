'use client';

import { useEffect, useState } from 'react';
import Icon from './Icon';
import Modal from './Modal';
import ArchivoListo from './ArchivoListo';
import { supabase } from '@/lib/supabase';
import { fechaISO, sumarDias } from '@/lib/fechas';
import { excelMantenimientos } from '@/lib/excelPreventivos';

const PERIODOS = [
  ['3', 'Últimos 3 meses', 91],
  ['6', 'Últimos 6 meses', 183],
  ['12', 'Último año', 365],
  ['otro', 'Elegir fechas', null],
];

/** Excel con los mantenimientos (valores, alertas, materiales y gráficos) de la empresa o de un cliente */
export default function ExcelMantenimientos({ abierto, cuenta, empresa, clienteId = null, clienteNombre = '', onCerrar }) {
  const hoy = new Date();
  const [periodo, setPeriodo] = useState('6');
  const [desde, setDesde] = useState(fechaISO(sumarDias(hoy, -183)));
  const [hasta, setHasta] = useState(fechaISO(hoy));
  const [listo, setListo] = useState(null); // { desde, hasta }
  const [error, setError] = useState('');

  useEffect(() => {
    if (!abierto) return;
    setListo(null);
    setError('');
  }, [abierto]);

  if (!abierto) return null;

  function armar() {
    setError('');
    const p = PERIODOS.find(([v]) => v === periodo);
    const rango = p[2] ? { desde: fechaISO(sumarDias(new Date(), -p[2])), hasta: fechaISO(new Date()) } : { desde, hasta };
    if (!rango.desde || !rango.hasta || rango.hasta < rango.desde) return setError('Revisá las fechas.');
    setListo(rango);
  }

  if (listo) {
    return (
      <ArchivoListo
        abierto
        titulo="Excel de mantenimientos"
        ayuda="Trae una hoja de resumen, una por cliente y planilla con los valores (en rojo lo que está fuera de rango), los gráficos de cada valor medido y los materiales usados."
        textoCompartir={`Mantenimientos${clienteNombre ? ` · ${clienteNombre}` : ''}`}
        armar={async () => {
          const { data, error: err } = await supabase.rpc('historial_preventivo', {
            p_cuenta: cuenta,
            p_desde: listo.desde,
            p_hasta: listo.hasta,
            p_cliente: clienteId,
          });
          if (err) throw err;
          return excelMantenimientos(data || [], { empresa, cliente: clienteNombre, desde: listo.desde, hasta: listo.hasta });
        }}
        onCerrar={onCerrar}
      />
    );
  }

  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo="Excel de mantenimientos"
      pie={
        <button type="button" className="btn btn-menta w-full py-3 font-extrabold" onClick={armar}>
          <Icon name="grafico" /> Armar el Excel
        </button>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-tinta-300">
          {clienteNombre ? (
            <>
              Mantenimientos de <b className="text-tinta-100">{clienteNombre}</b>
            </>
          ) : (
            'Mantenimientos de todos los clientes'
          )}
          : valores medidos, alertas, materiales, firma, y un gráfico por cada valor.
        </p>
        <div className="grid grid-cols-2 gap-2">
          {PERIODOS.map(([v, t]) => (
            <button key={v} type="button" onClick={() => setPeriodo(v)} className={`chip justify-center py-2.5 ${periodo === v ? 'chip-activo' : ''}`}>
              {t}
            </button>
          ))}
        </div>
        {periodo === 'otro' && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="etiqueta" htmlFor="xm-desde">Desde</label>
              <input id="xm-desde" type="date" className="campo" value={desde} onChange={(e) => setDesde(e.target.value)} />
            </div>
            <div>
              <label className="etiqueta" htmlFor="xm-hasta">Hasta</label>
              <input id="xm-hasta" type="date" className="campo" value={hasta} onChange={(e) => setHasta(e.target.value)} />
            </div>
          </div>
        )}
        {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      </div>
    </Modal>
  );
}
