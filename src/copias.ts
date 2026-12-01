// Copia diaria dentro del PC (modelo de datos común, 2.9): datos/copias/recetario-AAAA-MM-DD/.
// Se hace al arrancar o antes del primer guardado del día, así que guarda cómo estaba todo antes de ese día.
// La copia fuera del PC es la semanal de Windows; la app no monta otra.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';
import { enDatos, renombrar } from './almacen.ts';
import { conBloqueo } from './bloqueo.ts';
import { diaLocal } from './raciones.ts';

/** Solo lo que está en esta lista se copia: nunca credenciales, ni capturas temporales, ni fotos. */
const SE_COPIA = ['recetas', 'personal', 'chats', 'nutricion', 'papelera', 'despensa.json', 'compra.json', 'plan.json', 'consumo-ia.jsonl', 'ids-usados.json'];
const NOMBRE = /^recetario-\d{4}-\d{2}-\d{2}$/;

export const carpetaCopias = () => enDatos('copias');

/** Copia los .json y .jsonl de `origen` (archivo o carpeta). Devuelve cuántos. */
function copiar(origen: string, destino: string): number {
  if (!existsSync(origen)) return 0;
  if (statSync(origen).isDirectory()) return readdirSync(origen).reduce((n, f) => n + copiar(path.join(origen, f), path.join(destino, f)), 0);
  if (!/\.jsonl?$/.test(origen)) return 0;
  mkdirSync(path.dirname(destino), { recursive: true });
  copyFileSync(origen, destino);
  return 1;
}

/** Quita las copias más viejas que pasen de `guardar`. Solo toca carpetas con nombre de copia. */
export function quitarAntiguas(carpeta: string, guardar: number): string[] {
  const sobran = readdirSync(carpeta).filter(f => NOMBRE.test(f)).sort().reverse().slice(Math.max(1, guardar));
  for (const f of sobran) rmSync(path.join(carpeta, f), { recursive: true, force: true });
  return sobran;
}

export type Copia = { estado: 'hecha' | 'ya_estaba' | 'sin_datos'; carpeta: string; archivos: number };

/** La copia de ese día, si aún no existe. */
export function copiarDelDia(dia = diaLocal(new Date().toISOString()), ajustes = config.copias): Copia {
  return conBloqueo(() => {
    const destino = path.join(carpetaCopias(), `recetario-${dia}`);
    if (existsSync(destino)) return { estado: 'ya_estaba', carpeta: destino, archivos: 0 };
    // A una carpeta temporal y luego se renombra: si se corta, no queda una copia a medias con nombre de buena.
    const tmp = `${destino}.${process.pid}.tmp`;
    rmSync(tmp, { recursive: true, force: true });
    const archivos = SE_COPIA.reduce((n, x) => n + copiar(enDatos(x), path.join(tmp, x)), 0);
    if (!archivos) return { estado: 'sin_datos', carpeta: destino, archivos };
    renombrar(tmp, destino);
    if (ajustes.borrar_antiguas) quitarAntiguas(carpetaCopias(), ajustes.guardar);
    return { estado: 'hecha', carpeta: destino, archivos };
  });
}

/** Para la app: un fallo de la copia se avisa en el registro, pero no impide guardar. */
export function copiaSinFallar() {
  try { copiarDelDia(); } catch (e) { console.error(`[aviso] No se pudo hacer la copia del día: ${(e as Error).message}`); }
}
