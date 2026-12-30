// Fotos de una visita para el cliente que entra con su link privado (las del equipo que está mirando y las generales).
// La base controla que el ticket sea de ese cliente y esté finalizado; los links de las fotos duran una hora.
import { hayServicio, supabaseAdmin } from '@/lib/servidor';
import { esToken, esUuid } from '@/lib/portal';

export const dynamic = 'force-dynamic';

const BUCKET_PREVENTIVOS = 'preventivos'; // el mismo de lib/informePreventivo.js
const responder = (datos, status = 200) => Response.json(datos, { status, headers: { 'Cache-Control': 'no-store, max-age=0', 'Referrer-Policy': 'no-referrer' } });

export async function GET(request) {
  const q = new URL(request.url).searchParams;
  const token = q.get('t');
  const turno = q.get('turno');
  const registro = q.get('reg');
  if (!esToken(token) || !esUuid(turno) || (registro && !esUuid(registro))) return responder({ error: 'Pedido no válido.' }, 400);
  if (!hayServicio()) return responder({ error: 'El servidor todavía no está configurado.' }, 503);

  const db = supabaseAdmin();
  const { data, error } = await db.rpc('portal_informe', { p_token: token, p_turno: turno, p_registro: null });
  if (error) return responder({ error: 'No pudimos cargar las fotos.' }, 500);
  if (!data?.inf) return responder({ error: 'Estas fotos no están disponibles.' }, 404);

  const fotos = (data.inf.fotos || []).filter((f) => f.ruta && (!registro || !f.registro || f.registro === registro));
  const titulos = {};
  (data.inf.items || []).forEach((it) => (titulos[`|${it.id}`] = it.titulo));
  (data.inf.equipos || []).forEach((e) => (e.items || []).forEach((it) => (titulos[`${e.id || e.registro_id}|${it.id}`] = it.titulo)));
  const urls = {};
  if (fotos.length) {
    const { data: firmadas } = await db.storage.from(BUCKET_PREVENTIVOS).createSignedUrls(fotos.map((f) => f.ruta), 3600);
    (firmadas || []).forEach((x) => {
      if (x?.signedUrl && x.path) urls[x.path] = x.signedUrl;
    });
  }
  return responder({
    fotos: fotos.filter((f) => urls[f.ruta]).map((f) => ({
      id: f.id, url: urls[f.ruta], en: f.en || null, texto: [f.item ? titulos[`${f.registro || ''}|${f.item}`] : '', f.nota].filter(Boolean).join(' · '),
    })),
  });
}
