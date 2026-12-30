// Guarda la configuración del informe automático. Las contraseñas se cifran acá y nunca vuelven al navegador.
import { clienteUsuario, hayServicio, supabaseAdmin } from '@/lib/servidor';
import { PARA_WHATSAPP, cifrarClave, paraSmtp } from '@/lib/informeServidor';
import { esUuid } from '@/lib/portal';

export const dynamic = 'force-dynamic';
const responder = (datos, status = 200) => Response.json(datos, { status, headers: { 'Cache-Control': 'no-store, max-age=0' } });

export async function POST(request) {
  if (!hayServicio()) return responder({ error: 'El servidor todavía no está configurado.' }, 503);
  const { usuario, db } = await clienteUsuario(request);
  if (!usuario) return responder({ error: 'Tenés que iniciar sesión.' }, 401);
  const { cuenta, config, clave_smtp, clave_whatsapp } = (await request.json().catch(() => null)) || {};
  if (!esUuid(cuenta) || !config || typeof config !== 'object') return responder({ error: 'Datos no válidos.' }, 400);

  // el permiso lo decide la base con la sesión de quien pide
  const { data: antes, error: noVa } = await db.rpc('informe_config_ver', { p_cuenta: cuenta });
  if (noVa) return responder({ error: noVa.code === 'PGRST202' ? 'Falta correr en Supabase el archivo 43_informe_automatico.sql.' : noVa.message }, 400);

  const para = paraSmtp({ smtp_host: String(config.smtp_host || '').trim().toLowerCase(), smtp_usuario: String(config.smtp_usuario || '').trim() });
  const cambios = {};
  // las contraseñas de aplicación de Google se muestran con espacios
  const smtp = String(clave_smtp || '').trim();
  if (smtp) cambios.smtp = cifrarClave(/gmail|google/i.test(config.smtp_host || '') ? smtp.replace(/\s+/g, '') : smtp, para);
  // otra casilla u otro servidor: la contraseña guardada no se reutiliza
  else if (config.correo === 'propio' && antes.con_clave_smtp && antes.config && para !== paraSmtp(antes.config)) cambios.smtp = null;
  const wa = String(clave_whatsapp || '').trim();
  if (wa) cambios.whatsapp = cifrarClave(wa, PARA_WHATSAPP);
  if (smtp.length > 300 || wa.length > 300) return responder({ error: 'La clave es demasiado larga.' }, 400);
  if (Object.keys(cambios).length) {
    const { error } = await supabaseAdmin().from('informe_claves').upsert({ cuenta_id: cuenta, ...cambios, actualizado_en: new Date().toISOString() }, { onConflict: 'cuenta_id' });
    if (error) return responder({ error: 'No se pudo guardar la clave. Probá de nuevo.' }, 500);
  }
  const { data, error } = await db.rpc('informe_config_guardar', { p_cuenta: cuenta, p: config });
  if (error) return responder({ error: [error.message, error.hint].filter(Boolean).join(' ') }, 400);
  return responder(data);
}
