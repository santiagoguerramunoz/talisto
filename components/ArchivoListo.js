'use client';

import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import Modal from './Modal';
import { mensajeError } from '@/lib/util';
import { AVISO_SQL_37, faltaSql37 } from '@/lib/informePreventivo';

const tamano = (b) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/**
 * Arma un archivo (PDF o Excel) y lo deja listo para mandar, bajar o abrir.
 * Se comparte con un toque aparte: así el celular (sobre todo iPhone) deja abrir WhatsApp o el mail.
 * armar: async ({ alAvanzar }) => File
 */
export default function ArchivoListo({ abierto, titulo = 'Archivo', ayuda, textoCompartir, armar, onCerrar }) {
  const [archivo, setArchivo] = useState(null);
  const [paso, setPaso] = useState('');
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const url = useRef(null);
  const armarRef = useRef(armar);
  armarRef.current = armar;

  useEffect(() => {
    if (!abierto) return undefined;
    let vivo = true;
    setArchivo(null);
    setError('');
    setAviso('');
    setPaso('Armando…');
    armarRef
      .current({ alAvanzar: (t) => vivo && setPaso(t) })
      .then((f) => {
        if (!vivo) return;
        setArchivo(f);
        setPaso('');
      })
      .catch((e) => {
        if (!vivo) return;
        setPaso('');
        setError(faltaSql37(e) ? AVISO_SQL_37 : mensajeError(e));
      });
    return () => {
      vivo = false;
      if (url.current) {
        URL.revokeObjectURL(url.current);
        url.current = null;
      }
    };
  }, [abierto]);

  if (!abierto) return null;

  const enlace = () => {
    if (!url.current) url.current = URL.createObjectURL(archivo);
    return url.current;
  };
  const puedeCompartir = !!archivo && typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [archivo] });

  function bajar() {
    const a = document.createElement('a');
    a.href = enlace();
    a.download = archivo.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function compartir() {
    setAviso('');
    try {
      await navigator.share({ files: [archivo], title: archivo.name, text: textoCompartir || archivo.name });
    } catch (e) {
      if (e?.name !== 'AbortError') {
        bajar();
        setAviso('No se pudo abrir el menú para compartir: se bajó el archivo, adjuntalo donde quieras mandarlo.');
      }
    }
  }

  const esPdf = archivo?.type === 'application/pdf';

  return (
    <Modal abierto onCerrar={onCerrar} titulo={titulo}>
      <div className="space-y-4">
        {paso && (
          <div className="flex items-center gap-3 rounded-2xl bg-navy-850 p-4">
            <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-menta-400 border-t-transparent" />
            <p className="text-sm text-tinta-200">{paso}</p>
          </div>
        )}
        {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
        {archivo && (
          <>
            <div className="flex items-center gap-3 rounded-2xl bg-navy-850 p-3">
              <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${esPdf ? 'bg-red-500/15 text-red-300' : 'bg-menta-500/15 text-menta-300'}`}>
                <Icon name={esPdf ? 'documento' : 'grafico'} />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">{archivo.name}</p>
                <p className="text-xs text-tinta-400">{tamano(archivo.size)} · listo</p>
              </div>
            </div>
            {ayuda && <p className="text-sm text-tinta-300">{ayuda}</p>}
            <div className="grid gap-2">
              {puedeCompartir && (
                <button type="button" className="btn btn-menta w-full py-3 font-extrabold" onClick={compartir}>
                  <Icon name="compartir" /> Mandar (WhatsApp, mail…)
                </button>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="btn btn-sec py-2.5 font-bold" onClick={bajar}>
                  <Icon name="descargar" className="h-4 w-4" /> Descargar
                </button>
                <a className="btn btn-sec py-2.5 font-bold" href={enlace()} target="_blank" rel="noreferrer">
                  <Icon name="ojo" className="h-4 w-4" /> Abrir
                </a>
              </div>
            </div>
            {aviso && <p className="rounded-xl bg-amber-400/10 p-3 text-sm text-amber-200">{aviso}</p>}
          </>
        )}
      </div>
    </Modal>
  );
}
