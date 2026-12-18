// Link privado del cliente (/c/…) y etiqueta QR (/e/…), SQL 38. Lo del servidor está en lib/servidor.js.

// Cuando esté listo para mostrarse, el portal invita al cliente a pedir otros servicios en la app
// (así las empresas Business traen clientes a la plataforma). Por ahora queda apagado.
export const MOSTRAR_OTROS_SERVICIOS = false;

export const esToken = (v) => typeof v === 'string' && /^[A-Za-z0-9]{20,64}$/.test(v);
export const esQr = (v) => typeof v === 'string' && /^[A-Za-z0-9]{6,40}$/.test(v);
export const esUuid = (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

// Los links del cliente que se abrieron en este celular (para reconocer sus equipos al escanear una etiqueta)
const CLAVE = 'taok_portales';
export function recordarPortal(token) {
  try {
    const lista = JSON.parse(window.localStorage.getItem(CLAVE) || '[]').filter((t) => t !== token);
    window.localStorage.setItem(CLAVE, JSON.stringify([token, ...lista].slice(0, 5)));
  } catch {
    /* sin almacenamiento */
  }
}
export function portalesRecordados() {
  try {
    return JSON.parse(window.localStorage.getItem(CLAVE) || '[]').filter(esToken);
  } catch {
    return [];
  }
}
