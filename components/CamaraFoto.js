'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';

const AYUDA = {
  NotAllowedError: 'No hay permiso para usar la cámara. Permitila en los ajustes del navegador o de la app para este sitio y tocá Reintentar.',
  NotFoundError: 'Este equipo no tiene cámara. Abrí el ticket desde un celular para sacar las fotos.',
  NotReadableError: 'Otra aplicación está usando la cámara. Cerrala y tocá Reintentar.',
};

/**
 * Cámara dentro de la app: la foto se saca en el momento y no pasa por la galería.
 * onFoto(File) por cada foto aceptada · maximo: cuántas se pueden sacar todavía
 */
export default function CamaraFoto({ maximo = 1, onFoto, onCerrar }) {
  const video = useRef(null);
  const flujo = useRef(null);
  const pedido = useRef(0);
  const [lado, setLado] = useState('environment');
  const [lista, setLista] = useState(false);
  const [error, setError] = useState('');
  const [toma, setToma] = useState(null); // { blob, url }
  const [sacadas, setSacadas] = useState(0);
  const [tope] = useState(maximo); // las que quedaban al abrir

  const apagar = useCallback(() => {
    pedido.current += 1;
    flujo.current?.getTracks().forEach((t) => t.stop());
    flujo.current = null;
  }, []);

  const prender = useCallback(async () => {
    apagar();
    const mio = pedido.current;
    setLista(false);
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Este navegador no deja usar la cámara desde la app. Actualizalo o abrí TaOK! en Chrome o Safari.');
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: lado }, width: { ideal: 1920 }, height: { ideal: 1440 } },
      });
      if (mio !== pedido.current) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      flujo.current = s;
      if (video.current) {
        video.current.srcObject = s;
        await video.current.play().catch(() => {});
      }
    } catch (e) {
      if (mio === pedido.current) setError(AYUDA[e?.name] || 'No se pudo abrir la cámara. Tocá Reintentar.');
    }
  }, [apagar, lado]);

  useEffect(() => {
    prender();
    // El celular corta la cámara al salir de la app: se vuelve a prender al volver
    const volver = () => {
      if (document.visibilityState === 'visible') prender();
      else apagar();
    };
    document.addEventListener('visibilitychange', volver);
    return () => {
      document.removeEventListener('visibilitychange', volver);
      apagar();
    };
  }, [prender, apagar]);

  useEffect(() => {
    const tecla = (e) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      onCerrar?.();
    };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [onCerrar]);

  useEffect(() => () => toma && URL.revokeObjectURL(toma.url), [toma]);

  async function sacar() {
    const v = video.current;
    if (!v?.videoWidth) return;
    const lienzo = document.createElement('canvas');
    lienzo.width = v.videoWidth;
    lienzo.height = v.videoHeight;
    lienzo.getContext('2d').drawImage(v, 0, 0);
    const blob = await new Promise((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.9));
    if (!blob) return setError('No se pudo sacar la foto. Tocá Reintentar.');
    setToma({ blob, url: URL.createObjectURL(blob) });
  }

  function usar() {
    onFoto?.(new File([toma.blob], `foto-${Date.now()}.jpg`, { type: 'image/jpeg' }));
    setToma(null);
    const n = sacadas + 1;
    setSacadas(n);
    if (n >= tope) onCerrar?.();
  }

  const redondo = 'grid h-12 w-12 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-40';
  return createPortal(
    <div className="fixed inset-0 z-[1700] flex flex-col bg-black" role="dialog" aria-modal="true" aria-label="Sacar foto">
      <div className="flex items-center justify-between gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 text-white">
        <p className="text-sm font-semibold">{sacadas ? `${sacadas} foto${sacadas === 1 ? '' : 's'} agregada${sacadas === 1 ? '' : 's'}` : 'Sacar foto'}</p>
        <button type="button" className="rounded-full p-2 text-white/80 hover:bg-white/10" onClick={onCerrar} aria-label="Cerrar cámara">
          <Icon name="cerrar" />
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        <video ref={video} playsInline muted autoPlay onPlaying={() => setLista(true)} className="h-full w-full object-contain" />
        {toma && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={toma.url} alt="Foto recién sacada" className="absolute inset-0 h-full w-full bg-black object-contain" />
        )}
        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black p-6 text-center text-white">
            <Icon name="camara" className="h-10 w-10 text-white/60" />
            <p className="max-w-sm text-sm">{error}</p>
            <button type="button" className="btn btn-menta" onClick={prender}>Reintentar</button>
          </div>
        )}
      </div>
      <div className="px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {toma ? (
          <div className="mx-auto grid max-w-md grid-cols-2 gap-3">
            <button type="button" className="btn btn-sec py-3 font-bold" onClick={() => setToma(null)}>Repetir</button>
            <button type="button" className="btn btn-menta py-3 font-bold" onClick={usar}><Icon name="check" /> Usar foto</button>
          </div>
        ) : (
          <div className="mx-auto flex max-w-md items-center justify-between">
            <button type="button" className={redondo} onClick={() => setLado((l) => (l === 'environment' ? 'user' : 'environment'))} disabled={!!error} aria-label="Cambiar de cámara">
              <Icon name="repetir" />
            </button>
            <button type="button" onClick={sacar} disabled={!lista || !!error} aria-label="Sacar la foto" className="grid h-[72px] w-[72px] place-items-center rounded-full border-4 border-white disabled:opacity-40">
              <span className="h-14 w-14 rounded-full bg-white" />
            </button>
            {sacadas ? (
              <button type="button" className={redondo} onClick={onCerrar} aria-label="Listo"><Icon name="check" /></button>
            ) : (
              <span className="w-12" />
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
