'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import Logo from '@/components/Logo';
import Icon from '@/components/Icon';
import Modal from '@/components/Modal';
import ClavesAvisos from '@/components/ClavesAvisos';
import { NOMBRE_PLAN } from '@/lib/planes';
import { supabase } from '@/lib/supabase';
import { mensajeError, monto } from '@/lib/util';
import { useMarca } from '@/components/MarcaContexto';

export default function Admin() {
  const marcaApp = useMarca();
  const router = useRouter();
  const [perfil, setPerfil] = useState(null);
  const [config, setConfig] = useState(null);
  const [form, setForm] = useState(null);
  const [profesionales, setProfesionales] = useState([]);
  const [busqueda, setBusqueda] = useState('');
  const [estado, setEstado] = useState({});
  const [guardando, setGuardando] = useState(false);
  const [planes, setPlanes] = useState(null); // null = falta el SQL 05
  const [editarPlan, setEditarPlan] = useState(null);
  const [empresas, setEmpresas] = useState({});

  const cargarProfesionales = useCallback(async () => {
    // El email viene de perfiles. Se indica la relación exacta: hay más de un camino entre las dos tablas
    // (por ejemplo, las ubicaciones del equipo) y sin la indicación la consulta falla.
    const campos = 'id, nombre_publico, verificado, activo, departamentos, creado_en';
    let { data, error } = await supabase
      .from('profesionales')
      .select(`${campos}, perfiles!profesionales_id_fkey(email, telefono)`)
      .order('creado_en', { ascending: false });
    if (error) {
      // Plan B: los dos datos por separado y se juntan acá
      const r = await supabase.from('profesionales').select(campos).order('creado_en', { ascending: false });
      if (r.error) {
        setEstado({ error: `No se pudo cargar la lista de profesionales: ${mensajeError(r.error)}` });
        data = [];
      } else {
        const ids = (r.data || []).map((x) => x.id);
        const { data: pe } = ids.length ? await supabase.from('perfiles').select('id, email, telefono').in('id', ids) : { data: [] };
        const porId = Object.fromEntries((pe || []).map((x) => [x.id, x]));
        data = (r.data || []).map((x) => ({ ...x, perfiles: porId[x.id] || null }));
      }
    }
    setProfesionales(data || []);
    const { data: pl, error: errPlanes } = await supabase.from('planes').select('*');
    setPlanes(errPlanes ? null : Object.fromEntries((pl || []).map((p) => [p.usuario_id, p])));
    const { data: em } = await supabase.from('empresas').select('id, nombre, dueno_id, miembros(count)');
    setEmpresas(Object.fromEntries((em || []).map((e) => [e.dueno_id, { nombre: e.nombre, cuentas: e.miembros?.[0]?.count ?? 0 }])));
  }, []);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) return router.replace('/login');
      const { data: p } = await supabase.from('perfiles').select('*').eq('id', data.session.user.id).maybeSingle();
      if (!p?.es_admin) return router.replace(p?.rol === 'profesional' ? '/panel' : '/inicio');
      setPerfil(p);
      const { data: c } = await supabase.from('configuracion').select('*').eq('id', 1).maybeSingle();
      setConfig(c);
      setForm({
        precio_visita: c?.precio_visita ?? 1500,
        comision_visita: c?.comision_visita ?? 200,
        duracion_visita_min: c?.duracion_visita_min ?? 60,
        ...(c && 'precio_pro' in c
          ? {
              precio_pro: c.precio_pro,
              precio_business: c.precio_business,
              free_exportaciones_mes: c.free_exportaciones_mes,
              free_empresas_b2b: c.free_empresas_b2b,
              business_cuentas_defecto: c.business_cuentas_defecto,
            }
          : {}),
        ...(c && 'ia_lecturas_pro' in c ? { ia_lecturas_pro: c.ia_lecturas_pro, ia_lecturas_business: c.ia_lecturas_business } : {}),
        ...(c && 'pro_colaboradores_defecto' in c ? { pro_colaboradores_defecto: c.pro_colaboradores_defecto } : {}),
        ...(c && 'correo_ordenes_precio' in c ? { correo_ordenes_precio: c.correo_ordenes_precio, correo_ordenes_tope_mes: c.correo_ordenes_tope_mes } : {}),
        ...(c && 'contacto_email' in c ? { contacto_email: c.contacto_email || '', legal_responsable: c.legal_responsable || '' } : {}),
      });
      cargarProfesionales();
    })();
  }, [router, cargarProfesionales]);

  async function guardarConfig() {
    setEstado({});
    setGuardando(true);
    const { data, error } = await supabase
      .from('configuracion')
      .update({
        ...('precio_pro' in form
          ? {
              precio_pro: Math.max(0, Number(form.precio_pro) || 0),
              precio_business: Math.max(0, Number(form.precio_business) || 0),
              free_exportaciones_mes: Math.max(0, Math.round(Number(form.free_exportaciones_mes) || 0)),
              free_empresas_b2b: Math.max(0, Math.round(Number(form.free_empresas_b2b) || 0)),
              business_cuentas_defecto: Math.max(1, Math.round(Number(form.business_cuentas_defecto) || 1)),
            }
          : {}),
        ...('ia_lecturas_pro' in form
          ? {
              ia_lecturas_pro: Math.max(0, Math.round(Number(form.ia_lecturas_pro) || 0)),
              ia_lecturas_business: Math.max(0, Math.round(Number(form.ia_lecturas_business) || 0)),
            }
          : {}),
        ...('pro_colaboradores_defecto' in form ? { pro_colaboradores_defecto: Math.max(0, Math.round(Number(form.pro_colaboradores_defecto) || 0)) } : {}),
        ...('correo_ordenes_precio' in form
          ? {
              correo_ordenes_precio: Math.max(0, Number(form.correo_ordenes_precio) || 0),
              correo_ordenes_tope_mes: Math.max(0, Math.round(Number(form.correo_ordenes_tope_mes) || 0)),
            }
          : {}),
        ...('contacto_email' in form
          ? { contacto_email: form.contacto_email.trim() || null, legal_responsable: form.legal_responsable.trim() || null }
          : {}),
      })
      .eq('id', 1)
      .select()
      .maybeSingle();
    setGuardando(false);
    if (error) return setEstado({ error: mensajeError(error) });
    if (!data) return setEstado({ error: 'No se guardó: revisá que tu usuario tenga permisos de admin.' });
    setConfig(data);
    setEstado({ ok: 'Precios y límites guardados.' });
  }

  async function alternar(pro, campo) {
    const { error } = await supabase.from('profesionales').update({ [campo]: !pro[campo] }).eq('id', pro.id);
    if (error) return window.alert(mensajeError(error));
    setProfesionales((lista) => lista.map((p) => (p.id === pro.id ? { ...p, [campo]: !p[campo] } : p)));
  }

  if (!perfil || !form) return <div className="grid min-h-dvh place-items-center text-tinta-400">Cargando…</div>;

  const q = busqueda.trim().toLowerCase();
  const filtrados = q
    ? profesionales.filter((p) => p.nombre_publico.toLowerCase().includes(q) || (p.perfiles?.email || '').toLowerCase().includes(q))
    : profesionales;
  const pendientes = profesionales.filter((p) => !p.verificado).length;

  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-12">
      <header className="flex items-center justify-between py-2">
        <Logo />
        <div className="flex items-center gap-2">
          {perfil.rol === 'profesional' && <Link href="/panel" className="chip">Mi agenda</Link>}
          <button onClick={async () => { await supabase.auth.signOut(); router.replace('/'); }} className="rounded-full p-2 text-tinta-400 hover:text-tinta-100" aria-label="Cerrar sesión">
            <Icon name="salir" />
          </button>
        </div>
      </header>

      <h1 className="mt-6 flex items-center gap-2 text-2xl font-extrabold"><Icon name="escudo" className="h-6 w-6 text-menta-400" /> Administración</h1>

      <section className="mt-6">
        <h2 className="titulo-seccion mb-2">{marcaApp.nombre} Match</h2>
        <Link href="/admin/match" className="tarjeta flex items-center gap-3 p-4 hover:border-navy-600">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-menta-500/15 text-menta-300"><Icon name="match" /></span>
          <span className="min-w-0 flex-1">
            <b className="block">Configuración comercial, operaciones y liquidaciones</b>
            <span className="text-sm text-tinta-300">
              Visita técnica {monto(config?.precio_visita)}
              {config?.visita_neto_profesional !== undefined ? ` · el profesional recibe ${monto(config.visita_neto_profesional)}` : ''}
              {config?.trabajo_comision_pct !== undefined ? ` · comisión por trabajo ${Number(config.trabajo_comision_pct).toLocaleString('es-UY')} %` : ''}
            </span>
          </span>
          <Icon name="der" className="h-5 w-5 text-tinta-400" />
        </Link>
        <Link href="/admin/whatsapp" className="tarjeta mt-2 flex items-center gap-3 p-4 hover:border-navy-600">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#25d366]/15 text-[#25d366]"><Icon name="whatsapp" /></span>
          <span className="min-w-0 flex-1">
            <b className="block">Pedidos por WhatsApp</b>
            <span className="text-sm text-tinta-300">Preguntas del bot por rubro, probar el bot, conversaciones y conexión con Meta</span>
          </span>
          <Icon name="der" className="h-5 w-5 text-tinta-400" />
        </Link>
        <Link href="/admin/paises" className="tarjeta mt-2 flex items-center gap-3 p-4 hover:border-navy-600">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-navy-800 text-menta-400"><Icon name="mapa" /></span>
          <span className="min-w-0 flex-1">
            <b className="block">Países y localidades</b>
            <span className="text-sm text-tinta-300">Países de Latinoamérica, moneda y precios de cada uno, localidades nuevas para revisar y cuentas por zona</span>
          </span>
          <Icon name="der" className="h-5 w-5 text-tinta-400" />
        </Link>
        <Link href="/admin/correo" className="tarjeta mt-2 flex items-center gap-3 p-4 hover:border-navy-600">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-navy-800 text-menta-400"><Icon name="mail" /></span>
          <span className="min-w-0 flex-1">
            <b className="block">Correo de órdenes con IA</b>
            <span className="text-sm text-tinta-300">Cuentas que lo tienen, mails del mes y regalarlo a una cuenta</span>
          </span>
          <Icon name="der" className="h-5 w-5 text-tinta-400" />
        </Link>
      </section>

      <section className="mt-8">
        <h2 className="titulo-seccion mb-2">Planes Pro y Business</h2>
        {'precio_pro' in form ? (
          <div className="tarjeta space-y-4 p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="etiqueta" htmlFor="a-pro">Pro por mes (UYU)</label>
                <input id="a-pro" type="number" min="0" className="campo" value={form.precio_pro} onChange={(e) => setForm({ ...form, precio_pro: e.target.value })} />
              </div>
              <div>
                <label className="etiqueta" htmlFor="a-bus">Business por mes (UYU)</label>
                <input id="a-bus" type="number" min="0" className="campo" value={form.precio_business} onChange={(e) => setForm({ ...form, precio_business: e.target.value })} />
              </div>
              <div>
                <label className="etiqueta" htmlFor="a-exp">Free: planillas Excel por mes</label>
                <input id="a-exp" type="number" min="0" className="campo" value={form.free_exportaciones_mes} onChange={(e) => setForm({ ...form, free_exportaciones_mes: e.target.value })} />
              </div>
              <div>
                <label className="etiqueta" htmlFor="a-b2b">Free: clientes B2B con trabajos</label>
                <input id="a-b2b" type="number" min="0" className="campo" value={form.free_empresas_b2b} onChange={(e) => setForm({ ...form, free_empresas_b2b: e.target.value })} />
              </div>
              {'pro_colaboradores_defecto' in form && (
                <div>
                  <label className="etiqueta" htmlFor="a-cpro">Pro: colaboradores del equipo (por defecto)</label>
                  <input id="a-cpro" type="number" min="0" className="campo" value={form.pro_colaboradores_defecto} onChange={(e) => setForm({ ...form, pro_colaboradores_defecto: e.target.value })} />
                </div>
              )}
              {'contacto_email' in form && (
                <>
                  <div>
                    <label className="etiqueta" htmlFor="a-legal">Responsable (términos y privacidad)</label>
                    <input id="a-legal" className="campo" value={form.legal_responsable} maxLength={160} placeholder="Nombre o razón social" onChange={(e) => setForm({ ...form, legal_responsable: e.target.value })} />
                  </div>
                  <div>
                    <label className="etiqueta" htmlFor="a-mail">Correo de contacto (se muestra en términos y privacidad)</label>
                    <input id="a-mail" type="email" className="campo" value={form.contacto_email} placeholder="contacto@…" onChange={(e) => setForm({ ...form, contacto_email: e.target.value })} />
                  </div>
                </>
              )}
              <div>
                <label className="etiqueta" htmlFor="a-cta">Business: colaboradores del equipo (por defecto)</label>
                <input id="a-cta" type="number" min="1" className="campo" value={form.business_cuentas_defecto} onChange={(e) => setForm({ ...form, business_cuentas_defecto: e.target.value })} />
              </div>
              {'ia_lecturas_pro' in form && (
                <>
                  <div>
                    <label className="etiqueta" htmlFor="a-iap">Pro: comprobantes leídos con IA por mes</label>
                    <input id="a-iap" type="number" min="0" className="campo" value={form.ia_lecturas_pro} onChange={(e) => setForm({ ...form, ia_lecturas_pro: e.target.value })} />
                  </div>
                  <div>
                    <label className="etiqueta" htmlFor="a-iab">Business: comprobantes leídos con IA por mes</label>
                    <input id="a-iab" type="number" min="0" className="campo" value={form.ia_lecturas_business} onChange={(e) => setForm({ ...form, ia_lecturas_business: e.target.value })} />
                  </div>
                </>
              )}
              {'correo_ordenes_precio' in form && (
                <>
                  <div>
                    <label className="etiqueta" htmlFor="a-cop">Correo de órdenes: precio por mes (aparte del plan)</label>
                    <input id="a-cop" type="number" min="0" className="campo" value={form.correo_ordenes_precio} onChange={(e) => setForm({ ...form, correo_ordenes_precio: e.target.value })} />
                  </div>
                  <div>
                    <label className="etiqueta" htmlFor="a-cot">Correo de órdenes: mails por mes por cuenta</label>
                    <input id="a-cot" type="number" min="0" className="campo" value={form.correo_ordenes_tope_mes} onChange={(e) => setForm({ ...form, correo_ordenes_tope_mes: e.target.value })} />
                  </div>
                </>
              )}
            </div>
            <p className="text-xs text-tinta-500">Con precio 0 el plan no se ofrece por Mercado Pago (igual lo podés regalar).</p>
            {estado.error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{estado.error}</p>}
            {estado.ok && <p className="rounded-xl bg-menta-500/10 p-3 text-sm text-menta-300">{estado.ok}</p>}
            <button className="btn btn-menta w-full sm:w-auto" onClick={guardarConfig} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar precios y límites'}</button>
          </div>
        ) : (
          <p className="tarjeta p-4 text-sm text-amber-200">Falta correr en Supabase el archivo <b>05_planes.sql</b> para manejar los planes.</p>
        )}
      </section>

      <section className="mt-8">
        <h2 className="titulo-seccion mb-2">Avisos</h2>
        <ClavesAvisos />
      </section>

      <section className="mt-8">
        <h2 className="titulo-seccion mb-2">Proveedores de {marcaApp.nombre}</h2>
        <Link href="/panel/finanzas/compras?ver=proveedores" className="tarjeta flex items-center gap-3 p-4 hover:bg-navy-850">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-marca-naranja/15 text-marca-naranja">
            <Icon name="caja" />
          </span>
          <span className="min-w-0 flex-1">
            <b className="block">Marketplace de proveedores</b>
            <span className="text-xs text-tinta-400">Sumá proveedores con su lista (Excel, link o API) para todas las cuentas Pro y Business, sin comisión.</span>
          </span>
          <Icon name="der" className="h-4 w-4 text-tinta-500" />
        </Link>
      </section>

      <section className="mt-8">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="titulo-seccion">Profesionales ({profesionales.length})</h2>
          {pendientes > 0 && <span className="rounded-full bg-amber-400/15 px-2.5 py-1 text-xs font-semibold text-amber-300">{pendientes} sin verificar</span>}
        </div>
        <input className="campo mb-3" placeholder="Buscar por nombre o email" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        <ul className="space-y-2">
          {filtrados.map((p) => (
            <li key={p.id} className="tarjeta p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-bold">{p.nombre_publico || '(sin nombre)'}</p>
                  <p className="truncate text-xs text-tinta-400">
                    {p.perfiles?.email}
                    {p.perfiles?.telefono ? ` · ${p.perfiles.telefono}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-tinta-500">
                    {p.departamentos?.length ? p.departamentos.join(', ') : 'Sin zona cargada'} · desde {new Date(p.creado_en).toLocaleDateString('es-UY')}
                  </p>
                  {planes && <PlanChip plan={planes[p.id]} empresa={empresas[p.id]} cuentasDefecto={form.business_cuentas_defecto} proDefecto={form.pro_colaboradores_defecto} />}
                </div>
                <div className="flex shrink-0 flex-col gap-1.5">
                  <button onClick={() => alternar(p, 'verificado')} className={`chip ${p.verificado ? 'chip-activo' : ''}`}>
                    {p.verificado ? <><Icon name="check" className="h-3.5 w-3.5" /> Verificado</> : 'Verificar'}
                  </button>
                  <button onClick={() => alternar(p, 'activo')} className={`chip ${p.activo ? '' : 'border-red-400/50 text-red-300'}`}>
                    {p.activo ? 'Suspender' : 'Reactivar'}
                  </button>
                  {planes && (
                    <button onClick={() => setEditarPlan(p)} className="chip">
                      <Icon name="estrella" className="h-3.5 w-3.5" /> Plan
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
          {filtrados.length === 0 && <p className="tarjeta p-4 text-sm text-tinta-400">No hay profesionales.</p>}
        </ul>
      </section>

      {editarPlan && (
        <RegalarPlan
          pro={editarPlan}
          actual={planes?.[editarPlan.id]}
          cuentasDefecto={form.business_cuentas_defecto}
          proDefecto={form.pro_colaboradores_defecto}
          onCerrar={() => setEditarPlan(null)}
          onGuardado={(fila, cerrar = true) => {
            setPlanes((m) => ({ ...m, [fila.usuario_id]: fila }));
            if (cerrar) setEditarPlan(null);
          }}
        />
      )}
    </main>
  );
}

const vigente = (p) => p && p.plan !== 'free' && (!p.vence_en || new Date(p.vence_en) > new Date());

function PlanChip({ plan, empresa, cuentasDefecto, proDefecto }) {
  const cual = vigente(plan) ? plan.plan : 'free';
  const vence = plan?.vence_en && vigente(plan) ? new Date(plan.vence_en).toLocaleDateString('es-UY') : null;
  const origen = cual === 'free' ? '' : plan.origen === 'regalo' ? 'regalo' : 'Mercado Pago';
  return (
    <p className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 text-xs">
      <span className={`rounded-full px-2 py-0.5 font-bold ${cual === 'free' ? 'bg-navy-800 text-tinta-300' : 'bg-marca-naranja/15 text-marca-naranja'}`}>{NOMBRE_PLAN[cual]}</span>
      {origen && <span className="text-tinta-400">{origen}{vence ? ` · hasta ${vence}` : ' · sin vencimiento'}</span>}
      {cual !== 'free' && !empresa && (cual === 'business' || proDefecto !== undefined) && (
        <span className="text-tinta-400">· hasta {plan.max_cuentas ?? (cual === 'business' ? cuentasDefecto : proDefecto)} colaboradores{plan.max_cuentas != null ? ' (especial)' : ''}</span>
      )}
      {empresa && (
        <span className="text-tinta-300">
          · {empresa.nombre}: {empresa.cuentas} de {plan?.max_cuentas ?? (cual === 'business' ? cuentasDefecto : cual === 'pro' ? proDefecto ?? 0 : 0)} colaboradores
          {plan?.max_cuentas != null ? ' (especial)' : ''}
        </span>
      )}
      {plan?.mp_estado && plan.origen !== 'mercadopago' && <span className="text-tinta-500">· MP {plan.mp_estado}</span>}
    </p>
  );
}

// El admin regala Pro o Business (sin vencimiento o hasta una fecha) o lo quita
function RegalarPlan({ pro, actual, cuentasDefecto, proDefecto, onCerrar, onGuardado }) {
  const [form, setForm] = useState(() => ({
    plan: vigente(actual) ? actual.plan : 'pro',
    hasta: actual?.vence_en && actual.origen === 'regalo' ? actual.vence_en.slice(0, 10) : '',
    max_cuentas: actual?.max_cuentas ?? '',
    nota: actual?.nota || '',
  }));
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const mpVigente = actual?.mp_estado === 'authorized' && actual?.mp_plan;

  async function guardar(quitar = false) {
    setError('');
    let fila;
    if (quitar || form.plan === 'free') {
      // Sin regalo: si paga con Mercado Pago vuelve a ese plan, si no a Free
      fila = mpVigente
        ? { plan: actual.mp_plan, origen: 'mercadopago', vence_en: actual.mp_proximo_cobro ? new Date(new Date(actual.mp_proximo_cobro).getTime() + 3 * 864e5).toISOString() : null }
        : { plan: 'free', origen: 'free', vence_en: null };
    } else {
      if (form.hasta && new Date(`${form.hasta}T23:59:59`) <= new Date()) return setError('La fecha tiene que ser futura.');
      fila = {
        plan: form.plan,
        origen: 'regalo',
        vence_en: form.hasta ? new Date(`${form.hasta}T23:59:59-03:00`).toISOString() : null,
      };
    }
    fila.nota = form.nota.trim() || null;
    setGuardando(true);
    const { data, error: err } = await supabase.from('planes').upsert({ usuario_id: pro.id, ...fila }, { onConflict: 'usuario_id' }).select().maybeSingle();
    setGuardando(false);
    if (err) return setError(mensajeError(err));
    onGuardado(data);
  }

  // Cupo especial de colaboradores: se guarda solo, sin tocar el plan ni cómo lo paga
  const [cupoOk, setCupoOk] = useState('');
  async function guardarCupo() {
    setError('');
    setCupoOk('');
    const max = form.max_cuentas === '' ? null : Math.max(1, Math.round(Number(form.max_cuentas)));
    setGuardando(true);
    const { data, error: err } = actual
      ? await supabase.from('planes').update({ max_cuentas: max }).eq('usuario_id', pro.id).select().maybeSingle()
      : await supabase.from('planes').insert({ usuario_id: pro.id, max_cuentas: max }).select().maybeSingle();
    setGuardando(false);
    if (err) return setError(mensajeError(err));
    if (!data) return setError('No se guardó: revisá que tu usuario tenga permisos de admin.');
    setCupoOk(max === null ? 'Vuelve al cupo de su plan.' : `Listo: puede tener hasta ${max} colaboradores.`);
    onGuardado(data, false);
  }
  const cupoPlan = (vigente(actual) ? actual.plan : 'free') === 'business' ? cuentasDefecto : (vigente(actual) ? actual.plan : 'free') === 'pro' ? proDefecto : 0;

  return (
    <Modal abierto onCerrar={onCerrar} titulo={`Plan de ${pro.nombre_publico || pro.perfiles?.email || 'profesional'}`}>
      <div className="space-y-4 p-5">
        <div className="rounded-xl bg-navy-850 p-3">
          <label className="etiqueta" htmlFor="r-cuentas">Colaboradores que puede tener en su equipo</label>
          <div className="flex gap-2">
            <input id="r-cuentas" type="number" min="1" className="campo flex-1" placeholder={`El de su plan${cupoPlan !== undefined ? `: ${cupoPlan}` : ''}`} value={form.max_cuentas} onChange={(e) => setForm({ ...form, max_cuentas: e.target.value })} />
            <button type="button" className="btn btn-sec shrink-0 px-4" onClick={guardarCupo} disabled={guardando}>Guardar</button>
          </div>
          <p className="mt-1.5 text-xs text-tinta-400">Para un caso particular. Vacío = el de su plan (Pro {proDefecto ?? 2}, Business {cuentasDefecto}). No cambia su plan ni cómo lo paga.</p>
          {cupoOk && <p className="mt-1.5 text-xs text-menta-300">{cupoOk}</p>}
        </div>
        <div>
          <p className="etiqueta">Plan</p>
          <div className="grid grid-cols-3 gap-1.5">
            {['free', 'pro', 'business'].map((c) => (
              <button key={c} type="button" onClick={() => setForm({ ...form, plan: c })} className={`chip justify-center ${form.plan === c ? 'chip-activo' : ''}`}>
                {NOMBRE_PLAN[c]}
              </button>
            ))}
          </div>
        </div>
        {form.plan !== 'free' && (
          <>
            <div>
              <label className="etiqueta" htmlFor="r-hasta">Regalo hasta (vacío = sin vencimiento)</label>
              <input id="r-hasta" type="date" className="campo" value={form.hasta} onChange={(e) => setForm({ ...form, hasta: e.target.value })} />
            </div>
          </>
        )}
        <div>
          <label className="etiqueta" htmlFor="r-nota">Nota interna</label>
          <input id="r-nota" className="campo" placeholder="Ej. Promo lanzamiento" value={form.nota} onChange={(e) => setForm({ ...form, nota: e.target.value })} />
        </div>
        {mpVigente && <p className="rounded-xl bg-navy-850 p-3 text-xs text-tinta-300">Tiene una suscripción activa de Mercado Pago ({NOMBRE_PLAN[actual.mp_plan]}). Si quitás el regalo, vuelve a ese plan.</p>}
        {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
        <div className="flex flex-col gap-2 sm:flex-row">
          <button className="btn btn-menta flex-1" onClick={() => guardar(false)} disabled={guardando}>
            {form.plan === 'free' ? 'Dejar en Free' : `Regalar ${NOMBRE_PLAN[form.plan]}`}
          </button>
          {actual?.origen === 'regalo' && form.plan !== 'free' && (
            <button className="btn btn-sec" onClick={() => guardar(true)} disabled={guardando}>Quitar regalo</button>
          )}
        </div>
      </div>
    </Modal>
  );
}
