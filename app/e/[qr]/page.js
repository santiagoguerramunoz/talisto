// Etiqueta QR de un equipo (SQL 38): cualquiera ve el código y quién lo mantiene; alguien de la empresa
// lo abre en la app y el cliente que ya tiene su link ve el historial de ese equipo.
import { hayServicio, supabaseAdmin } from '@/lib/servidor';
import { esQr } from '@/lib/portal';
import AccionesQr from './AccionesQr';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Equipo en mantenimiento',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

const fecha = (iso) => (iso ? new Date(iso).toLocaleDateString('es-UY', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Montevideo' }) : '');

export default async function EtiquetaEquipo({ params }) {
  const { qr } = await params;
  let e = null;
  if (esQr(qr) && hayServicio()) {
    const { data } = await supabaseAdmin().rpc('equipo_publico', { p_qr: qr });
    e = data || null;
  }
  return (
    <main className="grid min-h-dvh place-items-center bg-slate-50 p-5 text-slate-800">
      <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        {!e ? (
          <>
            <h1 className="text-xl font-extrabold text-slate-900">Etiqueta no encontrada</h1>
            <p className="mt-2 text-sm text-slate-600">Este equipo ya no está registrado.</p>
          </>
        ) : (
          <>
            {e.empresa?.logo_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={e.empresa.logo_url} alt="" className="mx-auto mb-3 h-12 w-auto max-w-[160px] object-contain" referrerPolicy="no-referrer" />
            )}
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{e.tipo || 'Equipo'}</p>
            <h1 className="mt-1 font-mono text-3xl font-extrabold text-[#0b1730]">{e.codigo}</h1>
            <p className="mt-3 text-sm text-slate-600">
              Mantenido por <b className="text-slate-900">{e.empresa?.nombre || 'la empresa'}</b>
            </p>
            {e.ultimo && <p className="mt-1 text-sm text-slate-600">Último mantenimiento: <b className="text-slate-900">{fecha(e.ultimo)}</b></p>}
            {!e.activo && <p className="mt-2 rounded-xl bg-slate-100 p-2 text-xs text-slate-600">Este equipo está dado de baja.</p>}
            <AccionesQr qr={qr} />
            {(e.empresa?.telefono || e.empresa?.email) && (
              <p className="mt-4 text-xs text-slate-500">{[e.empresa.telefono, e.empresa.email].filter(Boolean).join(' · ')}</p>
            )}
          </>
        )}
      </div>
    </main>
  );
}
