'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import Icon from '@/components/Icon';
import { usePanel } from '@/components/PanelContext';
import { useMarca } from '@/components/MarcaContexto';
import { escapar, mensajeError } from '@/lib/util';
import { AVISO_SQL_38, cargarEquipos, faltaSql38, linkEtiqueta, sitioActual } from '@/lib/equipos';

const TAMANOS = [
  ['chica', 'Chica · 5 × 3 cm', 50, 30, 24],
  ['mediana', 'Mediana · 7 × 4 cm', 70, 40, 32],
  ['grande', 'Grande · 9 × 5 cm', 90, 50, 42],
];

/** Etiquetas con QR para pegar en cada equipo: el técnico lo abre en la app y el cliente ve su historial */
export default function Etiquetas() {
  const router = useRouter();
  const { profesional, empresa } = usePanel();
  const marca = useMarca();
  const [equipos, setEquipos] = useState(null);
  const [elegidos, setElegidos] = useState([]);
  const [qrs, setQrs] = useState({});
  const [tam, setTam] = useState('mediana');
  const [error, setError] = useState('');
  const cuenta = profesional.id;
  const nombreEmpresa = empresa?.nombre || profesional.nombre_publico || '';
  const sitio = sitioActual(marca);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const cliente = q.get('cliente');
    const solo = (q.get('equipos') || '').split(',').filter(Boolean);
    cargarEquipos(cuenta, cliente || null).then(({ equipos: lista, error: err }) => {
      if (err) setError(faltaSql38(err) ? AVISO_SQL_38 : mensajeError(err));
      const activos = lista.filter((e) => e.activo);
      setEquipos(activos);
      setElegidos(solo.length ? activos.filter((e) => solo.includes(e.id)).map((e) => e.id) : activos.map((e) => e.id));
    });
  }, [cuenta]);

  // Los QR (SVG) se arman en el celular, sin servicios de afuera
  useEffect(() => {
    if (!equipos?.length) return;
    let vivo = true;
    import('qrcode').then(async (QR) => {
      const mapa = {};
      for (const e of equipos) {
        mapa[e.id] = await QR.toString(linkEtiqueta(sitio, e.qr), { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
      }
      if (vivo) setQrs(mapa);
    });
    return () => {
      vivo = false;
    };
  }, [equipos, sitio]);

  const t = TAMANOS.find(([v]) => v === tam);
  const lista = useMemo(() => (equipos || []).filter((e) => elegidos.includes(e.id)), [equipos, elegidos]);
  const dominio = sitio.replace(/^https?:\/\/(www\.)?/, '');

  function etiquetaHtml(e) {
    const [, , ancho, alto, qr] = t;
    return `<div class="et" style="width:${ancho}mm;height:${alto}mm">
      <div class="qr" style="width:${qr * 0.62}mm;height:${qr * 0.62}mm">${qrs[e.id] || ''}</div>
      <div class="tx">
        <div class="emp">${escapar(nombreEmpresa)}</div>
        <div class="cod">${escapar(e.codigo)}</div>
        <div class="nom">${escapar(e.nombre)}</div>
        <div class="pie">Escaneá para ver el historial · ${escapar(dominio)}</div>
      </div>
    </div>`;
  }

  function imprimir() {
    const w = window.open('', '_blank');
    if (!w) return setError('El navegador bloqueó la ventana: permití las ventanas emergentes para imprimir.');
    w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Etiquetas QR</title>
      <style>
        @page { size: A4; margin: 8mm; }
        * { box-sizing: border-box; }
        body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #0b1730; }
        .hoja { display: flex; flex-wrap: wrap; gap: 3mm; }
        .et { border: 0.3mm dashed #9aa6b2; border-radius: 2mm; padding: 2mm; display: flex; gap: 2.5mm; align-items: center; overflow: hidden; break-inside: avoid; }
        .qr svg { width: 100%; height: 100%; display: block; }
        .tx { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 0.6mm; }
        .emp { font-size: 2.4mm; font-weight: 700; color: #6b7684; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .cod { font-family: 'Courier New', monospace; font-size: 5.2mm; font-weight: 900; letter-spacing: 0.2mm; }
        .nom { font-size: 2.6mm; line-height: 1.15; max-height: 6.2mm; overflow: hidden; }
        .pie { font-size: 1.9mm; color: #6b7684; }
      </style></head><body><div class="hoja">${lista.map(etiquetaHtml).join('')}</div>
      <script>window.onload = () => setTimeout(() => window.print(), 300);<\/script></body></html>`);
    w.document.close();
  }

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-navy-800 bg-navy-950/95 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => router.back()} className="rounded-full p-1.5 text-tinta-300 hover:bg-navy-800" aria-label="Volver">
            <Icon name="izq" />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-2xl font-extrabold">Etiquetas QR</h1>
        </div>
      </header>
      <div className="space-y-3 px-4 pt-4">
        <p className="text-sm text-tinta-300">
          Imprimilas en papel adhesivo y pegá cada una en su equipo (en el DVR, el tablero, la máquina del aire…). Quien la escanee ve el código y quién lo
          mantiene; tu equipo lo abre en la app y el cliente, con su link, ve el historial.
        </p>
        {error && <p className="rounded-xl bg-navy-850 p-3 text-sm text-tinta-300">{error}</p>}
        <div className="grid grid-cols-3 gap-1.5">
          {TAMANOS.map(([v, texto]) => (
            <button key={v} type="button" className={`chip justify-center py-2 text-xs ${tam === v ? 'chip-activo' : ''}`} onClick={() => setTam(v)}>
              {texto}
            </button>
          ))}
        </div>
        {equipos === null ? (
          <p className="py-6 text-center text-tinta-400">Cargando…</p>
        ) : equipos.length === 0 ? (
          !error && <p className="tarjeta p-6 text-center text-sm text-tinta-400">No hay equipos para imprimir.</p>
        ) : (
          <>
            <ul className="space-y-1.5">
              {equipos.map((e) => {
                const si = elegidos.includes(e.id);
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => setElegidos((x) => (si ? x.filter((y) => y !== e.id) : [...x, e.id]))}
                      className={`flex w-full items-center gap-3 rounded-xl border p-2.5 text-left ${si ? 'border-menta-400 bg-menta-500/10' : 'border-navy-700 bg-navy-850'}`}
                    >
                      <span className={`grid h-5 w-5 shrink-0 place-items-center rounded border ${si ? 'border-menta-400 bg-menta-400 text-navy-950' : 'border-tinta-500'}`}>
                        {si && <Icon name="check" className="h-3.5 w-3.5" />}
                      </span>
                      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-white p-1">
                        {qrs[e.id] ? <span className="block h-full w-full [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qrs[e.id] }} /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <b className="block font-mono text-sm text-menta-200">{e.codigo}</b>
                        <span className="block truncate text-xs text-tinta-400">{[e.nombre, e.cliente].filter(Boolean).join(' · ')}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <button type="button" className="btn btn-menta w-full py-3 font-extrabold" onClick={imprimir} disabled={!lista.length || Object.keys(qrs).length < equipos.length}>
              <Icon name="imprimir" /> Imprimir {lista.length} etiqueta{lista.length === 1 ? '' : 's'}
            </button>
          </>
        )}
        <div className="h-4" />
      </div>
    </>
  );
}
