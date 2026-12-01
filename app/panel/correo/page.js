'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { usePanel } from '@/components/PanelContext';
import { useMarca } from '@/components/MarcaContexto';
import { supabase } from '@/lib/supabase';
import { cargarClientes } from '@/lib/clientes';
import { mensajeError, monto } from '@/lib/util';

const ZONA = 'America/Montevideo';
const ESTADOS = {
  leyendo: ['Leyendo…', 'bg-sky-500/15 text-sky-300'],
  cargado: ['Cargado', 'bg-menta-500/15 text-menta-300'],
  sin_ordenes: ['Sin órdenes', 'bg-navy-800 text-tinta-300'],
  rechazado: ['No se cargó', 'bg-amber-400/15 text-amber-200'],
  error: ['No se pudo leer', 'bg-red-500/15 text-red-300'],
};

const fecha = (iso) => (iso ? new Date(iso).toLocaleDateString('es-UY', { day: 'numeric', month: 'short', year: 'numeric', timeZone: ZONA }) : '');
const fechaHora = (iso) =>
  iso ? new Date(iso).toLocaleString('es-UY', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: ZONA }) : '';

async function api(method, body) {
  const { data } = await supabase.auth.getSession();
  const r = await fetch('/api/correo/suscripcion', {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(datos.error || 'No se pudo completar. Intentá de nuevo.');
  return datos;
}

function textoEstado(d, marca) {
  if (!d.vigente) return { activo: false, texto: 'No está activo: lo que llegue a esta dirección no se carga.' };
  if (d.origen === 'regalo') return { activo: true, texto: d.vence_en ? `Activo · regalo de ${marca} hasta el ${fecha(d.vence_en)}` : `Activo · regalo de ${marca}` };
  if (d.mp_estado === 'authorized' && d.mp_proximo_cobro) return { activo: true, texto: `Activo · se renueva el ${fecha(d.mp_proximo_cobro)}` };
  return { activo: true, texto: `Activo hasta el ${fecha(d.vence_en)}` };
}

function CorreoOrdenes() {
  const router = useRouter();
  const params = useSearchParams();
  const { profesional, user } = usePanel();
  const marcaApp = useMarca();
  const [datos, setDatos] = useState(null);
  const [faltaSql, setFaltaSql] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null);
  const [aviso, setAviso] = useState({});
  const [ocupado, setOcupado] = useState('');
  const [mpDisponible, setMpDisponible] = useState(null);
  const [emailMp, setEmailMp] = useState(user?.email || '');
  const [copiado, setCopiado] = useState(false);
  const [empresas, setEmpresas] = useState([]);
  const [remitentes, setRemitentes] = useState({});
  const [avisoRemitentes, setAvisoRemitentes] = useState({});

  const cargar = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('correo_ordenes_mio', { p_cuenta: profesional.id });
    if (err) {
      if (err.code === 'PGRST202' || err.code === '42883') setFaltaSql(true);
      else setError(mensajeError(err));
      return null;
    }
    setDatos(data);
    setForm((f) => f || { alias: data.alias, solo_conocidos: !!data.solo_conocidos, empresa_defecto: data.empresa_defecto || '' });
    return data;
  }, [profesional.id]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    cargarClientes(profesional.id, 'email, correo_remitentes').then(({ data }) => {
      const lista = (data || []).filter((c) => c.es_empresa);
      setEmpresas(lista);
      setRemitentes(Object.fromEntries(lista.map((c) => [c.id, (c.correo_remitentes || []).join(', ')])));
    });
  }, [profesional.id]);

  useEffect(() => {
    fetch('/api/correo/suscripcion', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setMpDisponible(!!d.disponible))
      .catch(() => setMpDisponible(false));
  }, []);

  // Volviendo de Mercado Pago: confirmar el pago
  useEffect(() => {
    if (params.get('mp') !== 'volver') return;
    const id = params.get('preapproval_id');
    (async () => {
      if (id) await api('PUT', { preapproval_id: id }).catch(() => {});
      const d = await cargar();
      setAviso(d?.vigente ? { ok: '¡Listo! El correo de órdenes quedó activo.' } : { ok: 'Si ya pagaste, en unos minutos queda activo.' });
      router.replace('/panel/correo');
    })();
  }, [params, cargar, router]);

  if (faltaSql) {
    return (
      <Marco router={router}>
        <p className="tarjeta p-4 text-sm text-amber-200">Falta activar el correo de órdenes: corré el SQL 32 en Supabase.</p>
      </Marco>
    );
  }
  if (!datos || !form) {
    return (
      <Marco router={router}>
        {error ? <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p> : <p className="py-6 text-center text-tinta-400">Cargando…</p>}
      </Marco>
    );
  }

  const direccion = `${datos.alias}@${datos.dominio}`;
  const estado = textoEstado(datos, marcaApp.nombre);
  const aliasCambiado = form.alias.trim().toLowerCase() !== datos.alias;

  async function copiar() {
    try {
      await navigator.clipboard.writeText(direccion);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      window.prompt('Copiá la dirección:', direccion);
    }
  }

  async function guardar() {
    setAviso({});
    setOcupado('guardar');
    const { data, error: err } = await supabase.rpc('correo_ordenes_guardar', {
      p_cuenta: profesional.id,
      p_alias: form.alias.trim().toLowerCase(),
      p_solo_conocidos: form.solo_conocidos,
      p_empresa_defecto: form.empresa_defecto || null,
    });
    setOcupado('');
    if (err) {
      setAviso({ error: mensajeError(err) });
      return null;
    }
    setDatos(data);
    setForm({ alias: data.alias, solo_conocidos: !!data.solo_conocidos, empresa_defecto: data.empresa_defecto || '' });
    setAviso({ ok: 'Guardado.' });
    return data;
  }

  async function activar() {
    setAviso({});
    if (!datos.creado || aliasCambiado) {
      const d = await guardar();
      if (!d) return;
    }
    setOcupado('activar');
    try {
      const { url } = await api('POST', { email: emailMp.trim() });
      window.location.href = url;
    } catch (e) {
      setOcupado('');
      setAviso({ error: e.message });
    }
  }

  async function cancelar() {
    if (!window.confirm(`¿Cancelar la suscripción del correo de órdenes? Sigue activo hasta el ${fecha(datos.vence_en)}.`)) return;
    setOcupado('cancelar');
    try {
      await api('DELETE');
      await cargar();
      setAviso({ ok: 'Suscripción cancelada.' });
    } catch (e) {
      setAviso({ error: e.message });
    }
    setOcupado('');
  }

  async function guardarRemitentes(id) {
    setAvisoRemitentes({});
    const lista = String(remitentes[id] || '')
      .split(/[\s,;]+/)
      .map((r) => r.trim())
      .filter(Boolean);
    const { data, error: err } = await supabase.rpc('correo_remitentes_guardar', { p_cliente: id, p_remitentes: lista });
    if (err) return setAvisoRemitentes({ [id]: { error: mensajeError(err) } });
    setRemitentes((r) => ({ ...r, [id]: (data || []).join(', ') }));
    setAvisoRemitentes({ [id]: { ok: (data || []).length ? 'Guardado.' : 'Guardado (sin remitentes).' } });
  }

  return (
    <Marco router={router}>
      <p className="text-sm text-tinta-300">
        Tus clientes B2B mandan la orden de trabajo (un PDF, una foto o el texto del mail) a tu dirección y la IA la carga sola como
        ticket <b className="text-tinta-100">pendiente</b> en Trabajos B2B. Te llega un aviso. Lo que no se pueda leer queda vacío para que lo completes.
      </p>

      {/* La dirección */}
      <section className="tarjeta space-y-3 p-4">
        <p className="etiqueta">Tu dirección para recibir órdenes</p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 break-all text-lg font-extrabold text-menta-300">{direccion}</span>
          <button type="button" className="chip" onClick={copiar}>{copiado ? 'Copiada' : 'Copiar'}</button>
        </div>
        <p className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold ${estado.activo ? 'bg-menta-500/15 text-menta-300' : 'bg-amber-400/15 text-amber-200'}`}>
          <span className={`h-2 w-2 rounded-full ${estado.activo ? 'bg-menta-400' : 'bg-amber-300'}`} />
          {estado.texto}
        </p>
        {datos.vigente && (
          <p className="text-xs text-tinta-400">
            Este mes: {datos.usados_mes} de {datos.tope_mes} mails. También podés reenviar vos los mails de tus clientes a esta dirección.
          </p>
        )}
        {!datos.creado && <p className="text-xs text-tinta-400">Esta es la dirección sugerida: la podés cambiar abajo antes de activarlo.</p>}
      </section>

      {aviso.error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{aviso.error}</p>}
      {aviso.ok && <p className="rounded-xl bg-menta-500/10 p-3 text-sm text-menta-300">{aviso.ok}</p>}

      {/* Contratar o cancelar */}
      {!datos.vigente && (
        <section className="tarjeta space-y-3 p-4">
          <h2 className="font-bold">Activar el correo de órdenes</h2>
          <p className="text-sm text-tinta-300">
            <b className="text-tinta-100">{monto(datos.precio, datos.moneda)} por mes</b>, aparte de tu plan (sirve en Free, Pro y Business). Se cobra
            con Mercado Pago y lo cancelás cuando quieras.
          </p>
          {!datos.es_dueno ? (
            <p className="text-sm text-tinta-400">Lo activa la cuenta principal de la empresa.</p>
          ) : mpDisponible === false ? (
            <p className="text-sm text-amber-200">El cobro con Mercado Pago todavía no está habilitado. Escribinos para activarlo.</p>
          ) : (
            <>
              <div>
                <label className="etiqueta" htmlFor="c-mp">Email de tu cuenta de Mercado Pago</label>
                <input id="c-mp" type="email" className="campo" value={emailMp} onChange={(e) => setEmailMp(e.target.value)} placeholder="tu@email.com" />
              </div>
              <button type="button" className="btn btn-menta w-full" disabled={!!ocupado || mpDisponible === null} onClick={activar}>
                {ocupado === 'activar' ? 'Abriendo Mercado Pago…' : `Activar por ${monto(datos.precio, datos.moneda)} / mes`}
              </button>
            </>
          )}
        </section>
      )}
      {datos.vigente && datos.es_dueno && datos.origen === 'mercadopago' && datos.mp_estado === 'authorized' && (
        <button type="button" className="text-sm text-tinta-400 underline" disabled={!!ocupado} onClick={cancelar}>
          {ocupado === 'cancelar' ? 'Cancelando…' : 'Cancelar la suscripción'}
        </button>
      )}

      {/* Opciones */}
      {datos.es_dueno && (
        <section className="tarjeta space-y-3 p-4">
          <h2 className="font-bold">Opciones</h2>
          <div>
            <label className="etiqueta" htmlFor="c-alias">Dirección</label>
            <div className="flex items-center gap-2">
              <input id="c-alias" className="campo" value={form.alias} maxLength={40} autoCapitalize="none" autoCorrect="off" spellCheck={false}
                onChange={(e) => setForm({ ...form, alias: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} />
              <span className="shrink-0 text-sm text-tinta-400">@{datos.dominio}</span>
            </div>
            {datos.creado && aliasCambiado && (
              <p className="mt-1 text-xs text-amber-200">Si la cambiás, avisales a tus clientes: lo que manden a la dirección anterior ya no se carga.</p>
            )}
          </div>
          <div>
            <label className="etiqueta" htmlFor="c-def">Cliente B2B por defecto</label>
            <select id="c-def" className="campo" value={form.empresa_defecto} onChange={(e) => setForm({ ...form, empresa_defecto: e.target.value })}>
              <option value="">{empresas.length === 1 ? `${empresas[0].nombre} (el único)` : 'Ninguno'}</option>
              {empresas.map((e) => (
                <option key={e.id} value={e.id}>{e.nombre}</option>
              ))}
            </select>
            <p className="mt-1 text-xs text-tinta-400">Para las órdenes que no se sabe de qué cliente son (ni por quién la manda ni por lo que dice).</p>
          </div>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5" checked={form.solo_conocidos} onChange={(e) => setForm({ ...form, solo_conocidos: e.target.checked })} />
            <span>
              <b className="block">Solo remitentes conocidos</b>
              <span className="text-tinta-400">Se cargan solo los mails que mandan tus clientes B2B (su email o los remitentes de abajo). Lo demás queda rechazado y te avisamos.</span>
            </span>
          </label>
          <button type="button" className="btn btn-sec w-full" disabled={!!ocupado} onClick={guardar}>
            {ocupado === 'guardar' ? 'Guardando…' : 'Guardar'}
          </button>
        </section>
      )}

      {/* Remitentes */}
      <section className="space-y-2">
        <h2 className="titulo-seccion">Quién manda las órdenes</h2>
        <p className="text-sm text-tinta-400">
          Con esto la app sabe de qué cliente es cada orden. Poné los mails desde donde la mandan, o el dominio entero (por ejemplo <b>@gamma.com.uy</b>). Si no,
          se usa el nombre que lee la IA.
        </p>
        {empresas.length === 0 ? (
          <p className="tarjeta p-4 text-sm text-tinta-400">
            Todavía no tenés clientes B2B. Cargalos en <Link href="/panel/clientes" className="text-menta-300 underline">Clientes</Link>.
          </p>
        ) : (
          empresas.map((e) => (
            <div key={e.id} className="tarjeta space-y-2 p-3">
              <p className="font-semibold">
                {e.nombre}
                {e.email && <span className="ml-2 text-xs font-normal text-tinta-400">{e.email} ya cuenta</span>}
              </p>
              <div className="flex gap-2">
                <input className="campo" value={remitentes[e.id] || ''} placeholder="ordenes@empresa.com.uy, @empresa.com.uy" autoCapitalize="none" spellCheck={false}
                  onChange={(ev) => setRemitentes((r) => ({ ...r, [e.id]: ev.target.value }))} />
                <button type="button" className="btn btn-sec shrink-0" onClick={() => guardarRemitentes(e.id)}>Guardar</button>
              </div>
              {avisoRemitentes[e.id]?.error && <p className="text-xs text-red-300">{avisoRemitentes[e.id].error}</p>}
              {avisoRemitentes[e.id]?.ok && <p className="text-xs text-menta-300">{avisoRemitentes[e.id].ok}</p>}
            </div>
          ))
        )}
      </section>

      {/* Mails recibidos */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="titulo-seccion">Mails recibidos</h2>
          <button type="button" className="chip" onClick={cargar}>Actualizar</button>
        </div>
        {(datos.mails || []).length === 0 ? (
          <p className="tarjeta p-4 text-sm text-tinta-400">Todavía no llegó ningún mail.</p>
        ) : (
          <ul className="space-y-2">
            {datos.mails.map((m) => {
              const [etiqueta, clase] = ESTADOS[m.estado] || ESTADOS.error;
              return (
                <li key={m.id} className="tarjeta p-3 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <b className="block truncate">{m.asunto || '(sin asunto)'}</b>
                      <span className="block truncate text-xs text-tinta-400">{m.de || 'sin remitente'} · {fechaHora(m.creado_en)}</span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${clase}`}>{etiqueta}</span>
                  </div>
                  {(m.tickets > 0 || m.detalle) && (
                    <p className="mt-1 text-xs text-tinta-300">
                      {m.tickets > 0 && (
                        <Link href="/panel/ordenes" className="text-menta-300 underline">
                          {m.tickets === 1 ? '1 ticket pendiente' : `${m.tickets} tickets pendientes`}
                        </Link>
                      )}
                      {m.tickets > 0 && m.detalle ? ' · ' : ''}
                      {m.detalle}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </Marco>
  );
}

function Marco({ router, children }) {
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-navy-800 bg-navy-950/95 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => router.back()} className="rounded-full p-1.5 text-tinta-300 hover:bg-navy-800" aria-label="Volver">
            <Icon name="izq" />
          </button>
          <h1 className="flex flex-1 items-center gap-2 text-2xl font-extrabold">
            <Icon name="mail" className="h-6 w-6 text-menta-400" /> Correo de órdenes
          </h1>
        </div>
      </header>
      <div className="mx-auto max-w-2xl space-y-4 px-4 pt-4 pb-24">{children}</div>
    </>
  );
}

export default function Pagina() {
  return (
    <Suspense fallback={<div className="py-10 text-center text-tinta-400">Cargando…</div>}>
      <CorreoOrdenes />
    </Suspense>
  );
}
