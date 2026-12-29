// Cuentas de empleados creadas por la empresa (SQL 42). Entran con usuario y contraseña, sin email.
// Supabase pide un email por cuenta: se arma uno interno con el usuario. No recibe correo.
export const DOMINIO_USUARIO = 'equipo.taok.uy';
export const CLAVE_MINIMA = 8;
export const USUARIO_VALIDO = /^[a-z0-9][a-z0-9._-]{2,28}[a-z0-9]$/;

export const emailDeUsuario = (usuario) => `${usuario}@${DOMINIO_USUARIO}`;
export const esEmailInterno = (email) => String(email || '').endsWith(`@${DOMINIO_USUARIO}`);

/** Lo que se escribe en "Email o usuario" → el email con el que entra */
export function emailParaEntrar(texto) {
  const t = String(texto || '').trim();
  return t.includes('@') ? t : emailDeUsuario(t.toLowerCase());
}

const simple = (t) =>
  String(t || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ');

/** "Juan Pérez" en "Climatec Instalaciones" → "juan.perez.climatec" */
export function sugerirUsuario(nombre, empresa) {
  const n = simple(nombre).filter(Boolean).slice(0, 2);
  if (!n.length) return '';
  return [...n, simple(empresa)[0]].filter(Boolean).join('.').slice(0, 30).replace(/\.+$/, '');
}

/** Contraseña al azar fácil de dictar (sin letras que se confunden) */
export function claveAlAzar(largo = 10) {
  const letras = 'abcdefghjkmnpqrstuvwxyz23456789';
  const maximo = 256 - (256 % letras.length);
  let r = '';
  while (r.length < largo) {
    for (const b of crypto.getRandomValues(new Uint8Array(largo))) if (b < maximo && r.length < largo) r += letras[b % letras.length];
  }
  return r;
}
