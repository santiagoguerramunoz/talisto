// Link privado del cliente (SQL 38): sus equipos, el historial de mantenimientos, los informes PDF y los gráficos.
// No pide cuenta: el link es la llave (se puede renovar o apagar desde la ficha del cliente).
import { hayServicio, supabaseAdmin } from '@/lib/servidor';
import { esToken } from '@/lib/portal';
import { completarPortal } from '@/lib/portalServidor';
import PortalVista from './PortalVista';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Tus equipos y mantenimientos',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

function Aviso({ titulo, texto }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-slate-50 p-6 text-center text-slate-800">
      <div className="max-w-sm">
        <h1 className="text-xl font-extrabold text-slate-900">{titulo}</h1>
        <p className="mt-2 text-sm text-slate-600">{texto}</p>
      </div>
    </main>
  );
}

export default async function PortalCliente({ params }) {
  const { token } = await params;
  if (!esToken(token)) return <Aviso titulo="Link no válido" texto="Revisá que el link esté completo, o pedile uno nuevo a la empresa." />;
  if (!hayServicio()) return <Aviso titulo="Todavía no está listo" texto="El servicio se está configurando. Probá de nuevo en un rato." />;
  const db = supabaseAdmin();
  const { data, error } = await db.rpc('portal_cliente', { p_token: token });
  if (error) return <Aviso titulo="No pudimos cargar tus equipos" texto="Probá de nuevo en un rato." />;
  if (!data) return <Aviso titulo="Este link ya no está activo" texto="Pedile a la empresa que te mande el link nuevo." />;
  return <PortalVista token={token} datos={await completarPortal(db, token, data)} />;
}
