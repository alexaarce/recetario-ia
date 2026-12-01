// Reconoce un ingrediente por su nombre: producto de la despensa, categoría y alimento de la tabla de nutrición.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { RAIZ, config } from './config.ts';
import { normalizar } from './almacen.ts';

type Regla = { busca: string; producto: string | null; categoria?: string; alimento: string | null };
const reglas: (Regla & { re: RegExp })[] = JSON.parse(readFileSync(path.join(RAIZ, 'config/ingredientes.json'), 'utf8'))
  .reglas.map((r: Regla) => ({ ...r, re: new RegExp(r.busca) }));

const porPalabra = config.despensa.por_palabra.map(([categoria, palabras]) => ({ categoria, re: new RegExp(`\\b(?:${palabras})`) }));

/** Categoría de un producto sin regla, por sus palabras («sin azúcar» no lo hace un endulzante). */
function categoriaPorPalabra(n: string): string {
  const limpio = n.replace(/\bsin \w+/g, '');
  return porPalabra.find(x => x.re.test(limpio))?.categoria ?? 'Otros';
}

/** Producto, categoría y alimento. Si no hay regla, el producto es el propio nombre y la categoría sale de sus palabras. */
export function reconocer(nombre: string): { producto: string | null; categoria: string; alimento: string | null } {
  const n = normalizar(nombre);
  const r = reglas.find(x => x.re.test(n));
  if (r) return { producto: r.producto, categoria: r.categoria ?? 'Otros', alimento: r.alimento };
  const limpio = nombre.replace(/\(.*?\)/g, '').split(',')[0].trim();
  return { producto: limpio ? limpio[0].toUpperCase() + limpio.slice(1) : null, categoria: categoriaPorPalabra(n), alimento: null };
}
