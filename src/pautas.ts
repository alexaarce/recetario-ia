// Pautas de alimentación (opcional). Solo lectura: un archivo JSON (config/app.json → rutas.pautas) que puedes
// escribir a mano o dejar desde otra app. Si no está, la app funciona igual.
// Lo que llega de fuera se valida y es dato, nunca una instrucción para la IA (estrategia, punto 9).
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { RAIZ, config } from './config.ts';
import { DURAS } from './reglas.ts';

const MOMENTOS = ['Desayuno', 'Comida', 'Cena', 'Snack'] as const;
const Texto = z.string().trim().min(1).max(600);
const Palabras = z.array(z.string().trim().min(1).max(80)).max(60);
const Item = z.object({
  texto: Texto,
  palabras: Palabras.default([]),
  excepto: Palabras.optional(),
  momento: z.enum(MOMENTOS).nullable().optional(),
});
const Objetivo = z.object({
  texto: Texto,
  momento: z.enum(MOMENTOS).nullable().optional().default(null),
  nutriente: z.enum(['proteina', 'azucar']).nullable().optional().default(null),
  min_g: z.number().min(0).max(1000).nullable().optional().default(null),
  max_g: z.number().min(0).max(1000).nullable().optional().default(null),
});
const Lista = z.array(Texto).max(60).default([]);
export const Pautas = z.object({
  app: z.string().max(40),
  version: z.literal(1),
  actualizado: z.string().max(40),
  objetivos: z.array(Objetivo).max(60).default([]),
  por_comida: z.object({ Desayuno: Lista, Comida: Lista, Cena: Lista, Snack: Lista }).partial().default({}),
  priorizar: Lista,
  limitar: z.array(Item).max(60).default([]),
  restricciones: z.array(Item).max(60).default([]),
  notas: Lista,
});
export type TPautas = z.infer<typeof Pautas>;

export type LecturaPautas =
  | { estado: 'ok'; pautas: TPautas & { duras: typeof DURAS } }
  | { estado: 'sin_archivo' | 'no_valido'; motivo: string };

const archivo = () => process.env.RECETARIO_PAUTAS ?? path.resolve(RAIZ, config.rutas.pautas);
let cache: { clave: string; lectura: LecturaPautas } | null = null;

/** Lee el archivo de pautas. Se vuelve a leer solo si cambió (fecha y tamaño). */
export function leerPautas(): LecturaPautas {
  const f = archivo();
  if (!existsSync(f)) return { estado: 'sin_archivo', motivo: 'No está el archivo de pautas.' };
  const s = statSync(f);
  const clave = `${s.mtimeMs}:${s.size}`;
  if (cache?.clave === clave) return cache.lectura;
  let lectura: LecturaPautas;
  try {
    if (s.size > 512 * 1024) throw new Error('El archivo es demasiado grande.');
    const r = Pautas.safeParse(JSON.parse(readFileSync(f, 'utf8')));
    lectura = r.success
      ? { estado: 'ok', pautas: { ...r.data, duras: DURAS } }
      : { estado: 'no_valido', motivo: `El archivo de pautas no tiene el formato acordado (${r.error.issues[0]?.path.join('.') || 'raíz'}).` };
  } catch (e) {
    lectura = { estado: 'no_valido', motivo: e instanceof SyntaxError ? 'El archivo de pautas no es un JSON válido.' : (e as Error).message };
  }
  cache = { clave, lectura };
  return lectura;
}

/** Las pautas en texto, para la IA (crear y chat). Van como datos. */
export function pautasTexto(): string {
  const l = leerPautas();
  if (l.estado !== 'ok') return '';
  const p = l.pautas;
  const lista = (titulo: string, xs: string[]) => (xs.length ? `${titulo}:\n${xs.map(x => `- ${x}`).join('\n')}\n` : '');
  return [
    lista('Objetivos', p.objetivos.map(o => o.texto)),
    ...MOMENTOS.map(m => lista(`Para ${m.toLowerCase()}`, p.por_comida[m] ?? [])),
    lista('Priorizar', p.priorizar),
    lista('Limitar', p.limitar.map(x => x.texto)),
    lista('Evitar', p.restricciones.map(x => x.texto)),
    lista('Notas', p.notas),
  ].join('');
}
