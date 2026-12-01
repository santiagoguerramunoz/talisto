'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from '@/components/Icon';
import Logo from '@/components/Logo';
import { supabase } from '@/lib/supabase';
import { mensajeError } from '@/lib/util';

const ZONA = 'America/Montevideo';
const fecha = (iso) => (iso ? new Date(iso).toLocaleDateString('es-UY', { day: 'numeric', month: 'short', year: 'numeric', timeZone: ZONA }) : '');

function estadoTexto(c) {
  if (!c.vigente) return 'No activo';
  if (c.origen === 'regalo') return c.vence_en ? `Regalo hasta el ${fecha(c.vence_en)}` : 'Regalo sin vencimiento';
  return c.mp_estado === 'authorized' ? `Mercado Pago · renueva el ${fecha(c.mp_proximo_cobro)}` : `Pago hasta el ${fecha(c.vence_en)}`;
}

export default function AdminCorreo() {
  const router = useRouter();
  const [listo, setListo] = useState(false);
  const [lista, setLista] = useState(null);
  const [cuentas, setCuentas] = useState([]);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [busca, setBusca] = useState('');
  const [regalo, setRegalo] = useState({ cuenta: '', hasta: '', nota: '' });
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('correo_ordenes_admin');
    if (err) {
      setError(err.code === 'PGRST202' || err.code === '42883' ? 'Falta activar el correo de órdenes: corré el SQL 32 en Supabase.' : mensajeError(err));
      return;
    }
    setLista(data || []);
  }, []);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) return router.replace('/login?volver=/admin/correo');
      const { data: p } = await supabase.from('perfiles').select('es_admin, rol').eq('id', data.session.user.id).maybeSingle();
      if (!p?.es_admin) return router.replace(p?.rol === 'profesional' ? '/panel' : '/inicio');
      setListo(true);
      cargar();
      const { data: pros } = await supabase.from('profesionales').select('id, nombre_publico').order('nombre_publico');
      setCuentas(pros || []);
    })();
  }, [router, cargar]);

  const opciones = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return cuentas.filter((c) => !t || String(c.nombre_publico || '').toLowerCase().includes(t)).slice(0, 50);
  }, [cuentas, busca]);

  async function regalar(cuenta, quitar = false) {
    setError('');
    setAviso('');
    setOcupado(true);
    const { error: err } = await supabase.rpc('correo_ordenes_regalar', {
      p_cuenta: cuenta,
      p_hasta: !quitar && regalo.hasta ? new Date(`${regalo.hasta}T23:59:59-03:00`).toISOString() : null,
      p_quitar: quitar,
      p_nota: quitar ? null : regalo.nota,
    });
    setOcupado(false);
    if (err) return setError(mensajeError(err));
    setAviso(quitar ? 'Regalo quitado.' : 'Correo de órdenes regalado.');
    setRegalo({ cuenta: '', hasta: '', nota: '' });
    cargar();
  }

  if (!listo) return <div className="grid min-h-dvh place-items-center text-tinta-400">Cargando…</div>;
  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-12">
      <header className="flex items-center gap-3 py-2">
        <Link href="/admin" className="rounded-full p-1.5 text-tinta-300 hover:bg-navy-800" aria-label="Volver a Administración"><Icon name="izq" /></Link>
        <Logo />
      </header>
      <h1 className="mt-4 flex items-center gap-2 text-2xl font-extrabold"><Icon name="mail" className="h-6 w-6 text-menta-400" /> Correo de órdenes</h1>
      <p className="mt-2 text-sm text-tinta-300">
        El precio y el tope de mails por mes se cambian en Administración → Planes Pro y Business. Para que lleguen los mails tienen que estar cargadas en
        Vercel <code>RESEND_API_KEY</code> y <code>RESEND_WEBHOOK_SECRET</code>.
      </p>

      {error && <p className="mt-4 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      {aviso && <p className="mt-4 rounded-xl bg-menta-500/10 p-3 text-sm text-menta-300">{aviso}</p>}

      <section className="tarjeta mt-4 space-y-3 p-4">
        <h2 className="font-bold">Regalar a una cuenta</h2>
        <input className="campo" placeholder="Buscar cuenta…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <select className="campo" value={regalo.cuenta} onChange={(e) => setRegalo({ ...regalo, cuenta: e.target.value })}>
          <option value="">Elegí la cuenta</option>
          {opciones.map((c) => (
            <option key={c.id} value={c.id}>{c.nombre_publico || 'Sin nombre'}</option>
          ))}
        </select>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="etiqueta" htmlFor="r-hasta">Hasta (vacío = sin vencimiento)</label>
            <input id="r-hasta" type="date" className="campo" value={regalo.hasta} onChange={(e) => setRegalo({ ...regalo, hasta: e.target.value })} />
          </div>
          <div>
            <label className="etiqueta" htmlFor="r-nota">Nota</label>
            <input id="r-nota" className="campo" maxLength={200} value={regalo.nota} onChange={(e) => setRegalo({ ...regalo, nota: e.target.value })} />
          </div>
        </div>
        <button type="button" className="btn btn-menta w-full" disabled={!regalo.cuenta || ocupado} onClick={() => regalar(regalo.cuenta)}>
          Regalar correo de órdenes
        </button>
      </section>

      <section className="mt-6 space-y-2">
        <h2 className="titulo-seccion">Cuentas con correo de órdenes</h2>
        {lista === null ? (
          !error && <p className="text-tinta-400">Cargando…</p>
        ) : lista.length === 0 ? (
          <p className="tarjeta p-4 text-sm text-tinta-400">Ninguna cuenta lo configuró todavía.</p>
        ) : (
          lista.map((c) => (
            <div key={c.cuenta_id} className="tarjeta flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span className="min-w-0">
                <b className="block">{c.nombre}</b>
                <span className="block break-all text-xs text-menta-300">{c.alias}</span>
                <span className="block text-xs text-tinta-400">
                  {estadoTexto(c)} · {c.usados_mes} mails y {c.tickets_mes} tickets este mes{c.nota ? ` · ${c.nota}` : ''}
                </span>
              </span>
              {c.origen === 'regalo' && (
                <button type="button" className="chip" disabled={ocupado} onClick={() => regalar(c.cuenta_id, true)}>Quitar regalo</button>
              )}
            </div>
          ))
        )}
      </section>
    </main>
  );
}
