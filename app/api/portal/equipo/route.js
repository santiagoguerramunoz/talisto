// Etiqueta escaneada en el celular de un cliente que ya abrió su link: ¿es uno de sus equipos?
import { hayServicio, supabaseAdmin } from '@/lib/servidor';
import { esQr, esToken } from '@/lib/portal';

export const dynamic = 'force-dynamic';

const sinCache = { 'Cache-Control': 'no-store, max-age=0' };

export async function GET(request) {
  const q = new URL(request.url).searchParams;
  const token = q.get('t');
  const qr = q.get('qr');
  if (!esToken(token) || !esQr(qr) || !hayServicio()) return Response.json({ id: null }, { headers: sinCache });
  const { data } = await supabaseAdmin().rpc('portal_equipo_qr', { p_token: token, p_qr: qr });
  return Response.json({ id: data || null }, { headers: sinCache });
}
