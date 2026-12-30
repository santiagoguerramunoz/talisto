'use client';

import { useEffect, useMemo, useState } from 'react';
import GraficoValores from '@/components/GraficoValores';
import { useMarca } from '@/components/MarcaContexto';
import { linkWhatsapp } from '@/lib/util';
import { seriesDeValores } from '@/lib/equipos';
import { MOSTRAR_OTROS_SERVICIOS, recordarPortal } from '@/lib/portal';
import { armarInformePreventivo, resultadoItem } from '@/lib/informePreventivo';
import FotosVisita from './FotosVisita';

const fecha = (iso) => (iso ? new Date(iso).toLocaleDateString('es-UY', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

function alertasDe(v) {
  return (v.items || [])
    .filter((it) => resultadoItem(it, (v.respuestas || {})[it.id]).estado === 'alerta')
    .map((it) => `${it.titulo}: ${resultadoItem(it, v.respuestas[it.id]).texto}`);
}

/** Baja (o comparte en el celular) el informe PDF armado en el navegador */
function BotonInforme({ token, visita, soloEquipo, children }) {
  const [paso, setPaso] = useState('');
  const [error, setError] = useState('');
  async function bajar() {
    setError('');
    setPaso('Preparando…');
    try {
      const { archivo } = await armarInformePreventivo(visita.turno_id, {
        alAvanzar: setPaso,
        fuente: async () => {
          const q = new URLSearchParams({ t: token, turno: visita.turno_id });
          if (soloEquipo) q.set('reg', visita.registro_id);
          const r = await fetch(`/api/portal/informe?${q}`, { cache: 'no-store' });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(d.error || 'No pudimos armar el informe.');
          return d;
        },
      });
      if (navigator.canShare?.({ files: [archivo] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
        try {
          await navigator.share({ files: [archivo], title: archivo.name });
          setPaso('');
          return;
        } catch {
          /* lo canceló: se baja */
        }
      }
      const url = URL.createObjectURL(archivo);
      const a = document.createElement('a');
      a.href = url;
      a.download = archivo.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setPaso('');
    } catch (e) {
      setPaso('');
      setError(e.message || 'No pudimos armar el informe.');
    }
  }
  return (
    <span className="inline-flex flex-col items-end">
      <button type="button" onClick={bajar} disabled={!!paso} className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-60">
        {paso || children}
      </button>
      {error && <span className="mt-1 text-[11px] text-red-600">{error}</span>}
    </span>
  );
}

function Equipo({ token, e, visitas, abierto, onAbrir }) {
  const propias = visitas.filter((v) => v.equipo_id === e.id);
  const ultima = propias[0];
  const alertas = ultima ? alertasDe(ultima) : [];
  const series = useMemo(() => (abierto ? seriesDeValores(propias) : []), [abierto, propias]);
  const estado = !e.activo
    ? ['Dado de baja', 'bg-slate-200 text-slate-600']
    : !ultima
      ? ['Sin mantenimientos todavía', 'bg-slate-100 text-slate-600']
      : alertas.length
        ? [`${alertas.length} punto${alertas.length === 1 ? '' : 's'} a atender`, 'bg-red-50 text-red-700']
        : ['Todo en orden', 'bg-emerald-50 text-emerald-700'];

  return (
    <li id={`eq-${e.id}`} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <button type="button" onClick={onAbrir} className="block w-full p-4 text-left">
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="flex items-center gap-2">
              <span className="shrink-0 rounded-lg bg-[#0b1730] px-2 py-0.5 font-mono text-xs font-extrabold text-white">{e.codigo}</span>
              <b className="truncate text-slate-900">{e.nombre}</b>
            </span>
            <span className="mt-1 block text-xs text-slate-500">{[e.tipo, e.ubicacion].filter(Boolean).join(' · ')}</span>
          </span>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${estado[1]}`}>{estado[0]}</span>
        </span>
        <span className="mt-2 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-600">
          <span>Último mantenimiento: <b className="text-slate-800">{ultima ? fecha(ultima.inicio) : '—'}</b></span>
          {e.proximo && (
            <span>
              Próximo: <b className="text-slate-800">{fecha(e.proximo)}</b>
            </span>
          )}
        </span>
      </button>

      {abierto && (
        <div className="space-y-4 border-t border-slate-100 bg-slate-50/60 p-4">
          {(e.marca || e.modelo || e.serie || e.instalado_en || (e.datos || []).length > 0) && (
            <p className="text-xs text-slate-600">
              {[e.marca, e.modelo, e.serie ? `Serie ${e.serie}` : '', e.instalado_en ? `Instalado el ${fecha(e.instalado_en)}` : '', ...(e.datos || []).map((d) => `${d.k}: ${d.v}`)]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          {series.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-extrabold text-slate-900">Valores medidos</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {series.map((s) => (
                  <GraficoValores key={`${s.item.titulo}|${s.item.unidad || ''}`} serie={s} claro />
                ))}
              </div>
            </div>
          )}
          <div>
            <h3 className="mb-2 text-sm font-extrabold text-slate-900">Mantenimientos</h3>
            {propias.length === 0 ? (
              <p className="text-sm text-slate-500">Todavía no hay mantenimientos finalizados de este equipo.</p>
            ) : (
              <ul className="space-y-2">
                {propias.map((v) => {
                  const a = alertasDe(v);
                  const r = v.resumen || {};
                  return (
                    <li key={v.registro_id} className="rounded-xl border border-slate-200 bg-white p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 text-sm">
                          <b className="text-slate-900">{fecha(v.inicio)}</b>
                          <span className="block text-xs text-slate-500">
                            {[v.tecnico ? `Técnico: ${v.tecnico}` : '', `${r.completos ?? 0} de ${r.total ?? 0} controles`, v.fotos ? `${v.fotos} foto${v.fotos === 1 ? '' : 's'}` : '', v.firma_nombre ? `Firmó ${v.firma_nombre}` : '']
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </div>
                        <BotonInforme token={token} visita={v} soloEquipo>
                          Informe PDF
                        </BotonInforme>
                      </div>
                      {a.length > 0 && <p className="mt-1.5 text-xs font-semibold text-red-700">A atender: {a.join(' · ')}</p>}
                      {v.observaciones && <p className="mt-1 text-xs text-slate-600">{v.observaciones}</p>}
                      <FotosVisita token={token} visita={v} />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export default function PortalVista({ token, datos }) {
  const marca = useMarca();
  const { empresa = {}, cliente = {}, equipos = [], visitas = [], sueltas = [] } = datos;
  const [abierto, setAbierto] = useState(null);

  useEffect(() => {
    recordarPortal(token);
    const q = new URLSearchParams(window.location.search).get('equipo');
    const id = q || (window.location.hash.startsWith('#eq-') ? window.location.hash.slice(4) : null);
    if (id && equipos.some((e) => e.id === id)) {
      setAbierto(id);
      setTimeout(() => document.getElementById(`eq-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    }
  }, [token, equipos]);

  // agrupados por dirección
  const grupos = useMemo(() => {
    const m = new Map();
    equipos.forEach((e) => {
      const k = e.direccion || '';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(e);
    });
    return [...m.entries()];
  }, [equipos]);
  const conAlertas = equipos.filter((e) => {
    const u = visitas.find((v) => v.equipo_id === e.id);
    return e.activo && u && alertasDe(u).length;
  }).length;

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-800">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-4">
          {empresa.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={empresa.logo_url} alt="" className="h-11 w-auto max-w-[120px] object-contain" referrerPolicy="no-referrer" />
          ) : null}
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-extrabold text-[#0b1730]">{empresa.nombre || 'Mantenimiento'}</p>
            <p className="truncate text-xs text-slate-500">{[empresa.telefono, empresa.email].filter(Boolean).join(' · ')}</p>
          </div>
          {empresa.telefono && linkWhatsapp(empresa.telefono) && (
            <a href={linkWhatsapp(empresa.telefono, `Hola, soy de ${cliente.nombre || ''}. Les escribo por el mantenimiento.`)} target="_blank" rel="noreferrer" className="shrink-0 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white">
              WhatsApp
            </a>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-5 px-4 py-5">
        <section>
          <h1 className="text-2xl font-extrabold text-slate-900">{cliente.nombre}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {equipos.length > 0 ? (
              <>
                {equipos.length} equipo{equipos.length === 1 ? '' : 's'} en mantenimiento
                {conAlertas ? ` · ${conAlertas} con puntos a atender` : ''}. Tocá cada uno para ver su historial, las fotos, los valores medidos y los informes.
              </>
            ) : (
              'Acá están tus mantenimientos, con las fotos y el informe de cada visita.'
            )}
          </p>
        </section>

        {equipos.length === 0 && sueltas.length > 0 ? null : equipos.length === 0 ? (
          <p className="rounded-2xl border border-slate-200 bg-white p-5 text-center text-sm text-slate-500">Todavía no hay equipos cargados.</p>
        ) : (
          grupos.map(([dir, lista]) => (
            <section key={dir || '-'} className="space-y-2">
              {grupos.length > 1 && <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">{dir || 'Sin dirección'}</h2>}
              <ul className="space-y-2">
                {lista.map((e) => (
                  <Equipo key={e.id} token={token} e={e} visitas={visitas} abierto={abierto === e.id} onAbrir={() => setAbierto((x) => (x === e.id ? null : e.id))} />
                ))}
              </ul>
            </section>
          ))
        )}

        {sueltas.length > 0 && (
          <section className="space-y-2">
            {equipos.length > 0 && <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">Otros mantenimientos</h2>}
            <ul className="space-y-2">
              {sueltas.map((v) => {
                const a = alertasDe(v);
                return (
                  <li key={v.turno_id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 text-sm">
                        <b className="text-slate-900">{fecha(v.inicio)} · {v.nombre}</b>
                        <span className="block text-xs text-slate-500">
                          {[`${v.resumen?.completos ?? 0} de ${v.resumen?.total ?? 0} controles`, v.fotos ? `${v.fotos} foto${v.fotos === 1 ? '' : 's'}` : '', v.firma_nombre ? `Firmó ${v.firma_nombre}` : ''].filter(Boolean).join(' · ')}
                        </span>
                      </div>
                      <BotonInforme token={token} visita={v}>Informe PDF</BotonInforme>
                    </div>
                    {a.length > 0 && <p className="mt-1.5 text-xs font-semibold text-red-700">A atender: {a.join(' · ')}</p>}
                    {v.observaciones && <p className="mt-1 text-xs text-slate-600">{v.observaciones}</p>}
                    <FotosVisita token={token} visita={v} />
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {MOSTRAR_OTROS_SERVICIOS && (
          <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="font-extrabold text-slate-900">¿Necesitás otro servicio?</p>
            <p className="mt-1 text-sm text-slate-600">Electricistas, sanitarios, cerrajeros y más, con visita a precio fijo.</p>
            <a href="/match/nueva?origen=portal" className="mt-3 inline-block rounded-xl bg-[#0b1730] px-4 py-2 text-sm font-bold text-white">
              Pedilo en {marca.nombre}
            </a>
          </section>
        )}

        <footer className="pb-6 pt-2 text-center text-[11px] text-slate-400">
          Link privado de {cliente.nombre}: no lo compartas fuera de tu empresa. · Con la tecnología de {marca.nombre}
        </footer>
      </main>
    </div>
  );
}
