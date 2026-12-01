// Validación de lo que entra por la API. Si algo no cumple, se lanza ErrorDatos con un mensaje en una frase.
export class ErrorDatos extends Error {}

export function texto(v: unknown, campo: string, max = 200, obligatorio = false): string {
  if (v == null || v === '') { if (obligatorio) throw new ErrorDatos(`Falta ${campo}.`); return ''; }
  if (typeof v !== 'string') throw new ErrorDatos(`${campo} no es un texto.`);
  const t = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  if (t.length > max) throw new ErrorDatos(`${campo} es demasiado largo (máximo ${max} caracteres).`);
  if (obligatorio && !t) throw new ErrorDatos(`Falta ${campo}.`);
  return t;
}

export function numero(v: unknown, campo: string, min: number, max: number): number | null {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < min || n > max) throw new ErrorDatos(`${campo} tiene que ser un número entre ${min} y ${max}.`);
  return n;
}

export function opcion<T extends string>(v: unknown, campo: string, opciones: readonly T[], vacio = false): T | null {
  if ((v == null || v === '') && vacio) return null;
  if (!opciones.includes(v as T)) throw new ErrorDatos(`${campo} no es válido.`);
  return v as T;
}

export function lista<T>(v: unknown, campo: string, max: number, cada: (x: unknown, i: number) => T): T[] {
  if (v == null) return [];
  if (!Array.isArray(v)) throw new ErrorDatos(`${campo} tiene que ser una lista.`);
  if (v.length > max) throw new ErrorDatos(`${campo}: como mucho ${max}.`);
  return v.map(cada);
}

export function objeto(v: unknown, campo: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ErrorDatos(`${campo} no tiene la forma esperada.`);
  return v as Record<string, unknown>;
}

export const siNo = (v: unknown) => v === true;

/** Identificadores de archivo: solo minúsculas, números y guiones. */
export function id(v: unknown, campo = 'id'): string {
  if (typeof v !== 'string' || !/^[a-z0-9][a-z0-9-]{0,80}$/.test(v)) throw new ErrorDatos(`${campo} no es válido.`);
  return v;
}
