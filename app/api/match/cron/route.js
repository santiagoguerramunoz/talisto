// TaListo! Match: vence reservas sin pagar, confirma las visitas que el cliente no respondió y manda los avisos pendientes
// (al celular y por WhatsApp). La llama Supabase cada minuto (pg_cron, SQL 27) con la llave que guarda en la base,
// y Vercel una vez por día con CRON_SECRET. Sin una de esas dos claves no hace nada (SQL 40).
import { hayServicio, llamadaInterna, origenDe, pushSistema, supabaseAdmin } from '@/lib/servidor';
import { enviarPendientes } from '@/lib/whatsappServidor';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  if (!hayServicio()) return Response.json({ ok: false, motivo: 'sin configurar' }, { status: 503 });
  const { ok, motivo } = await llamadaInterna(request);
  if (!ok) return Response.json({ ok: false, ...(motivo ? { motivo } : {}) }, { status: 401 });
  const { data, error } = await supabaseAdmin().rpc('match_procesar_vencidos');
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
  const push = await pushSistema().catch(() => 0);
  const whatsapp = await enviarPendientes(origenDe(request)).catch(() => 0);
  return Response.json({ ok: true, ...data, push, whatsapp });
}
