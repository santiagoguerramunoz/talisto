// Marca según el dominio por el que se entra a la app:
//   · taok.uy      → TaOK!   (Uruguay)
//   · talisto.lat  → TaListo! (resto de Latinoamérica)
// Es la misma app y la misma base: solo cambia cómo se llama.
// Donde no hay un dominio para decidir (bot de WhatsApp, avisos, cron) se usa la de Uruguay,
// que por ahora es el único país activo.

export const MARCAS = {
  taok: {
    id: 'taok',
    nombre: 'TaOK!',
    resto: 'OK!', // lo que va en naranja después de "Ta" en el logo
    archivo: 'TaOK', // para nombres de archivo
    dominio: 'taok.uy',
    sitio: 'https://www.taok.uy',
    whatsapp: 'taokservicios', // nombre de usuario de WhatsApp (sin @)
  },
  talisto: {
    id: 'talisto',
    nombre: 'TaListo!',
    resto: 'Listo!',
    archivo: 'TaListo',
    dominio: 'talisto.lat',
    sitio: 'https://www.talisto.lat',
    whatsapp: null, // todavía sin usuario de WhatsApp propio
  },
};

export const MARCA_POR_DEFECTO = MARCAS.taok;

function limpiarHost(host) {
  return String(host || '').trim().toLowerCase().split(',')[0].split(':')[0].replace(/\.$/, '');
}

/** Marca propia de un dominio, o null si el dominio no es de ninguna marca. */
export function marcaPropiaDeHost(host) {
  const h = limpiarHost(host);
  if (!h) return null;
  return Object.values(MARCAS).find((m) => h === m.dominio || h.endsWith(`.${m.dominio}`)) || null;
}

/** Marca de un dominio (si no es de ninguna marca, la de Uruguay). */
export function marcaDeHost(host) {
  return marcaPropiaDeHost(host) || MARCA_POR_DEFECTO;
}

/** ¿El dominio es uno de los de la app? (para armar direcciones de vuelta sin confiar en cualquier host) */
export function esDominioPropio(host) {
  return !!marcaPropiaDeHost(host);
}

/** Host de un pedido al servidor (route handlers). */
export function hostDe(request) {
  const h = request?.headers;
  return limpiarHost(h?.get('x-forwarded-host') || h?.get('host'));
}

/** Marca de un pedido al servidor (route handlers). */
export function marcaDeRequest(request) {
  return marcaDeHost(hostDe(request));
}

/**
 * Marca del dominio en el que está abierta la app. Para usar fuera de los componentes
 * (PDF, textos para compartir); dentro de un componente usá useMarca().
 * En el servidor devuelve la de Uruguay.
 */
export function marcaActual() {
  return typeof window === 'undefined' ? MARCA_POR_DEFECTO : marcaDeHost(window.location.hostname);
}

// El usuario de WhatsApp se muestra solo si WhatsApp está activo (Admin > WhatsApp > Configuración).
// Lo avisa MarcaProvider al abrir la app; hasta saberlo, no se muestra.
let whatsappVisible = false;
export function mostrarWhatsapp(activo) {
  whatsappVisible = !!activo;
}

/** Texto del pie de los PDF: "Hecho con TaOK! · WhatsApp @taokservicios" (sin WhatsApp si está en pausa). */
export function pieMarca(marca = marcaActual()) {
  return `Hecho con ${marca.nombre}${whatsappVisible && marca.whatsapp ? ` · WhatsApp @${marca.whatsapp}` : ''}`;
}
