'use client';

import { useEffect, useState } from 'react';
import Icon from './Icon';
import Modal from './Modal';
import { useMarca } from './MarcaContexto';
import { supabase } from '@/lib/supabase';
import { linkWhatsapp, mensajeError } from '@/lib/util';
import { AVISO_SQL_38, faltaSql38, linkPortal, sitioActual } from '@/lib/equipos';

/**
 * Link privado del cliente: ve sus equipos, el historial, los informes PDF y los gráficos,
 * sin crearse una cuenta. Se puede renovar (el anterior deja de andar) o apagar.
 */
export default function PortalCliente({ abierto, cuenta, cliente, empresa = '', onCerrar }) {
  const marca = useMarca();
  const [estado, setEstado] = useState(undefined); // undefined: cargando · null: nunca se creó
  const [error, setError] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    if (!abierto) return;
    setError('');
    setCopiado(false);
    setEstado(undefined);
    supabase.rpc('portal_estado', { p_cuenta: cuenta, p_cliente: cliente.id }).then(({ data, error: err }) => {
      if (err) {
        setError(faltaSql38(err) ? AVISO_SQL_38 : mensajeError(err));
        setEstado(null);
        return;
      }
      setEstado(data || null);
    });
  }, [abierto, cuenta, cliente?.id]);

  if (!abierto) return null;
  const link = estado?.activo && estado?.token ? linkPortal(sitioActual(marca), estado.token) : '';
  const texto = `Hola${cliente?.nombre ? ` ${cliente.nombre}` : ''}: acá podés ver tus equipos, el historial de mantenimientos y los informes${empresa ? ` de ${empresa}` : ''}: ${link}`;

  async function crear(nuevo = false) {
    if (nuevo && !window.confirm('¿Hacer un link nuevo? El que ya mandaste deja de andar.')) return;
    setError('');
    setTrabajando(true);
    const { data, error: err } = await supabase.rpc('portal_link', { p_cuenta: cuenta, p_cliente: cliente.id, p_nuevo: nuevo });
    setTrabajando(false);
    if (err) return setError(faltaSql38(err) ? AVISO_SQL_38 : mensajeError(err));
    setEstado({ ...(estado || {}), ...data, ultimo_acceso: nuevo ? null : estado?.ultimo_acceso, accesos: nuevo ? 0 : estado?.accesos });
    setCopiado(false);
  }

  async function apagar() {
    if (!window.confirm('¿Apagar el link? El cliente deja de poder entrar. Si lo volvés a prender sale uno nuevo.')) return;
    setTrabajando(true);
    const { error: err } = await supabase.rpc('portal_apagar', { p_cuenta: cuenta, p_cliente: cliente.id });
    setTrabajando(false);
    if (err) return setError(mensajeError(err));
    setEstado((x) => ({ ...(x || {}), activo: false, token: null }));
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(link);
      setCopiado(true);
    } catch {
      window.prompt('Copiá el link:', link);
    }
  }

  async function compartir() {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Tus equipos y mantenimientos', text: texto });
        return;
      } catch {
        /* lo canceló: se queda acá */
      }
    }
    copiar();
  }

  return (
    <Modal abierto onCerrar={onCerrar} titulo="Link para el cliente">
      <div className="space-y-3">
        <p className="text-sm text-tinta-300">
          <b className="text-tinta-100">{cliente?.nombre}</b> entra sin cuenta y ve sus equipos con el número de cada uno, el último y el próximo mantenimiento, el
          historial, los informes PDF y los gráficos de los valores medidos. Solo ve los mantenimientos finalizados.
        </p>

        {estado === undefined ? (
          <p className="py-4 text-center text-tinta-400">Cargando…</p>
        ) : link ? (
          <>
            <div className="break-all rounded-xl bg-navy-850 p-3 font-mono text-xs text-menta-200">{link}</div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn btn-sec py-2.5 text-sm font-bold" onClick={copiar}>
                <Icon name={copiado ? 'check' : 'documento'} className="h-4 w-4" /> {copiado ? 'Copiado' : 'Copiar'}
              </button>
              <button type="button" className="btn btn-sec py-2.5 text-sm font-bold" onClick={compartir}>
                <Icon name="compartir" className="h-4 w-4" /> Compartir
              </button>
            </div>
            {cliente?.telefono && (
              <a className="btn btn-menta w-full py-2.5 font-bold" href={linkWhatsapp(cliente.telefono, texto)} target="_blank" rel="noreferrer">
                <Icon name="whatsapp" className="h-4 w-4" /> Mandar por WhatsApp
              </a>
            )}
            <p className="text-xs text-tinta-500">
              {estado.accesos ? `Entró ${estado.accesos} ${estado.accesos === 1 ? 'vez' : 'veces'}` : 'Todavía no entró'}
              {estado.ultimo_acceso ? ` · la última el ${new Date(estado.ultimo_acceso).toLocaleString('es-UY', { dateStyle: 'short', timeStyle: 'short' })}` : ''}.
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-bold">
              <button type="button" className="text-tinta-300 hover:text-tinta-100" onClick={() => crear(true)} disabled={trabajando}>
                Hacer un link nuevo
              </button>
              <button type="button" className="text-red-300" onClick={apagar} disabled={trabajando}>
                Apagar el link
              </button>
            </div>
          </>
        ) : (
          <button type="button" className="btn btn-menta w-full py-3 font-extrabold" onClick={() => crear(false)} disabled={trabajando || !!error}>
            <Icon name="compartir" /> {trabajando ? 'Creando…' : estado ? 'Prender el link (sale uno nuevo)' : 'Crear el link del cliente'}
          </button>
        )}
        {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      </div>
    </Modal>
  );
}
