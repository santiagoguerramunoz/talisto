import { supabase } from './supabase';
import { marcaActual } from './marca';

// Permisos que puede tener un rol de la empresa (los controla la base: SQL 06)
export const PERMISOS = [
  { id: 'agenda', texto: 'Agenda de la empresa', detalle: 'Ver y organizar turnos, horarios fijos y relevamientos. Los montos, solo con Importes.' },
  { id: 'clientes', texto: 'Clientes', detalle: 'Ver, cargar y editar clientes y sus direcciones.' },
  { id: 'relevamientos', texto: 'Relevamientos', detalle: 'Cargar relevamientos con materiales y fotos.' },
  { id: 'tickets_asignar', texto: 'Agendar tickets', detalle: 'Crear y editar tickets y órdenes B2B, asignarlos al personal y cargar puestas, MOE y materiales. Los precios, solo con Importes.' },
  { id: 'tickets_trabajar', texto: 'Trabajar en tickets', detalle: 'Iniciarse en un cliente, ticket o relevamiento asignado y finalizarlo, sin ver importes.' },
  { id: 'presupuestos', texto: 'Presupuestos', detalle: 'Hacer y enviar presupuestos a los clientes.' },
  { id: 'importes', texto: 'Importes y ganancias', detalle: 'Ver y poner precios e importes de los trabajos, las planillas de liquidación y Finanzas (facturación, ingresos y ganancias).' },
  { id: 'gastos', texto: 'Gastos', detalle: 'Ver y cargar los gastos de la empresa.' },
  { id: 'compras', texto: 'Compras', detalle: 'Proveedores, listas de precios y órdenes de compra. Ve el stock y recibe las compras.' },
  { id: 'stock', texto: 'Stock y depósito', detalle: 'Mover el stock: ingresos, entregas al equipo, materiales a los trabajos, devoluciones, conteos y bajas.' },
  { id: 'equipo', texto: 'Equipo', detalle: 'Invitar cuentas y asignar o bloquear roles.' },
  { id: 'seguimiento', texto: 'Seguimiento', detalle: 'Ver la ruta completa de presupuestos, tickets y materiales con su historial, y corregir errores (Gerencia general).' },
  { id: 'comisiones', texto: 'Comisiones', detalle: 'Asignar el % de comisión de cada vendedor, editar las comisiones y marcarlas como pagadas (Gerencia general).' },
  { id: 'match', texto: 'Match (pedidos de clientes)', detalle: 'Recibir y responder solicitudes de clientes nuevos, ver las visitas y lo que se cobra por Match.' },
];
// Puntos de partida para armar un rol (después se ajusta tildando permisos)
export const PLANTILLAS_ROL = [
  { nombre: 'Encargado', permisos: ['agenda', 'tickets_asignar', 'tickets_trabajar'], detalle: 'Agenda y asigna tickets, carga puestas, MOE y materiales y trabaja. Sin precios ni Finanzas.' },
  { nombre: 'Operario', permisos: ['tickets_trabajar'], detalle: 'Trabaja en lo que le asignan, sin ver importes.' },
  { nombre: 'Administración', permisos: ['agenda', 'clientes', 'relevamientos', 'tickets_asignar', 'presupuestos', 'importes', 'gastos', 'compras', 'stock'], detalle: 'Agenda, gestiona y ve los importes.' },
  { nombre: 'Ventas', permisos: ['clientes', 'relevamientos', 'presupuestos'], detalle: 'Clientes, relevamientos y presupuestos.' },
];
export const TEXTO_PERMISO = Object.fromEntries(PERMISOS.map((p) => [p.id, p.texto]));

// Qué permisos habilitan cada sección del menú cuando se trabaja en una empresa
export const SECCIONES = {
  '/panel': ['agenda', 'tickets_trabajar', 'tickets_asignar'],
  '/panel/equipo': ['tickets_asignar', 'agenda'],
  '/panel/relevamientos': ['relevamientos'],
  '/panel/clientes': ['clientes'],
  '/panel/mapa': ['agenda'],
  '/panel/finanzas': ['importes', 'presupuestos', 'gastos', 'compras', 'stock', 'comisiones', 'seguimiento'],
  '/panel/match': ['match'],
  '/panel/perfil': null, // siempre
};

export const tiene = (permisos, alguno) => !alguno || alguno.some((p) => (permisos || []).includes(p));

// ¿Puede ver el teléfono y el mail de los clientes y escribirles? (lo controla la base: SQL 44)
// Producción no: solo desde Encargado y los roles que tratan con clientes.
export const puedeContactar = (panel) =>
  !panel?.empresa || tiene(panel.permisos, ['clientes', 'agenda', 'relevamientos', 'presupuestos', 'tickets_asignar', 'importes']);

const CLAVE_ESPACIO = 'talisto_espacio';
const CLAVE_INVITACION = 'talisto_invitacion';

function leer(clave) {
  try {
    return window.localStorage.getItem(clave) || '';
  } catch {
    return '';
  }
}
function escribir(clave, valor) {
  try {
    if (valor) window.localStorage.setItem(clave, valor);
    else window.localStorage.removeItem(clave);
  } catch {
    /* sin almacenamiento: queda en Personal */
  }
}
export const espacioGuardado = () => leer(CLAVE_ESPACIO);
export const guardarEspacio = (id) => escribir(CLAVE_ESPACIO, id || '');
export const invitacionPendiente = () => leer(CLAVE_INVITACION);
export const guardarInvitacion = (codigo) => escribir(CLAVE_INVITACION, codigo || '');

const sinFuncion = (e) => !!e && (e.code === 'PGRST202' || e.code === '42883');

// Empresas en las que estoy, la mía (si soy la cuenta principal) e invitaciones para mi email
export async function cargarEspacios() {
  const [m, mia, inv, cta] = await Promise.all([
    supabase.rpc('mis_empresas'), supabase.rpc('mi_empresa'), supabase.rpc('mis_invitaciones'), supabase.rpc('mi_cuenta_empresa'),
  ]);
  if (sinFuncion(m.error)) return { disponible: false, empresas: [], miEmpresa: null, invitaciones: [] };
  return {
    disponible: true,
    empresas: m.data || [],
    miEmpresa: mia.data || null,
    invitaciones: cta.data ? [] : inv.data || [],
    cuentaEmpresa: cta.data || null, // la creó una empresa: solo trabaja ahí (sin SQL 42 queda en null)
  };
}

export const usable = (e) => e && e.estado === 'activo' && e.activa && (e.permisos || []).length > 0;

// Por qué una cuenta creada por la empresa no puede entrar
export function motivoSinAcceso(e) {
  if (!e) return 'Tu cuenta ya no está en el equipo.';
  if (e.estado !== 'activo') return 'Tu cuenta está bloqueada.';
  if (e.en_cupo === false) return 'La empresa llegó al máximo de cuentas de su plan.';
  if (!e.activa) return 'La empresa no tiene un plan activo.';
  if (!(e.permisos || []).length) return 'Todavía no tenés permisos asignados.';
  return 'No se pudieron cargar los datos de la empresa.';
}

export function linkInvitacion(codigo) {
  const origen = typeof window !== 'undefined' ? window.location.origin : marcaActual().sitio;
  return `${origen}/unirme?c=${encodeURIComponent(codigo)}`;
}

export function textoInvitacion(empresa, link) {
  return `Te invito a sumarte a ${empresa} en ${marcaActual().nombre}. Entrá con este link y aceptá la invitación: ${link}`;
}
