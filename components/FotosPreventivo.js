'use client';

import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';

/** Botón que abre la cámara o la galería (se pueden elegir varias fotos) */
export function BotonFoto({ onArchivos, disabled, className = '', children }) {
  const input = useRef(null);
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => input.current?.click()}>
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const lista = Array.from(e.target.files || []);
          e.target.value = '';
          if (lista.length) onArchivos(lista);
        }}
      />
    </>
  );
}

/** Tira de miniaturas: tocar una la abre grande */
export function MiniFotos({ fotos = [], urls = {}, onVer, chicas = false }) {
  if (!fotos.length) return null;
  const tam = chicas ? 'h-14 w-14' : 'h-20 w-20';
  return (
    <div className="flex flex-wrap gap-1.5">
      {fotos.map((f) => (
        <button key={f.id} type="button" onClick={() => onVer?.(f)} className={`relative ${tam} shrink-0 overflow-hidden rounded-xl border border-navy-700 bg-navy-800`} aria-label={f.nota || 'Ver foto'}>
          {urls[f.ruta] ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={urls[f.ruta]} alt={f.nota || 'Foto'} className="h-full w-full object-cover" loading="lazy" />
          ) : (
            <Icon name="foto" className="m-auto h-5 w-5 text-tinta-500" />
          )}
          {f.nota && <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1 text-[9px] font-semibold text-white">{f.nota}</span>}
        </button>
      ))}
    </div>
  );
}

/** La foto en grande, con su nota; se puede quitar si el ticket está abierto */
export function VisorFoto({ foto, url, titulo, editar, onCerrar, onQuitar, onNota }) {
  const [nota, setNota] = useState(foto?.nota || '');
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    setNota(foto?.nota || '');
  }, [foto]);
  useEffect(() => {
    if (!foto) return undefined;
    const tecla = (e) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        onCerrar?.();
      }
    };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [foto, onCerrar]);
  if (!foto) return null;
  const cambio = (nota || '') !== (foto.nota || '');
  return (
    <div className="fixed inset-0 z-[1600] flex flex-col bg-black/95" role="dialog" aria-modal="true" aria-label="Foto">
      <div className="flex items-center justify-between gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
        <p className="min-w-0 truncate text-sm font-semibold text-white/90">{titulo || 'Foto de evidencia'}</p>
        <button type="button" onClick={onCerrar} className="rounded-full p-2 text-white/80 hover:bg-white/10" aria-label="Cerrar">
          <Icon name="cerrar" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-2">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={foto.nota || 'Foto'} className="max-h-full max-w-full rounded-lg object-contain" />
        ) : (
          <p className="text-sm text-white/60">Cargando…</p>
        )}
      </div>
      <div className="space-y-2 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {editar ? (
          <div className="flex gap-2">
            <input className="campo min-w-0 flex-1" value={nota} maxLength={200} onChange={(e) => setNota(e.target.value)} placeholder="Nota (ej. antes / después)" aria-label="Nota de la foto" />
            {cambio && (
              <button
                type="button"
                className="btn btn-menta shrink-0 px-4 font-bold"
                disabled={ocupado}
                onClick={async () => {
                  setOcupado(true);
                  await onNota?.(foto, nota);
                  setOcupado(false);
                }}
              >
                <Icon name="check" className="h-4 w-4" />
              </button>
            )}
          </div>
        ) : (
          foto.nota && <p className="text-sm text-white/80">{foto.nota}</p>
        )}
        <div className="flex items-center justify-between gap-2 text-xs text-white/50">
          <span>{foto.en ? new Date(foto.en).toLocaleString('es-UY', { dateStyle: 'short', timeStyle: 'short' }) : ''}</span>
          {editar && (
            <button
              type="button"
              className="flex items-center gap-1 rounded-full px-3 py-1.5 font-bold text-red-300 hover:bg-red-500/10"
              disabled={ocupado}
              onClick={async () => {
                if (!window.confirm('¿Quitar esta foto?')) return;
                setOcupado(true);
                await onQuitar?.(foto);
                setOcupado(false);
              }}
            >
              <Icon name="borrar" className="h-4 w-4" /> Quitar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
