'use client';

import { useEffect, useState } from 'react';

const cuando = (iso) => (iso ? new Date(iso).toLocaleString('es-UY', { dateStyle: 'short', timeStyle: 'short' }) : '');

function Visor({ fotos, indice, onIr, onCerrar }) {
  const f = fotos[indice];
  useEffect(() => {
    const tecla = (e) => {
      if (e.key === 'Escape') onCerrar();
      if (e.key === 'ArrowRight' && indice < fotos.length - 1) onIr(indice + 1);
      if (e.key === 'ArrowLeft' && indice > 0) onIr(indice - 1);
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [indice, fotos.length, onIr, onCerrar]);
  const boton = 'rounded-full bg-white/10 px-4 py-2 text-sm font-bold text-white disabled:opacity-30';
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black" role="dialog" aria-modal="true" aria-label="Foto del mantenimiento">
      <div className="flex items-center justify-between gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 text-white">
        <span className="text-sm">{indice + 1} de {fotos.length}</span>
        <button type="button" className={boton} onClick={onCerrar}>Cerrar</button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={f.url} alt={f.texto || 'Foto del mantenimiento'} className="max-h-full max-w-full object-contain" referrerPolicy="no-referrer" />
      </div>
      <div className="px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] text-white">
        <p className="min-h-5 text-center text-sm">{f.texto}</p>
        <p className="text-center text-xs text-white/60">{cuando(f.en)}</p>
        <div className="mt-3 flex justify-between">
          <button type="button" className={boton} disabled={indice === 0} onClick={() => onIr(indice - 1)}>‹ Anterior</button>
          <button type="button" className={boton} disabled={indice === fotos.length - 1} onClick={() => onIr(indice + 1)}>Siguiente ›</button>
        </div>
      </div>
    </div>
  );
}

/** Botón "Ver fotos" de una visita: las trae recién al tocarlo, para no gastar datos del celular */
export default function FotosVisita({ token, visita }) {
  const [fotos, setFotos] = useState(null);
  const [abierta, setAbierta] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [ver, setVer] = useState(null);
  if (!visita.fotos) return null;

  async function abrir() {
    if (abierta) return setAbierta(false);
    setAbierta(true);
    if (fotos?.length) return;
    setCargando(true);
    setError('');
    try {
      const q = new URLSearchParams({ t: token, turno: visita.turno_id });
      if (visita.registro_id) q.set('reg', visita.registro_id);
      const r = await fetch(`/api/portal/fotos?${q}`, { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error);
      setFotos(d.fotos || []);
    } catch (e) {
      setError(e.message || 'No pudimos cargar las fotos.');
    }
    setCargando(false);
  }

  return (
    <div className="mt-2">
      <button type="button" onClick={abrir} aria-expanded={abierta} className="text-xs font-bold text-[#176ba8]">
        {abierta ? 'Ocultar fotos' : `Ver ${visita.fotos === 1 ? 'la foto' : `las ${visita.fotos} fotos`}`}
      </button>
      {abierta && (
        <div className="mt-2">
          {cargando && <p className="text-xs text-slate-500">Cargando fotos…</p>}
          {error && <p className="text-xs text-red-600">{error}</p>}
          {fotos && fotos.length === 0 && <p className="text-xs text-slate-500">Las fotos ya no están disponibles.</p>}
          {fotos?.length > 0 && (
            <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
              {fotos.map((f, i) => (
                <li key={f.id}>
                  <button type="button" onClick={() => setVer(i)} className="block aspect-square w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100" aria-label={f.texto || `Foto ${i + 1}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={f.url} alt="" loading="lazy" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {ver !== null && fotos?.[ver] && <Visor fotos={fotos} indice={ver} onIr={setVer} onCerrar={() => setVer(null)} />}
    </div>
  );
}
