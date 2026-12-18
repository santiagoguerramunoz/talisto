'use client';

import { useEffect, useState } from 'react';
import { useMarca } from '@/components/MarcaContexto';
import { supabase } from '@/lib/supabase';
import { portalesRecordados } from '@/lib/portal';

/** Si quien escanea es de la empresa o es el cliente (con su link en este celular), le da el botón que corresponde */
export default function AccionesQr({ qr }) {
  const marca = useMarca();
  const [equipo, setEquipo] = useState(null); // de la empresa: { id, cliente_id, turno_abierto }
  const [portal, setPortal] = useState(null); // del cliente: { token, id }

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data: s } = await supabase.auth.getSession();
      if (s?.session) {
        const { data } = await supabase.rpc('equipo_por_qr', { p_qr: qr });
        if (vivo && data?.id) {
          setEquipo(data);
          return;
        }
      }
      for (const token of portalesRecordados()) {
        const r = await fetch(`/api/portal/equipo?${new URLSearchParams({ t: token, qr })}`, { cache: 'no-store' }).then((x) => x.json()).catch(() => ({}));
        if (vivo && r.id) {
          setPortal({ token, id: r.id });
          return;
        }
      }
    })();
    return () => {
      vivo = false;
    };
  }, [qr]);

  if (equipo) {
    return (
      <div className="mt-5 space-y-2">
        {equipo.turno_abierto && (
          <a href={`/panel?trabajo=turno:${equipo.turno_abierto}`} className="block rounded-xl bg-[#0b1730] px-4 py-3 text-sm font-bold text-white">
            Abrir el ticket de hoy
          </a>
        )}
        <a href={`/panel/clientes/${equipo.cliente_id}?equipo=${equipo.id}`} className="block rounded-xl border border-slate-300 px-4 py-3 text-sm font-bold text-slate-800">
          Ver el equipo en {marca.nombre}
        </a>
      </div>
    );
  }
  if (portal) {
    return (
      <a href={`/c/${portal.token}?equipo=${portal.id}`} className="mt-5 block rounded-xl bg-[#0b1730] px-4 py-3 text-sm font-bold text-white">
        Ver el historial de este equipo
      </a>
    );
  }
  return <p className="mt-5 text-xs text-slate-500">¿Sos el cliente? Abrí el link que te mandó la empresa para ver el historial de tus equipos.</p>;
}
