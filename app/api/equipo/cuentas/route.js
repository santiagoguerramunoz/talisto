import { CLAVE_MINIMA, emailDeUsuario } from '@/lib/cuentasEquipo';
import { clienteUsuario, hayServicio, supabaseAdmin } from '@/lib/servidor';

export const dynamic = 'force-dynamic';

const responder = (datos, status = 200) => Response.json(datos, { status, headers: { 'Cache-Control': 'no-store, max-age=0' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const faltaSql = (e) => e?.code === 'PGRST202' || e?.code === '42883' || e?.code === '42P01';
const deBase = (e) =>
  faltaSql(e)
    ? responder({ error: 'Falta correr en Supabase el archivo 42_cuentas_empleados.sql.' }, 503)
    : responder({ error: [e.message, e.hint].filter(Boolean).join(' ') }, 400);

const claveMal = (c) =>
  typeof c !== 'string' || c.length < CLAVE_MINIMA || c.length > 72 ? `La contraseña tiene que tener al menos ${CLAVE_MINIMA} caracteres.` : '';
const errorDeClave = (e) => (e?.code === 'weak_password' ? 'Esa contraseña es muy fácil de adivinar. Probá con otra.' : '');

async function preparar(request) {
  if (!hayServicio()) return { corte: responder({ error: 'Falta cargar SUPABASE_SERVICE_ROLE_KEY en Vercel.' }, 503) };
  const { usuario, db } = await clienteUsuario(request);
  if (!usuario) return { corte: responder({ error: 'Tenés que iniciar sesión.' }, 401) };
  return { usuario, db, cuerpo: (await request.json().catch(() => null)) || {} };
}

// Crea la cuenta de un empleado: { empresa_id, nombre, usuario, clave, roles }
export async function POST(request) {
  const { corte, usuario, db, cuerpo } = await preparar(request);
  if (corte) return corte;
  const nombre = String(cuerpo.nombre || '').trim().slice(0, 80);
  const alias = String(cuerpo.usuario || '').trim().toLowerCase();
  const roles = Array.isArray(cuerpo.roles) ? [...new Set(cuerpo.roles)] : [];
  if (!nombre) return responder({ error: 'Escribí el nombre del empleado.' }, 400);
  if (!UUID.test(cuerpo.empresa_id || '') || !roles.every((r) => UUID.test(r))) return responder({ error: 'Datos no válidos.' }, 400);
  if (claveMal(cuerpo.clave)) return responder({ error: claveMal(cuerpo.clave) }, 400);

  // Permiso, plan, cupo, usuario libre y roles: lo decide la base con la sesión de quien pide
  const { error: noVa } = await db.rpc('revisar_cuenta_equipo', { p_empresa: cuerpo.empresa_id, p_usuario: alias, p_roles: roles });
  if (noVa) return deBase(noVa);

  const admin = supabaseAdmin();
  const { data, error } = await admin.auth.admin.createUser({
    email: emailDeUsuario(alias),
    password: cuerpo.clave,
    email_confirm: true,
    user_metadata: { rol: 'profesional', nombre },
  });
  if (error || !data?.user) {
    if (error?.code === 'email_exists' || /already/i.test(error?.message || '')) return responder({ error: 'Ese usuario ya está en uso. Probá con otro.' }, 409);
    console.error('[equipo] createUser', error?.status, error?.code);
    return responder({ error: errorDeClave(error) || 'No se pudo crear la cuenta. Probá de nuevo.' }, errorDeClave(error) ? 400 : 502);
  }
  const { data: miembro, error: noSumo } = await admin.rpc('alta_cuenta_equipo', {
    p_empresa: cuerpo.empresa_id, p_usuario_id: data.user.id, p_usuario: alias, p_roles: roles, p_creador: usuario.id,
  });
  if (noSumo) {
    // no queda una cuenta suelta fuera de la empresa
    const { error: quedo } = await admin.auth.admin.deleteUser(data.user.id);
    if (quedo) console.error('[equipo] quedó una cuenta sin empresa', data.user.id);
    return deBase(noSumo);
  }
  return responder({ miembro_id: miembro, usuario: alias });
}

// Contraseña nueva para una cuenta creada por la empresa: { miembro_id, clave }
export async function PATCH(request) {
  const { corte, db, cuerpo } = await preparar(request);
  if (corte) return corte;
  if (!UUID.test(cuerpo.miembro_id || '')) return responder({ error: 'Datos no válidos.' }, 400);
  if (claveMal(cuerpo.clave)) return responder({ error: claveMal(cuerpo.clave) }, 400);
  const { data: id, error } = await db.rpc('cuenta_gestionable', { p_miembro: cuerpo.miembro_id });
  if (error) return deBase(error);
  const { error: noCambio } = await supabaseAdmin().auth.admin.updateUserById(id, { password: cuerpo.clave });
  if (noCambio) {
    console.error('[equipo] updateUserById', noCambio.status, noCambio.code);
    return responder({ error: errorDeClave(noCambio) || 'No se pudo cambiar la contraseña. Probá de nuevo.' }, errorDeClave(noCambio) ? 400 : 502);
  }
  return responder({ ok: true });
}
