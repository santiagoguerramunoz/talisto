'use client';

import { useCallback, useEffect, useState } from 'react';
import Icon from './Icon';
import { supabase } from '@/lib/supabase';
import { mensajeError, telefonoInternacional } from '@/lib/util';

const VACIA = {
  activo: false, al_cliente: true, a_la_empresa: true, al_dueno: true, roles: null, emails: '', telefonos: '', correo: 'taok', responder_a: '', casilla: 'gmail',
  smtp_host: '', smtp_puerto: 465, smtp_usuario: '', smtp_de: '', whatsapp: false, wa_numero: '', wa_plantilla: 'informe_mantenimiento', wa_idioma: 'es', mensaje: '',
};
// Casillas comunes: solo hay que poner el mail y la contraseña
const CASILLAS = {
  gmail: { texto: 'Gmail o Google', host: 'smtp.gmail.com', puerto: 465 },
  zoho: { texto: 'Zoho', host: 'smtp.zoho.com', puerto: 465 },
  otra: { texto: 'Mail del dominio (otra)' },
};
export const PLANTILLA_WA = 'Hola {{1}}. Ya está listo el informe del mantenimiento de {{2}} realizado el {{3}}. Va adjunto en PDF.';

const partir = (t) => String(t || '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
const tel = (t) => {
  const s = String(t || '').trim();
  if (!s) return '';
  return `+${s.startsWith('+') ? s.replace(/\D/g, '') : telefonoInternacional(s)}`;
};
const faltaSql = (e) => e?.code === 'PGRST202' || e?.code === '42883';

async function llamar(ruta, cuerpo) {
  const { data } = await supabase.auth.getSession();
  try {
    const r = await fetch(`/api/informes/${ruta}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
      body: JSON.stringify(cuerpo),
    });
    const d = await r.json().catch(() => ({}));
    return r.ok ? d : { error: d.error || 'No se pudo completar. Probá de nuevo.' };
  } catch {
    return { error: 'No hay conexión con el servidor. Revisá tu internet.' };
  }
}

function Tilde({ checked, onChange, titulo, detalle }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-navy-850 p-3">
      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-menta-500" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0 text-sm">
        <b className="block">{titulo}</b>
        {detalle && <span className="block text-xs text-tinta-400">{detalle}</span>}
      </span>
    </label>
  );
}

/** Programados > Informes: a quién y por dónde sale solo el informe al cerrar el ticket (SQL 43) */
export default function EnvioInformes({ cuenta }) {
  const [f, setF] = useState(null);
  const [info, setInfo] = useState(null);
  const [claveSmtp, setClaveSmtp] = useState('');
  const [claveWa, setClaveWa] = useState('');
  const [estado, setEstado] = useState({});
  const [ocupado, setOcupado] = useState('');
  const [cambios, setCambios] = useState(false);

  const tomar = useCallback((d) => {
    const c = d.config || {};
    const casilla = Object.keys(CASILLAS).find((k) => CASILLAS[k].host && CASILLAS[k].host === c.smtp_host) || (c.smtp_host ? 'otra' : 'gmail');
    setInfo(d);
    setF({
      ...VACIA,
      ...Object.fromEntries(Object.entries(c).filter(([k, v]) => k in VACIA && v !== null)),
      // la primera vez: Gerencia y Administración
      roles: c.roles || d.roles.filter((r) => /gerencia|administraci/i.test(r.nombre)).map((r) => r.id),
      emails: (c.emails || []).join('\n'), telefonos: (c.telefonos || []).join('\n'), casilla,
      responder_a: c.cuenta_id ? c.responder_a || '' : d.negocio?.email || '',
    });
    setCambios(false);
  }, []);

  useEffect(() => {
    supabase.rpc('informe_config_ver', { p_cuenta: cuenta }).then(({ data, error }) => {
      if (error) return setEstado({ error: faltaSql(error) ? 'Falta activar el envío automático: corré en Supabase el archivo 43_informe_automatico.sql.' : mensajeError(error) });
      tomar(data);
    });
  }, [cuenta, tomar]);

  if (!f) return <p className={`text-sm ${estado.error ? 'rounded-xl bg-red-500/10 p-3 text-red-300' : 'text-tinta-400'}`}>{estado.error || 'Cargando…'}</p>;

  const set = (c) => {
    setF((x) => ({ ...x, ...c }));
    setCambios(true);
    setEstado({});
  };
  const propio = f.correo === 'propio';

  async function guardar() {
    setEstado({});
    setOcupado('guardar');
    const caja = CASILLAS[f.casilla];
    const config = {
      ...f,
      emails: partir(f.emails), telefonos: String(f.telefonos).split(/[\n,;]+/).map(tel).filter(Boolean), wa_numero: tel(f.wa_numero),
      smtp_host: propio ? caja.host || f.smtp_host : f.smtp_host, smtp_puerto: propio ? caja.puerto || Number(f.smtp_puerto) : Number(f.smtp_puerto) || 465,
      smtp_usuario: f.smtp_usuario || f.smtp_de,
    };
    if (propio && f.casilla !== 'otra') config.smtp_usuario = f.smtp_de;
    const d = await llamar('config', { cuenta, config, clave_smtp: propio ? claveSmtp : '', clave_whatsapp: f.whatsapp ? claveWa : '' });
    setOcupado('');
    if (d.error) return setEstado({ error: d.error });
    setClaveSmtp('');
    setClaveWa('');
    tomar(d);
    setEstado({ ok: d.config.activo ? 'Guardado. Desde ahora el informe sale solo al cerrar cada mantenimiento.' : 'Guardado. El envío automático está apagado.' });
  }

  async function probar(canal) {
    setEstado({});
    setOcupado(canal);
    const d = await llamar('probar', { cuenta, canal });
    setOcupado('');
    setEstado(d.error ? { error: d.error } : { ok: `Prueba enviada a ${d.destino}.${canal === 'correo' ? ' Si no la ves, revisá el correo no deseado.' : ''}` });
  }

  return (
    <div className="space-y-4">
      <Tilde
        checked={f.activo}
        onChange={(activo) => set({ activo })}
        titulo="Mandar el informe solo al cerrar el ticket"
        detalle="Sale en un par de minutos, desde la empresa. El operario no tiene que mandar nada."
      />

      <section className="tarjeta space-y-3 p-4">
        <h2 className="font-bold">A quién le llega</h2>
        <Tilde checked={f.al_cliente} onChange={(al_cliente) => set({ al_cliente })} titulo="Al cliente" detalle="Al mail y al celular cargados en su ficha." />
        <Tilde checked={f.a_la_empresa} onChange={(a_la_empresa) => set({ a_la_empresa })} titulo="A la empresa" detalle="Administración, gerencia y quien elijas." />
        {f.a_la_empresa && (
          <div className="space-y-3 border-l-2 border-navy-700 pl-3">
            <div className="flex flex-wrap gap-2">
              <button type="button" className={`chip ${f.al_dueno ? 'chip-activo' : ''}`} aria-pressed={f.al_dueno} onClick={() => set({ al_dueno: !f.al_dueno })}>
                {f.al_dueno && <Icon name="check" className="h-3.5 w-3.5" />} Cuenta principal
              </button>
              {info.roles.map((r) => {
                const si = f.roles.includes(r.id);
                return (
                  <button key={r.id} type="button" className={`chip ${si ? 'chip-activo' : ''}`} aria-pressed={si} onClick={() => set({ roles: si ? f.roles.filter((x) => x !== r.id) : [...f.roles, r.id] })}>
                    {si && <Icon name="check" className="h-3.5 w-3.5" />} {r.nombre} ({r.personas})
                  </button>
                );
              })}
            </div>
            {!cambios && info.personas.length > 0 && <p className="text-xs text-tinta-400">Hoy le llega a: {info.personas.map((p) => p.email).join(', ')}</p>}
            {info.roles.some((r) => f.roles.includes(r.id) && r.sin_mail > 0) && (
              <p className="text-xs text-amber-300">Hay cuentas creadas con usuario, que no tienen mail. Agregá el mail de esas personas acá abajo.</p>
            )}
            <div>
              <label className="etiqueta" htmlFor="ei-mails">Otros mails de la empresa (opcional)</label>
              <textarea id="ei-mails" rows={2} className="campo" value={f.emails} onChange={(e) => set({ emails: e.target.value })} placeholder="administracion@tuempresa.com" autoCapitalize="none" />
              <p className="mt-1 text-xs text-tinta-400">Uno por renglón.</p>
            </div>
            {f.whatsapp && (
              <div>
                <label className="etiqueta" htmlFor="ei-tels">Celulares de la empresa que lo reciben por WhatsApp</label>
                <textarea id="ei-tels" rows={2} className="campo" value={f.telefonos} onChange={(e) => set({ telefonos: e.target.value })} placeholder="099 123 456" />
                <p className="mt-1 text-xs text-tinta-400">Uno por renglón. Al primero le llegan las pruebas.</p>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="tarjeta space-y-3 p-4">
        <h2 className="flex items-center gap-2 font-bold"><Icon name="mail" className="h-5 w-5" /> Por mail</h2>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-navy-850 p-1 text-xs font-bold">
          {[['taok', 'Con TaOK!'], ['propio', 'Con nuestro mail'], ['no', 'No mandar']].map(([v, t]) => (
            <button key={v} type="button" aria-pressed={f.correo === v} onClick={() => set({ correo: v })} className={`rounded-lg px-1 py-2 ${f.correo === v ? 'bg-navy-700 text-tinta-100' : 'text-tinta-400'}`}>{t}</button>
          ))}
        </div>
        {f.correo === 'taok' && (
          <div>
            <p className="mb-3 text-sm text-tinta-300">Lo más simple: no hay que configurar nada. Sale a nombre de <b>{info.negocio?.nombre || 'tu empresa'}</b> y, si el cliente responde, le llega a este mail:</p>
            <label className="etiqueta" htmlFor="ei-resp">Mail para las respuestas</label>
            <input id="ei-resp" type="email" className="campo" value={f.responder_a} onChange={(e) => set({ responder_a: e.target.value })} placeholder="contacto@tuempresa.com" />
          </div>
        )}
        {propio && (
          <div className="space-y-3">
            <div>
              <label className="etiqueta" htmlFor="ei-caja">Dónde está el mail</label>
              <select id="ei-caja" className="campo" value={f.casilla} onChange={(e) => set({ casilla: e.target.value })}>
                {Object.entries(CASILLAS).map(([k, c]) => <option key={k} value={k}>{c.texto}</option>)}
              </select>
            </div>
            <div>
              <label className="etiqueta" htmlFor="ei-de">Mail de la empresa</label>
              <input id="ei-de" type="email" className="campo" value={f.smtp_de} onChange={(e) => set({ smtp_de: e.target.value })} placeholder="informes@tuempresa.com" autoComplete="off" />
            </div>
            {f.casilla === 'otra' && (
              <>
                <div className="grid grid-cols-[1fr_6rem] gap-2">
                  <div>
                    <label className="etiqueta" htmlFor="ei-host">Servidor de salida (SMTP)</label>
                    <input id="ei-host" className="campo" value={f.smtp_host} onChange={(e) => set({ smtp_host: e.target.value })} placeholder="mail.tuempresa.com" autoCapitalize="none" />
                  </div>
                  <div>
                    <label className="etiqueta" htmlFor="ei-puerto">Puerto</label>
                    <select id="ei-puerto" className="campo" value={f.smtp_puerto} onChange={(e) => set({ smtp_puerto: Number(e.target.value) })}>
                      <option value={465}>465</option>
                      <option value={587}>587</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="etiqueta" htmlFor="ei-user">Usuario (si no es el mail)</label>
                  <input id="ei-user" className="campo" value={f.smtp_usuario} onChange={(e) => set({ smtp_usuario: e.target.value })} autoCapitalize="none" autoComplete="off" />
                </div>
              </>
            )}
            <div>
              <label className="etiqueta" htmlFor="ei-clave">{f.casilla === 'otra' ? 'Contraseña del mail' : 'Contraseña de aplicación'}</label>
              <input id="ei-clave" type="password" className="campo" value={claveSmtp} onChange={(e) => (setClaveSmtp(e.target.value), setCambios(true))} placeholder={info.con_clave_smtp ? 'Guardada. Escribila solo para cambiarla' : ''} autoComplete="new-password" />
              <p className="mt-1 text-xs text-tinta-400">
                {f.casilla === 'gmail' ? (
                  <>No es la contraseña de siempre: se crea en <a className="font-semibold text-menta-300 underline" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">myaccount.google.com/apppasswords</a> con la verificación en 2 pasos activada. </>
                ) : f.casilla === 'zoho' ? 'Se crea en Zoho: Mi cuenta → Seguridad → Contraseñas de aplicaciones. ' : 'Los datos te los da quien te vendió el dominio o el hosting. '}
                Se guarda cifrada y no se vuelve a mostrar.
              </p>
            </div>
            <p className="rounded-xl bg-navy-850 p-3 text-xs text-tinta-300">Outlook y Hotmail no permiten mandar así desde otras apps. Si usan uno, elegí <b>Con TaOK!</b> y poné ese mail para las respuestas.</p>
          </div>
        )}
        {f.correo !== 'no' && (
          <>
            <div>
              <label className="etiqueta" htmlFor="ei-msj">Mensaje para el cliente (opcional)</label>
              <textarea id="ei-msj" rows={2} maxLength={1000} className="campo" value={f.mensaje} onChange={(e) => set({ mensaje: e.target.value })} placeholder="Te mandamos el informe del mantenimiento. Va adjunto en PDF." />
            </div>
            <button type="button" className="btn btn-sec w-full" disabled={!!ocupado || cambios || !info.config} onClick={() => probar('correo')}>
              {ocupado === 'correo' ? 'Enviando…' : 'Mandarme un mail de prueba'}
            </button>
          </>
        )}
      </section>

      <section className="tarjeta space-y-3 p-4">
        <h2 className="flex items-center gap-2 font-bold"><Icon name="whatsapp" className="h-5 w-5" /> Por WhatsApp</h2>
        <Tilde checked={f.whatsapp} onChange={(whatsapp) => set({ whatsapp })} titulo="Mandarlo desde el WhatsApp de la empresa" detalle="Con el número de la empresa conectado en YCloud. Meta cobra cada mensaje a la empresa." />
        {f.whatsapp && (
          <div className="space-y-3">
            <ol className="list-decimal space-y-1.5 rounded-xl bg-navy-850 p-3 pl-8 text-xs text-tinta-300">
              <li>Creá la cuenta de la empresa en <a className="font-semibold text-menta-300 underline" href="https://www.ycloud.com" target="_blank" rel="noreferrer">ycloud.com</a> y conectá su número de WhatsApp Business. Puede seguir en el celular.</li>
              <li>En YCloud creá una plantilla de tipo <b>Utilidad</b>, idioma español, con el nombre <b>{f.wa_plantilla}</b>, encabezado de <b>documento</b> y este texto:
                <span className="mt-1 block select-all rounded-lg bg-navy-900 p-2 text-tinta-100">{PLANTILLA_WA}</span></li>
              <li>Esperá a que Meta la apruebe.</li>
              <li>Copiá la clave desde Developers → API Keys y pegala acá.</li>
            </ol>
            <div>
              <label className="etiqueta" htmlFor="ei-wa">Número de WhatsApp de la empresa</label>
              <input id="ei-wa" type="tel" className="campo" value={f.wa_numero} onChange={(e) => set({ wa_numero: e.target.value })} placeholder="099 123 456" />
            </div>
            <div>
              <label className="etiqueta" htmlFor="ei-wakey">Clave de YCloud (API Key)</label>
              <input id="ei-wakey" type="password" className="campo" value={claveWa} onChange={(e) => (setClaveWa(e.target.value), setCambios(true))} placeholder={info.con_clave_whatsapp ? 'Guardada. Escribila solo para cambiarla' : ''} autoComplete="new-password" />
            </div>
            <div className="grid grid-cols-[1fr_6rem] gap-2">
              <div>
                <label className="etiqueta" htmlFor="ei-pla">Nombre de la plantilla</label>
                <input id="ei-pla" className="campo" value={f.wa_plantilla} onChange={(e) => set({ wa_plantilla: e.target.value.trim() })} autoCapitalize="none" />
              </div>
              <div>
                <label className="etiqueta" htmlFor="ei-idi">Idioma</label>
                <input id="ei-idi" className="campo" value={f.wa_idioma} onChange={(e) => set({ wa_idioma: e.target.value.trim() })} autoCapitalize="none" />
              </div>
            </div>
            <button type="button" className="btn btn-sec w-full" disabled={!!ocupado || cambios || !info.config?.whatsapp} onClick={() => probar('whatsapp')}>
              {ocupado === 'whatsapp' ? 'Enviando…' : 'Mandar un WhatsApp de prueba'}
            </button>
          </div>
        )}
      </section>

      {cambios && info.config && <p className="text-center text-xs text-tinta-400">Guardá los cambios antes de probar.</p>}
      {estado.error && <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{estado.error}</p>}
      {estado.ok && <p role="status" className="rounded-xl bg-menta-500/10 p-3 text-sm text-menta-300">{estado.ok}</p>}
      <button type="button" className="btn btn-menta w-full py-3 font-extrabold" onClick={guardar} disabled={!!ocupado}>{ocupado === 'guardar' ? 'Guardando…' : 'Guardar'}</button>
    </div>
  );
}

const TEXTO = { enviado: ['Enviado', 'text-menta-300'], pendiente: ['Saliendo…', 'text-amber-300'], error: ['No salió', 'text-red-300'] };

/** En la planilla de un ticket cerrado (coordinación): a quién le llegó el informe y el botón para reenviarlo */
export function EnviosDelTicket({ turnoId }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const cargar = useCallback(() => supabase.rpc('informe_envios_de', { p_turno: turnoId }).then(({ data }) => setD(data || null)), [turnoId]);
  const saliendo = !!d?.envios?.some((e) => e.estado === 'pendiente' && !e.error);
  useEffect(() => {
    cargar();
  }, [cargar]);
  useEffect(() => {
    if (!saliendo) return undefined;
    const t = setInterval(cargar, 15000);
    return () => clearInterval(t);
  }, [saliendo, cargar]);
  if (!d || (!d.activo && !d.envios.length)) return null;

  async function reenviar() {
    if (!window.confirm(d.envios.length ? '¿Mandar el informe de nuevo a todos los que figuran?' : '¿Mandar el informe ahora?')) return;
    setError('');
    setOcupado(true);
    const { data, error: err } = await supabase.rpc('informe_reenviar', { p_turno: turnoId });
    setOcupado(false);
    if (err) return setError(mensajeError(err));
    setD(data);
  }

  return (
    <div className="rounded-xl bg-navy-850 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold">Envío del informe</p>
        {d.activo && (
          <button type="button" className="text-xs font-bold text-menta-300 disabled:opacity-50" onClick={reenviar} disabled={ocupado || saliendo}>
            {ocupado ? 'Mandando…' : d.envios.length ? 'Reenviar' : 'Mandar ahora'}
          </button>
        )}
      </div>
      {d.envios.length === 0 ? (
        <p className="mt-1 text-xs text-tinta-400">Este informe no se mandó de forma automática.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {d.envios.map((e) => (
            <li key={e.id} className="flex items-start gap-2 text-xs">
              <Icon name={e.canal === 'correo' ? 'mail' : 'whatsapp'} className="mt-0.5 h-4 w-4 shrink-0 text-tinta-400" />
              <span className="min-w-0 flex-1">
                <span className="block break-words">{e.para === 'cliente' ? 'Cliente' : 'Empresa'}{e.destino ? ` · ${e.destino}` : ''}</span>
                {e.error && <span className="block text-tinta-400">{e.error}</span>}
              </span>
              <b className={`shrink-0 ${TEXTO[e.estado]?.[1]}`}>
                {e.estado === 'pendiente' && e.error ? 'Reintentando' : TEXTO[e.estado]?.[0]}
                {e.enviado_en ? ` ${new Date(e.enviado_en).toLocaleString('es-UY', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}
              </b>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
    </div>
  );
}
