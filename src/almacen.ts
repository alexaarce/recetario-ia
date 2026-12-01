// Lectura y escritura de los datos en JSON (datos/). Escritura segura: primero a un temporal, se asegura en disco
// y se renombra, para que un corte a medias no deje un archivo roto.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ruta } from './config.ts';

export const carpetaDatos = () => ruta('datos');
export const enDatos = (...partes: string[]) => path.join(carpetaDatos(), ...partes);

export function leer<T>(archivo: string, siNoExiste: T): T {
  if (!existsSync(archivo)) return siNoExiste;
  return JSON.parse(readFileSync(archivo, 'utf8')) as T;
}

/** Espera sin ceder el turno (solo para reintentos muy cortos). */
export const esperar = (ms: number) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

/** Renombra; si Windows tiene el archivo cogido un momento (antivirus, copia), reintenta. */
export function renombrar(de: string, a: string) {
  for (let intento = 1; ; intento++) {
    try { return renameSync(de, a); } catch (e) {
      if (intento >= 6 || !['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e;
      esperar(intento * 40);
    }
  }
}

/** Escribe cualquier archivo de datos (JSON o foto) pasando por un temporal. */
export function escribirArchivo(archivo: string, contenido: string | Buffer) {
  mkdirSync(path.dirname(archivo), { recursive: true });
  const tmp = `${archivo}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, contenido, { flush: true });
    renombrar(tmp, archivo);
  } catch (e) {
    rmSync(tmp, { force: true }); // el original queda como estaba
    throw e;
  }
}

export function escribir(archivo: string, datos: unknown) {
  escribirArchivo(archivo, JSON.stringify(datos, null, 2) + '\n');
}

export function listarJson(carpeta: string): string[] {
  if (!existsSync(carpeta)) return [];
  return readdirSync(carpeta).filter(f => f.endsWith('.json')).map(f => path.join(carpeta, f));
}

/** Minúsculas y sin tildes, para comparar nombres. */
export const normalizar = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

export const slug = (s: string) => normalizar(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

export const hoyISO = () => new Date().toISOString();
