// Manda los informes pendientes. La llama la base cada minuto cuando hay algo en la cola (SQL 43), con su llave.
import { after } from 'next/server';
import { hayServicio, llamadaInterna } from '@/lib/servidor';
import { enviarInformes } from '@/lib/informeServidor';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request) {
  if (!hayServicio()) return Response.json({ ok: false }, { status: 503 });
  const { ok } = await llamadaInterna(request);
  if (!ok) return Response.json({ ok: false }, { status: 401 });
  // la base no espera: se contesta enseguida y se manda después
  after(() => enviarInformes().catch((e) => console.error('[informes]', e.message)));
  return Response.json({ ok: true });
}
