'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useContextoEquipo } from '@/lib/equipo';
import { mensajeError } from '@/lib/util';

/**
 * Vendedor de este cliente (SQL 35): le llegan los pedidos de cotización que
 * deja el técnico al cerrar un trabajo. Sin vendedor, les llega a todos los de Presupuestos.
 */
export default function VendedorDelCliente({ cliente, onGuardado }) {
  const { cuenta, hayEquipo } = useContextoEquipo();
  const [vendedores, setVendedores] = useState(null);
  const [valor, setValor] = useState(null); // null: todavía no se leyó (o falta el SQL 35)
  const [guardado, setGuardado] = useState('');
  const [estado, setEstado] = useState('');

  useEffect(() => {
    if (!hayEquipo || !cuenta || !cliente?.id) return;
    let vivo = true;
    Promise.all([
      supabase.rpc('vendedores_de', { p_cuenta: cuenta }),
      supabase.from('clientes').select('vendedor_id').eq('id', cliente.id).maybeSingle(),
    ]).then(([v, c]) => {
      if (!vivo) return;
      setVendedores(v.error ? null : v.data || []);
      if (!c.error && c.data) {
        setValor(c.data.vendedor_id || '');
        setGuardado(c.data.vendedor_id || '');
      }
    });
    return () => {
      vivo = false;
    };
  }, [hayEquipo, cuenta, cliente?.id]);

  if (!hayEquipo || !vendedores || valor === null) return null;

  async function elegir(id) {
    setValor(id);
    setEstado('Guardando…');
    const { data, error } = await supabase.from('clientes').update({ vendedor_id: id || null }).eq('id', cliente.id).select('id');
    if (error || !data?.length) {
      setValor(guardado);
      return setEstado(error ? mensajeError(error) : 'No tenés permiso para cambiar los datos de este cliente.');
    }
    setGuardado(id);
    setEstado('Guardado');
    onGuardado?.();
  }

  return (
    <section className="tarjeta p-4">
      <label className="etiqueta" htmlFor="cli-vendedor">Vendedor de este cliente</label>
      <select id="cli-vendedor" className="campo" value={valor} onChange={(e) => elegir(e.target.value)}>
        <option value="">Sin asignar (le llega a todos los de Ventas)</option>
        {vendedores.map((v) => (
          <option key={v.usuario_id} value={v.usuario_id}>
            {v.nombre}
            {v.principal ? ' (cuenta principal)' : ''}
          </option>
        ))}
      </select>
      <p className="mt-1.5 text-xs text-tinta-400">{estado || 'Le llegan los pedidos de cotización que deja el técnico al cerrar un trabajo.'}</p>
    </section>
  );
}
