// Datos del informe PDF de una visita (o de un equipo) para el cliente que entra con su link privado.
// La base controla que el ticket sea de ese cliente y esté finalizado; acá se firman los links de las fotos.
import { hayServicio, supabaseAdmin } from '@/lib/servidor';
import { esToken, esUuid } from '@/lib/portal';

export const dynamic = 'force-dynamic';

const BUCKET_PREVENTIVOS = 'preventivos'; // el mismo de lib/informePreventivo.js

const sinCache = { 'Cache-Control': 'no-store, max-age=0', 'Referrer-Policy': 'no-referrer' };
const responder = (datos, status = 200) => Response.json(datos, { status, headers: sinCache });

export async function GET(request) {
  const q = new URL(request.url).searchParams;
  const token = q.get('t');
  const turno = q.get('turno');
  const registro = q.get('reg');
  if (!esToken(token) || !esUuid(turno) || (registro && !esUuid(registro))) return responder({ error: 'Pedido no válido.' }, 400);
  if (!hayServicio()) return responder({ error: 'El servidor todavía no está configurado.' }, 503);

  const db = supabaseAdmin();
  const { data, error } = await db.rpc('portal_informe', { p_token: token, p_turno: turno, p_registro: registro || null });
  if (error) return responder({ error: 'No pudimos armar el informe.' }, 500);
  if (!data?.inf) return responder({ error: 'Este informe no está disponible.' }, 404);

  const rutas = [...new Set([...(data.inf.fotos || []).map((f) => f.ruta), data.inf.firma_ruta].filter(Boolean))];
  const urls = {};
  if (rutas.length) {
    const { data: firmadas } = await db.storage.from(BUCKET_PREVENTIVOS).createSignedUrls(rutas, 600);
    (firmadas || []).forEach((x) => {
      if (x?.signedUrl && x.path) urls[x.path] = x.signedUrl;
    });
  }
  return responder({ inf: data.inf, negocio: data.negocio || {}, urls });
}
