import { Plus_Jakarta_Sans } from 'next/font/google';
import { headers } from 'next/headers';
import 'leaflet/dist/leaflet.css';
import './globals.css';
import Actualizador from '@/components/Actualizador';
import { MarcaProvider } from '@/components/MarcaContexto';
import { marcaDeHost } from '@/lib/marca';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-jakarta',
  display: 'swap',
});

// TaOK! en taok.uy, TaListo! en talisto.lat (ver lib/marca.js)
async function marcaDelPedido() {
  const h = await headers();
  return marcaDeHost(h.get('x-forwarded-host') || h.get('host'));
}

export async function generateMetadata() {
  const marca = await marcaDelPedido();
  return {
    title: `${marca.nombre} · Agenda para profesionales`,
    description: 'Agenda, clientes y servicios para profesionales y oficios en Uruguay.',
    applicationName: marca.nombre,
    appleWebApp: {
      capable: true,
      title: marca.nombre,
      statusBarStyle: 'black-translucent',
    },
    formatDetection: { telephone: false },
  };
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#060d1c',
};

export default async function RootLayout({ children }) {
  const marca = await marcaDelPedido();
  return (
    <html lang="es" className={jakarta.variable}>
      <body className="min-h-dvh font-sans antialiased">
        <MarcaProvider id={marca.id}>
          {children}
          <Actualizador />
        </MarcaProvider>
      </body>
    </html>
  );
}
