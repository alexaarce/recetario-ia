// Mide el contraste WCAG 2.2 (la misma fórmula que el comprobador de WebAIM)
// de los colores de config/tokens.css. Uso: node scripts/contraste.mjs
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../config/tokens.css', import.meta.url), 'utf8');
const t = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map(m => [m[1], m[2]]));
t.blanco = '#FFFFFF';

const lum = h => {
  const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

// [texto o borde, fondo, mínimo]. 4,5 texto normal; 3 bordes de campo, iconos y texto grande.
const pares = [
  ['tinta', 'papel', 4.5], ['tinta', 'rosa', 4.5], ['tinta', 'salvia', 4.5], ['tinta', 'mantequilla', 4.5],
  ['tinta', 'albaricoque', 4.5], ['tinta', 'crema-2', 4.5], ['tinta', 'resalte', 4.5],
  ['tinta-2', 'papel', 4.5], ['tinta-2', 'verde-suave', 4.5],
  ['suave', 'papel', 4.5], ['suave', 'tarjeta', 4.5], ['suave', 'crema-2', 4.5], ['suave', 'verde-suave', 4.5],
  ['frambuesa', 'papel', 4.5], ['frambuesa', 'tarjeta', 4.5],
  ['blanco', 'tinta', 4.5], ['blanco', 'frambuesa', 4.5],
  ['texto-aviso', 'papel', 4.5], ['texto-aviso', 'verde-suave', 4.5],
  ['borde-entrada', 'papel', 3], ['borde-entrada', 'tarjeta', 3],
  ['estrella', 'papel', 3], ['estrella', 'tarjeta', 3],
];
// No se miden (decisión 2): --borde-campo solo bordea botones que ya tienen texto,
// y los puntos de estado siempre van con su palabra al lado.
let fallos = 0;
for (const [a, b, min] of pares) {
  if (!t[a] || !t[b]) { console.log(`?? falta el token ${!t[a] ? a : b}`); continue; }
  const v = ratio(t[a], t[b]);
  if (v < min) fallos++;
  console.log(`${v >= min ? 'OK' : 'NO'}  ${a.padEnd(12)} sobre ${b.padEnd(12)} ${v.toFixed(2)} : 1  (mín. ${min})`);
}
console.log(fallos ? `\n${fallos} pares no llegan.` : '\nTodos los pares llegan.');
process.exitCode = fallos ? 1 : 0;
