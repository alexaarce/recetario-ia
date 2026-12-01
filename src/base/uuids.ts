// Ids de la base: UUID. Los datos en JSON usan otros ids (el slug de una receta o un producto, 12 caracteres
// hexadecimales en la compra y en «Cómo me salió»). Para pasar de uno a otro sin tabla de equivalencias,
// el UUID se calcula a partir del id antiguo (UUID versión 5, RFC 9562): el mismo id da siempre el mismo UUID.
// Así una receta borrada que sigue citada en el plan o en el chat tiene el mismo UUID en todas partes.
import { createHash } from 'node:crypto';

// Espacio de nombres propio del Recetario (un UUID fijo, elegido al azar una vez).
const ESPACIO = Buffer.from('6f1c2a9e4b7d4e0f8a3c5d2e1b0f9a87', 'hex');

/** UUID estable para el id antiguo `clave` de la clase `clase` (recetas, productos, compras, cocinadas). */
export function uuidDe(clase: string, clave: string): string {
  const h = createHash('sha1').update(ESPACIO).update(`${clase}:${clave}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50; // versión 5
  h[8] = (h[8] & 0x3f) | 0x80; // variante RFC
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

export const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
