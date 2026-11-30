import { headers } from 'next/headers';
import { marcaDeHost } from '@/lib/marca';

// La app instalada se llama TaOK! si se instala desde taok.uy y TaListo! desde talisto.lat
export default async function manifest() {
  const h = await headers();
  const marca = marcaDeHost(h.get('x-forwarded-host') || h.get('host'));
  return {
    name: `${marca.nombre} · Agenda para profesionales`,
    short_name: marca.nombre,
    description: 'Agenda, clientes, mapa del día y servicios para profesionales y oficios en Uruguay.',
    id: '/',
    start_url: '/login',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    lang: 'es-UY',
    background_color: '#060d1c',
    theme_color: '#060d1c',
    categories: ['business', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
