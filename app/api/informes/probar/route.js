// Manda un informe de prueba con lo que está guardado. Solo a un mail o número de la propia empresa.
import { clienteUsuario, hayServicio, supabaseAdmin } from '@/lib/servidor';
import { enviarPrueba } from '@/lib/informeServidor';
import { esEmailInterno } from '@/lib/cuentasEquipo';
import { esUuid } from '@/lib/portal';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const responder = (datos, status = 200) => Response.json(datos, { status, headers: { 'Cache-Control': 'no-store, max-age=0' } });

export async function POST(request) {
  if (!hayServicio()) return responder({ error: 'El servidor todavía no está configurado.' }, 503);
  const { usuario, db } = await clienteUsuario(request);
  if (!usuario) return responder({ error: 'Tenés que iniciar sesión.' }, 401);
  const { cuenta, canal } = (await request.json().catch(() => null)) || {};
  if (!esUuid(cuenta) || !['correo', 'whatsapp'].includes(canal)) return responder({ error: 'Datos no válidos.' }, 400);
  const { data, error } = await db.rpc('informe_config_ver', { p_cuenta: cuenta });
  if (error) return responder({ error: error.message }, 400);
  const c = data.config;
  if (!c || (canal === 'correo' ? c.correo === 'no' : !c.whatsapp)) return responder({ error: 'Primero guardá la configuración.' }, 400);
  const destino = canal === 'whatsapp' ? c.telefonos[0] : usuario.email && !esEmailInterno(usuario.email) ? usuario.email : c.emails[0] || c.smtp_de || c.responder_a;
  if (!destino) return responder({ error: canal === 'whatsapp' ? 'Cargá y guardá un número de la empresa para recibir la prueba.' : 'Cargá y guardá un mail de la empresa para recibir la prueba.' }, 400);
  const { data: claves } = await supabaseAdmin().from('informe_claves').select('smtp, whatsapp').eq('cuenta_id', cuenta).maybeSingle();
  try {
    await enviarPrueba({ cuenta, config: c, claves, negocio: data.negocio, canal, destino, nombre: 'Prueba' });
    return responder({ ok: true, destino });
  } catch (e) {
    console.error('[informes] prueba', canal, e.message);
    return responder({ error: e.message }, 400);
  }
}
