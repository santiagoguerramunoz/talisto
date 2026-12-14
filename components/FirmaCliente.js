'use client';

import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import Modal from './Modal';
import { avisar } from '@/lib/avisos';
import { mensajeError } from '@/lib/util';
import { AVISO_SQL_37, faltaSql37, guardarFirmaPreventivo, sinFirmaPreventivo } from '@/lib/informePreventivo';

const TINTA = '#0b1730';

/** Lienzo para firmar con el dedo (o el mouse). Devuelve la firma recortada como PNG transparente. */
function Lienzo({ onCambio, control }) {
  const canvas = useRef(null);
  const trazo = useRef(null);
  const caja = useRef(null);

  useEffect(() => {
    const c = canvas.current;
    const preparar = () => {
      const r = c.getBoundingClientRect();
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      const ctx = c.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = TINTA;
      ctx.fillStyle = TINTA;
      caja.current = null;
      onCambio(false);
    };
    preparar();
    control.current = { ...control.current, borrar: preparar };
    return undefined;
  }, [onCambio, control]);

  const punto = (e) => {
    const r = canvas.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, p: e.pressure && e.pointerType === 'pen' ? e.pressure : 0.5 };
  };
  const marcar = ({ x, y }) => {
    const b = caja.current || { x1: x, y1: y, x2: x, y2: y };
    caja.current = { x1: Math.min(b.x1, x), y1: Math.min(b.y1, y), x2: Math.max(b.x2, x), y2: Math.max(b.y2, y) };
  };

  function bajar(e) {
    e.preventDefault();
    canvas.current.setPointerCapture?.(e.pointerId);
    const p = punto(e);
    trazo.current = { ultimo: p, medio: p };
    const ctx = canvas.current.getContext('2d');
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.3, 0, Math.PI * 2);
    ctx.fill();
    marcar(p);
  }
  function mover(e) {
    if (!trazo.current) return;
    e.preventDefault();
    const ctx = canvas.current.getContext('2d');
    const eventos = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    (eventos.length ? eventos : [e]).forEach((ev) => {
      const p = punto(ev);
      const { ultimo, medio } = trazo.current;
      const nuevoMedio = { x: (ultimo.x + p.x) / 2, y: (ultimo.y + p.y) / 2 };
      ctx.lineWidth = 1.6 + p.p * 2;
      ctx.beginPath();
      ctx.moveTo(medio.x, medio.y);
      ctx.quadraticCurveTo(ultimo.x, ultimo.y, nuevoMedio.x, nuevoMedio.y);
      ctx.stroke();
      trazo.current = { ultimo: p, medio: nuevoMedio };
      marcar(p);
    });
    onCambio(true);
  }
  function soltar() {
    if (trazo.current) onCambio(!!caja.current);
    trazo.current = null;
  }

  // Recorta lo firmado y lo exporta
  control.current = {
    ...control.current,
    exportar: () =>
    new Promise((ok) => {
      const c = canvas.current;
      const b = caja.current;
      if (!c || !b) return ok(null);
      const dpr = c.width / c.getBoundingClientRect().width;
      const pad = 8;
      const x = Math.max(0, Math.floor((b.x1 - pad) * dpr));
      const y = Math.max(0, Math.floor((b.y1 - pad) * dpr));
      const w = Math.min(c.width - x, Math.ceil((b.x2 - b.x1 + pad * 2) * dpr));
      const h = Math.min(c.height - y, Math.ceil((b.y2 - b.y1 + pad * 2) * dpr));
      const salida = document.createElement('canvas');
      const escala = Math.min(1, 900 / w);
      salida.width = Math.max(1, Math.round(w * escala));
      salida.height = Math.max(1, Math.round(h * escala));
      salida.getContext('2d').drawImage(c, x, y, w, h, 0, 0, salida.width, salida.height);
      salida.toBlob((blob) => ok(blob), 'image/png');
    }),
  };

  return (
    <canvas
      ref={canvas}
      className="block h-48 w-full cursor-crosshair touch-none rounded-2xl bg-white"
      onPointerDown={bajar}
      onPointerMove={mover}
      onPointerUp={soltar}
      onPointerCancel={soltar}
      onPointerLeave={soltar}
      aria-label="Espacio para firmar"
    />
  );
}

/**
 * Firma del cliente al terminar el mantenimiento (o el motivo por el que no firmó).
 * onListo({ firma_ruta, firma_nombre, firma_documento, firmado_en, sin_firma_motivo })
 */
