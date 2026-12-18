import { supabase } from './supabase';

// Configuración que puede ver cada uno (SQL 40): precios y textos públicos para todos y, además,
// las condiciones de Match para los profesionales. La tabla entera la ve solo el administrador.
// Devuelve lo mismo que un .maybeSingle() ({ data, error }) para cambiar una línea en cada pantalla.
export async function cargarConfig() {
  const { data, error } = await supabase.rpc('config_publica');
  if (!error) return { data: data || {}, error: null };
  // antes del SQL 40: la tabla, como siempre
  if (error.code === 'PGRST202' || error.code === '42883') {
    return supabase.from('configuracion').select('*').eq('id', 1).maybeSingle();
  }
  return { data: null, error };
}
