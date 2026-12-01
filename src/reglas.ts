// Reglas que comprueba la app, no la IA (config/reglas.json):
// - «prohibidos»: lo que propone la IA nunca se guarda si lleva algo de esa lista.
// - «avisar»: la receta lleva siempre un aviso, aunque la IA no lo ponga.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { RAIZ } from './config.ts';
import { normalizar } from './almacen.ts';

type Regla = { id: string; texto: string; palabras: string[]; excepto?: string[] };
type ReglaLista = Regla & { re: RegExp | null; reExcepto: RegExp | null };

const escaparRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Palabras (o frases) sueltas, también en plural: «gamba» encuentra «gambas». */
const patron = (palabras: string[] = []) =>
  (palabras.length ? new RegExp(`\\b(?:${palabras.map(p => escaparRe(normalizar(p))).join('|')})(?:e?s)?\\b`) : null);
const preparar = (xs: Regla[] = []): ReglaLista[] => xs.map(x => ({ ...x, re: patron(x.palabras), reExcepto: patron(x.excepto) }));

const archivo = JSON.parse(readFileSync(path.join(RAIZ, 'config/reglas.json'), 'utf8')) as { prohibidos?: Regla[]; avisar?: Regla[] };
const PROHIBIDOS = preparar(archivo.prohibidos);
const AVISAR = preparar(archivo.avisar);

/** Con qué empieza un aviso de «avisar»: así se reconoce para recalcularlo al guardar. */
export const PREFIJO_AVISO = 'Ojo, lleva ';

/** Las reglas prohibidas en el formato de las pautas, para el «Encaja» (siempre «No encaja»). */
export const DURAS = PROHIBIDOS.map(p => ({ texto: p.texto, palabras: p.palabras, ...(p.excepto ? { excepto: p.excepto } : {}) }));

const choca = (reglas: ReglaLista[], nombres: string[]) =>
  nombres.flatMap(n => reglas.filter(r => r.re?.test(n) && !r.reExcepto?.test(n)).map(r => ({ nombre: n, regla: r.id, texto: r.texto })));

/** Lo que una lista de ingredientes rompe (prohibidos) o tiene que avisar. */
export function revisar(ingredientes: { nombre: string; opcional?: boolean }[]) {
  const nombres = ingredientes.map(i => normalizar(i.nombre));
  return { prohibidos: choca(PROHIBIDOS, nombres), avisar: choca(AVISAR, nombres) };
}

/** Texto para pedir a la IA que corrija, o null si cumple. */
export function problemaReglas(ingredientes: { nombre: string }[]): string | null {
  const fallos = revisar(ingredientes).prohibidos.map(x => `«${x.nombre}» rompe «${x.texto}»`);
  return fallos.length ? `Rompe las reglas del recetario: ${fallos.join('; ')}. Cámbialo por una alternativa que las cumpla.` : null;
}

/** Avisos de «avisar» para añadir siempre, aunque la IA no los ponga. Un texto o null. */
export function avisoReglas(ingredientes: { nombre: string }[]): string | null {
  const porRegla = new Map<string, Set<string>>();
  for (const x of revisar(ingredientes).avisar) porRegla.set(x.texto, (porRegla.get(x.texto) ?? new Set()).add(x.nombre));
  const partes = [...porRegla].map(([texto, nombres]) => `${texto} (${[...nombres].join(', ')})`);
  return partes.length ? `${PREFIJO_AVISO}${partes.join('; ')}.` : null;
}
