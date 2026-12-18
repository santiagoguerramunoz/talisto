import { numeroTexto, textoRango } from '@/lib/preventivos';

const fechaCorta = (iso) => new Date(iso).toLocaleDateString('es-UY', { day: '2-digit', month: '2-digit' });

/**
 * Gráfico chico de un valor medido a lo largo del tiempo (SVG, sin librerías),
 * con la franja del rango correcto y en rojo los puntos fuera de rango.
 * serie: { item: { titulo, unidad, min, max }, puntos: [{ fecha, valor }] }
 */
export default function GraficoValores({ serie, claro = false }) {
  const { item, puntos } = serie;
  const W = 320;
  const H = 150;
  const m = { izq: 38, der: 10, arr: 12, aba: 24 };
  const min = item.min ?? null;
  const max = item.max ?? null;
  const valores = puntos.map((p) => p.valor);
  let bajo = Math.min(...valores, ...(min !== null ? [Number(min)] : []));
  let alto = Math.max(...valores, ...(max !== null ? [Number(max)] : []));
  if (bajo === alto) {
    bajo -= 1;
    alto += 1;
  }
  const margen = (alto - bajo) * 0.12;
  bajo -= margen;
  alto += margen;
  const x = (i) => m.izq + (puntos.length === 1 ? (W - m.izq - m.der) / 2 : (i * (W - m.izq - m.der)) / (puntos.length - 1));
  const y = (v) => m.arr + ((alto - v) * (H - m.arr - m.aba)) / (alto - bajo);
  const fuera = (v) => (min !== null && v < Number(min)) || (max !== null && v > Number(max));
  const color = {
    eje: claro ? '#cbd5e1' : '#22304d',
    texto: claro ? '#64748b' : '#7d8fae',
    linea: claro ? '#176ba8' : '#4fe0b6',
    franja: claro ? 'rgba(31,138,91,0.10)' : 'rgba(79,224,182,0.10)',
  };
  const ultimo = puntos[puntos.length - 1];
  const etiquetas = puntos.length <= 6 ? puntos.map((_, i) => i) : [0, Math.floor((puntos.length - 1) / 2), puntos.length - 1];

  return (
    <figure className={`rounded-2xl p-3 ${claro ? 'border border-slate-200 bg-white' : 'bg-navy-850'}`}>
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className={`min-w-0 truncate text-sm font-bold ${claro ? 'text-slate-800' : ''}`}>
          {item.titulo}
          {item.unidad ? ` (${item.unidad})` : ''}
        </span>
        <span className={`shrink-0 text-sm font-extrabold tabular-nums ${fuera(ultimo.valor) ? 'text-red-500' : claro ? 'text-slate-900' : 'text-tinta-100'}`}>
          {numeroTexto(ultimo.valor)}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 h-auto w-full" role="img" aria-label={`Evolución de ${item.titulo}`}>
        {(min !== null || max !== null) && (
          <rect
            x={m.izq}
            width={W - m.izq - m.der}
            y={y(max !== null ? Number(max) : alto)}
            height={Math.max(0, y(min !== null ? Number(min) : bajo) - y(max !== null ? Number(max) : alto))}
            fill={color.franja}
          />
        )}
        {[alto - margen, (alto + bajo) / 2, bajo + margen].map((v, i) => (
          <g key={i}>
            <line x1={m.izq} x2={W - m.der} y1={y(v)} y2={y(v)} stroke={color.eje} strokeWidth="1" />
            <text x={m.izq - 4} y={y(v) + 3} textAnchor="end" fontSize="9" fill={color.texto}>
              {numeroTexto(Math.round(v * 100) / 100)}
            </text>
          </g>
        ))}
        {puntos.length > 1 && (
          <polyline points={puntos.map((p, i) => `${x(i)},${y(p.valor)}`).join(' ')} fill="none" stroke={color.linea} strokeWidth="2" strokeLinejoin="round" />
        )}
        {puntos.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.valor)} r="3.2" fill={fuera(p.valor) ? '#ef4444' : color.linea} />
        ))}
        {etiquetas.map((i) => (
          <text key={i} x={x(i)} y={H - 6} textAnchor="middle" fontSize="9" fill={color.texto}>
            {fechaCorta(puntos[i].fecha)}
          </text>
        ))}
      </svg>
      {textoRango(item) && <p className={`text-[11px] ${claro ? 'text-slate-500' : 'text-tinta-500'}`}>Rango correcto: {textoRango(item)}</p>}
    </figure>
  );
}
