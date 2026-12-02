/** Ilustraciones de comida propias (SVG, sin fotos externas) para la pantalla de entrada. */

export function Hamburguesa() {
  return (
    <svg viewBox="0 0 120 120" aria-hidden>
      <path d="M18 62c0-24 18-38 42-38s42 14 42 38z" fill="#F5A841" />
      <path d="M26 50c4-12 16-20 30-21" stroke="#FFD08A" strokeWidth="5" strokeLinecap="round" fill="none" />
      {[[40, 38], [56, 33], [72, 37], [84, 46], [48, 49], [66, 47]].map(([x, y], i) => (
        <ellipse key={i} cx={x} cy={y} rx="3.2" ry="1.8" fill="#FFF4DC" transform={`rotate(${i * 25 - 30} ${x} ${y})`} />
      ))}
      <path d="M14 62h92l-6 7-7-5-8 6-8-5-8 6-8-6-8 6-8-5-8 6-8-6-7 5z" fill="#4FBF68" />
      <path d="M18 68h84l-10 9-6-5-8 7-7-7z" fill="#FFD23F" />
      <rect x="16" y="70" width="88" height="14" rx="7" fill="#6B3519" />
      <path d="M22 75h12M44 78h14M70 75h16" stroke="#8A4A26" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M18 86h84v4a12 12 0 0 1-12 12H30a12 12 0 0 1-12-12z" fill="#E8923A" />
    </svg>
  );
}

export function Pizza() {
  return (
    <svg viewBox="0 0 120 120" aria-hidden>
      <path d="M20 34h80L60 110z" fill="#FFD45E" />
      <path d="M26 40h68L60 102z" fill="#FFC23D" opacity=".55" />
      <rect x="14" y="20" width="92" height="18" rx="9" fill="#E0913A" />
      <path d="M24 28h20M54 27h14M78 28h16" stroke="#F2B56A" strokeWidth="3" strokeLinecap="round" />
      {[[44, 50, 7], [74, 52, 7], [58, 70, 6.5], [62, 90, 4.5]].map(([x, y, r], i) => (
        <g key={i}><circle cx={x} cy={y} r={r} fill="#D63F2A" /><circle cx={x - 2} cy={y - 2} r={r / 3} fill="#EE6A50" /></g>
      ))}
      <path d="M50 60c3-5 9-5 10 0-4 3-7 3-10 0zM68 76c3-4 8-4 9 0-4 3-6 3-9 0z" fill="#3FA65A" />
    </svg>
  );
}

export function Arepa() {
  return (
    <svg viewBox="0 0 120 120" aria-hidden>
      <path d="M14 58c0-20 20-32 46-32s46 12 46 32z" fill="#F2C66E" />
      {[[36, 40], [58, 34], [80, 42], [50, 50], [72, 52]].map(([x, y], i) => <ellipse key={i} cx={x} cy={y} rx="5" ry="2.6" fill="#D9973E" opacity=".75" />)}
      <path d="M12 58h96l-4 8H16z" fill="#FFFFFF" />
      <path d="M14 66h92c-2 6-6 8-12 8H26c-6 0-10-2-12-8z" fill="#8C4A2A" />
      <path d="M24 70l8-4M44 71l9-5M66 70l8-4M86 71l8-4" stroke="#B0633A" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M30 63c6-6 16-6 22 0zM68 63c6-6 16-6 22 0z" fill="#7CC36B" />
      <path d="M16 76c0 14 20 22 44 22s44-8 44-22z" fill="#EDB85E" />
      <ellipse cx="44" cy="86" rx="5" ry="2.4" fill="#D9973E" opacity=".7" /><ellipse cx="74" cy="88" rx="5" ry="2.4" fill="#D9973E" opacity=".7" />
    </svg>
  );
}

export function Papas() {
  return (
    <svg viewBox="0 0 120 120" aria-hidden>
      {[[34, 18, -10], [46, 12, -4], [58, 10, 2], [70, 13, 7], [82, 19, 12], [52, 20, -2], [66, 21, 5]].map(([x, y, r], i) => (
        <rect key={i} x={x} y={y} width="10" height="52" rx="3" fill={i % 2 ? '#FFD23F' : '#FFC52E'} transform={`rotate(${r} ${x + 5} ${y + 26})`} />
      ))}
      <path d="M24 48h72l-8 58H32z" fill="#E5383B" />
      <path d="M24 48h72l-2 12H26z" fill="#C92A2D" />
      <path d="M48 70c4-6 20-6 24 0-2 10-22 10-24 0z" fill="#FFC23D" />
      <text x="60" y="79" textAnchor="middle" fontSize="12" fontWeight="900" fill="#C92A2D" fontFamily="system-ui">K</text>
    </svg>
  );
}

export function Jugo() {
  return (
    <svg viewBox="0 0 120 120" aria-hidden>
      <path d="M70 8l-6 34" stroke="#2F80ED" strokeWidth="6" strokeLinecap="round" />
      <path d="M30 34h60l-8 72a6 6 0 0 1-6 5H44a6 6 0 0 1-6-5z" fill="#FFF7EE" opacity=".95" />
      <path d="M33 50h54l-6 54a5 5 0 0 1-5 4H44a5 5 0 0 1-5-4z" fill="#FF8A1F" />
      <path d="M35 50h50l-1 8H36z" fill="#FFB54A" />
      {[[50, 72], [66, 84], [56, 94]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="2.6" fill="#FFD08A" />)}
      <circle cx="88" cy="36" r="14" fill="#9BD34B" />
      <circle cx="88" cy="36" r="10" fill="#C9EB7A" />
      <path d="M88 26v20M78 36h20M81 29l14 14M95 29L81 43" stroke="#9BD34B" strokeWidth="1.6" />
    </svg>
  );
}

export function Perro() {
  return (
    <svg viewBox="0 0 120 120" aria-hidden>
      <path d="M14 66c0-10 8-16 18-16h56c10 0 18 6 18 16 0 12-10 20-22 20H36c-12 0-22-8-22-20z" fill="#F2B45A" />
      <rect x="10" y="50" width="100" height="18" rx="9" fill="#C8553D" />
      <path d="M18 56c8-6 14 6 22 0s14 6 22 0 14 6 22 0 14 6 20 0" stroke="#FFD23F" strokeWidth="4" fill="none" strokeLinecap="round" />
      <path d="M22 66h76" stroke="#4FBF68" strokeWidth="5" strokeLinecap="round" />
      <path d="M20 70c4 10 14 14 24 14h32c10 0 20-4 24-14" fill="#E79B40" />
    </svg>
  );
}

export const COMIDAS = [Hamburguesa, Pizza, Arepa, Papas, Jugo, Perro];

/** Elige una ilustración según el nombre del producto (o null si no hay una que encaje). */
export function comidaPara(nombre: string) {
  const n = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/hamburg|burger/.test(n)) return Hamburguesa;
  if (/pizza/.test(n)) return Pizza;
  if (/perro|hot ?dog|polaco/.test(n)) return Perro;
  if (/arepa|pepiada|domino|pelua|catira|cachapa/.test(n)) return Arepa;
  if (/papa|frita/.test(n)) return Papas;
  if (/jugo|refresco|malta|batido|limonada|bebida|merengada|soda|agua|te |cafe/.test(n)) return Jugo;
  return null;
}
