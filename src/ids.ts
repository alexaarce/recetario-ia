// Un id nunca se reutiliza (modelo de datos común, 2.1): datos/ids-usados.json recuerda los que ya se dieron o
// se borraron. Así una receta nueva no hereda el historial, el chat ni los huecos del plan de otra borrada.
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { enDatos, escribir, leer } from './almacen.ts';

type Clase = 'recetas' | 'productos';
type Registro = Record<Clase, string[]>;

const archivo = () => enDatos('ids-usados.json');
const leerRegistro = (): Registro => ({ recetas: [], productos: [], ...leer<Partial<Registro>>(archivo(), {}) });

export function apuntarId(clase: Clase, usado: string) {
  const r = leerRegistro();
  if (r[clase].includes(usado)) return;
  r[clase].push(usado);
  escribir(archivo(), r);
}

/** Rastros de una receta, esté activa o borrada. */
function recetaConRastro(rid: string): boolean {
  if (existsSync(enDatos('recetas', `${rid}.json`)) || existsSync(enDatos('fotos', rid))) return true;
  const papelera = enDatos('papelera');
  return existsSync(papelera) && readdirSync(papelera).some(f => f.startsWith(`${rid}.`));
}

/** Un id libre a partir de `base` (con un sufijo si ya se usó alguna vez). Queda apuntado. */
export function idNuevo(clase: Clase, base: string, enUso: string[] = []): string {
  const usados = new Set([...leerRegistro()[clase], ...enUso]);
  const libre = (x: string) => !usados.has(x) && !(clase === 'recetas' && recetaConRastro(x));
  let nuevo = base || randomBytes(6).toString('hex');
  while (!libre(nuevo)) nuevo = `${base ? `${base}-` : ''}${randomBytes(base ? 2 : 6).toString('hex')}`;
  apuntarId(clase, nuevo);
  return nuevo;
}