export default function FirmaCliente({ abierto, cuenta, turnoId, anterior, cliente, onCerrar, onListo }) {
  const [modo, setModo] = useState('firma');
  const [hay, setHay] = useState(false);
  const [nombre, setNombre] = useState('');
  const [documento, setDocumento] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const lienzo = useRef({});

  useEffect(() => {
    if (!abierto) return;
    setModo('firma');
    setHay(false);
    setNombre('');
    setDocumento('');
    setMotivo('');
    setError('');
  }, [abierto]);

  if (!abierto) return null;

  async function guardar() {
    setError('');
    if (modo === 'firma') {
      if (!hay) return setError('Falta la firma: que firme en el recuadro blanco.');
      if (nombre.trim().length < 2) return setError('Escribí la aclaración: nombre de quien firma.');
    } else if (motivo.trim().length < 3) return setError('Contá por qué no firmó (ej. no había nadie en el lugar).');
    setGuardando(true);
    try {
      let r;
      if (modo === 'firma') {
        const png = await lienzo.current.exportar?.();
        if (!png) throw new Error('No se pudo leer la firma. Probá de nuevo.');
        r = await guardarFirmaPreventivo({ cuenta, turnoId, png, nombre: nombre.trim(), documento: documento.trim(), anterior });
        r = { ...r, firma_nombre: nombre.trim().replace(/\s+/g, ' '), firma_documento: documento.trim() || null, sin_firma_motivo: null };
      } else {
        await sinFirmaPreventivo({ turnoId, motivo: motivo.trim(), anterior });
        r = { firma_ruta: null, firma_nombre: null, firma_documento: null, firmado_en: null, sin_firma_motivo: motivo.trim() };
      }
      avisar();
      onListo?.(r);
    } catch (e) {
      setError(faltaSql37(e) ? AVISO_SQL_37 : mensajeError(e));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo="Firma del cliente"
      pie={
        <button type="button" className="btn btn-menta w-full py-3 font-extrabold" onClick={guardar} disabled={guardando}>
          <Icon name="check" /> {guardando ? 'Guardando…' : modo === 'firma' ? 'Guardar la firma' : 'Guardar sin firma'}
        </button>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-navy-850 p-1">
          {[
            ['firma', 'Firma el cliente'],
            ['sin', 'No hay quien firme'],
          ].map(([v, t]) => (
            <button
              key={v}
              type="button"
              onClick={() => {
                setModo(v);
                setError('');
              }}
              className={`rounded-xl py-2 text-sm font-bold ${modo === v ? 'bg-navy-700 text-tinta-100' : 'text-tinta-400'}`}
            >
              {t}
            </button>
          ))}
        </div>

        {modo === 'firma' ? (
          <>
            <p className="text-sm text-tinta-300">
              {cliente ? <b className="text-tinta-100">{cliente}</b> : 'El cliente'} firma que recibió conforme el mantenimiento. Pasale el celular.
            </p>
            <div className="relative">
              <Lienzo onCambio={setHay} control={lienzo} />
              {!hay && <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm font-semibold text-slate-400">Firmá acá con el dedo</p>}
              <div className="pointer-events-none absolute inset-x-6 bottom-9 border-b border-dashed border-slate-300" />
              {hay && (
                <button type="button" className="absolute right-2 top-2 rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600" onClick={() => lienzo.current.borrar?.()}>
                  Borrar
                </button>
              )}
            </div>
            <div>
              <label className="etiqueta" htmlFor="fi-nombre">Aclaración *</label>
              <input id="fi-nombre" className="campo" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={120} placeholder="Nombre y apellido de quien firma" autoComplete="off" />
            </div>
            <div>
              <label className="etiqueta" htmlFor="fi-doc">Documento (opcional)</label>
              <input id="fi-doc" className="campo" value={documento} onChange={(e) => setDocumento(e.target.value)} maxLength={40} inputMode="numeric" placeholder="Ej. 1.234.567-8" autoComplete="off" />
            </div>
          </>
        ) : (
          <div>
            <label className="etiqueta" htmlFor="fi-motivo">¿Por qué no firmó? *</label>
            <textarea id="fi-motivo" rows={3} className="campo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Ej. No había nadie en el local; quedó la llave con el portero" />
            <p className="mt-1 text-xs text-tinta-400">Queda escrito en el informe que se le manda al cliente.</p>
          </div>
        )}
        {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      </div>
    </Modal>
  );
}
