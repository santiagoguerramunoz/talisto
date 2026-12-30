// Solo para el servidor: completa lo que ve el cliente en su link (/c/…) con las fotos generales de cada visita
// y con los mantenimientos que no tienen un equipo cargado. Si algo falla, el link se ve igual sin esos datos.
const generales = (fotos) => (Array.isArray(fotos) ? fotos : []).filter((f) => !f?.registro).length;

export async function completarPortal(db, token, datos) {
  const visitas = datos.visitas || [];
  const { data: cp } = await db.from('cliente_portales').select('cliente_id, profesional_id').eq('token', token).eq('activo', true).maybeSingle();
  if (!cp) return datos;
  const desde = new Date();
  desde.setFullYear(desde.getFullYear() - 3); // lo mismo que muestra portal_cliente
  const { data: filas, error } = await db
    .from('preventivo_registros')
    .select('turno_id, nombre, fotos, items, respuestas, resumen, observaciones, firma_nombre, turnos!inner(cliente_id, profesional_id, estado, inicio)')
    .eq('turnos.cliente_id', cp.cliente_id)
    .eq('turnos.profesional_id', cp.profesional_id)
    .eq('turnos.estado', 'realizado')
    .gte('turnos.inicio', desde.toISOString())
    .limit(1000);
  if (error) {
    console.error('[portal] fotos', error.message);
    return datos;
  }
  const porTurno = new Map((filas || []).map((r) => [r.turno_id, r]));
  const conEquipo = new Set(visitas.map((v) => v.turno_id));
  return {
    ...datos,
    visitas: visitas.map((v) => ({ ...v, fotos: (v.fotos || 0) + generales(porTurno.get(v.turno_id)?.fotos) })),
    sueltas: (filas || [])
      .filter((r) => !conEquipo.has(r.turno_id))
      .map((r) => ({
        turno_id: r.turno_id, inicio: r.turnos.inicio, nombre: r.nombre, fotos: (r.fotos || []).length, items: r.items, respuestas: r.respuestas,
        resumen: r.resumen, observaciones: r.observaciones, firma_nombre: r.firma_nombre,
      }))
      .sort((a, b) => new Date(b.inicio) - new Date(a.inicio)),
  };
}
