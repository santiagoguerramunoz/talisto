'use client';

import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import Modal from './Modal';
import { mensajeError } from '@/lib/util';

const comparte = (archivo) =>
  !!archivo && typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [archivo] });
// Chrome (Android y PC) rechaza los .xlsx al compartir aunque canShare diga que sí; el iPhone y el iPad los aceptan.
const esIos = () =>
  typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

function bajar(archivo) {
  const url = URL.createObjectURL(archivo);
  const a = document.createElement('a');
  a.href = url;
  a.download = archivo.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** Planilla B2B lista para mandar: PDF por WhatsApp o mail, y el Excel para bajar (o mandar, en iPhone) */
export default function EnviarPlanilla({ abierto, armarPdf, armarExcel, onCerrar }) {
  const [archivos, setArchivos] = useState(null); // { pdf, excel }
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const armar = useRef(null);
  armar.current = async () => ({ pdf: await armarPdf(), excel: armarExcel() });

  useEffect(() => {
    if (!abierto) return undefined;
    let vivo = true;
    setArchivos(null);
    setError('');
    setAviso('');
    armar
      .current()
      .then((a) => vivo && setArchivos(a))
      .catch((e) => vivo && setError(`No se pudo armar la planilla: ${mensajeError(e)}`));
    return () => {
      vivo = false;
    };
  }, [abierto]);

  if (!abierto) return null;

  async function mandar(archivo) {
    setAviso('');
    try {
      await navigator.share({ files: [archivo], title: archivo.name });
    } catch (e) {
      if (e?.name === 'AbortError') return; // cerró el menú
      bajar(archivo);
      setAviso('El navegador no abrió el menú para compartir. Se descargó el archivo: en WhatsApp, tocá Adjuntar > Documento y elegilo.');
    }
  }

  const { pdf, excel } = archivos || {};
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Enviar planilla">
      <div className="space-y-4">
        {!archivos && !error && (
          <div className="flex items-center gap-3 rounded-2xl bg-navy-850 p-4">
            <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-menta-400 border-t-transparent" />
            <p className="text-sm text-tinta-200">Armando la planilla…</p>
          </div>
        )}
        {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
        {archivos && (
          <>
            <div className="grid gap-2">
              {comparte(pdf) && (
                <button type="button" className="btn btn-menta w-full py-3 font-extrabold" onClick={() => mandar(pdf)}>
                  <Icon name="whatsapp" /> Mandar en PDF (WhatsApp, mail…)
                </button>
              )}
              {esIos() && comparte(excel) && (
                <button type="button" className="btn btn-sec w-full py-3 font-bold" onClick={() => mandar(excel)}>
                  <Icon name="compartir" /> Mandar en Excel
                </button>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="btn btn-sec py-2.5 font-bold" onClick={() => bajar(pdf)}>
                  <Icon name="descargar" className="h-4 w-4" /> Bajar PDF
                </button>
                <button type="button" className="btn btn-sec py-2.5 font-bold" onClick={() => bajar(excel)}>
                  <Icon name="descargar" className="h-4 w-4" /> Bajar Excel
                </button>
              </div>
            </div>
            {!esIos() && (
              <p className="text-xs text-tinta-400">
                Chrome no permite mandar archivos Excel directo desde una web. Si el cliente necesita el Excel, bajalo y adjuntalo en WhatsApp como documento.
              </p>
            )}
            {aviso && <p className="rounded-xl bg-amber-400/10 p-3 text-sm text-amber-200">{aviso}</p>}
          </>
        )}
      </div>
    </Modal>
  );
}
