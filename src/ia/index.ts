// La única puerta a la IA: límite diario, prompts de config/prompts/, validación con Zod, un reintento y registro de consumo.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { z } from 'zod';
import { RAIZ, config } from '../config.ts';
import { enDatos } from '../almacen.ts';
import { aJsonSchema } from './esquemas.ts';
import { ErrorIA, llamar, modelo, proveedor } from './proveedores.ts';

export { ErrorIA } from './proveedores.ts';

const archivoConsumo = () => enDatos('consumo-ia.jsonl');
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Llamadas de hoy (cada llamada al modelo cuenta, también los reintentos). */
export function usadasHoy(): number {
  if (!existsSync(archivoConsumo())) return 0;
  const hoy = hoyLocal();
  return readFileSync(archivoConsumo(), 'utf8').split('\n').filter(l => l.includes(`"dia":"${hoy}"`)).length;
}

export const estadoIA = () => ({ usadas: usadasHoy(), limite: config.ia.peticiones_dia, proveedor: proveedor(), modelo: modelo() });

function apuntar(tarea: string, r: { modelo: string; entrada: number | null; salida: number | null } | null, ok: boolean, ms: number, motivo: string | null = null) {
  mkdirSync(path.dirname(archivoConsumo()), { recursive: true });
  // Solo números: nada del contenido de la petición (son datos de salud).
  appendFileSync(archivoConsumo(), JSON.stringify({
    fecha: new Date().toISOString(), dia: hoyLocal(), app: 'recetario', tarea, proveedor: proveedor(),
    modelo: r?.modelo ?? modelo(), tokens_entrada: r?.entrada ?? null, tokens_salida: r?.salida ?? null, ok, ms,
    ...(motivo ? { motivo } : {}),
  }) + '\n');
}

/** Instrucciones fijas: la voz (voz.md) y las de la tarea (config/prompts/<tarea>.md). */
export function instrucciones(tarea: string): string {
  const leerPrompt = (f: string) => readFileSync(path.join(RAIZ, 'config', 'prompts', f), 'utf8');
  return `${leerPrompt('voz.md')}\n\n---\n\n${leerPrompt(`${tarea}.md`)}`;
}

/**
 * Pide algo a la IA y devuelve la respuesta ya validada.
 * @param comprobar  revisión extra de la app (por ejemplo, las reglas de config/reglas.json). Devuelve un texto si hay que corregir.
 */
export async function pedir<T>(opts: {
  tarea: string; texto: string; esquema: z.ZodType<T>; imagenes?: string[]; carpetaImagenes?: string;
  comprobar?: (r: T) => string | null;
}): Promise<T> {
  const sistema = instrucciones(opts.tarea);
  const esquemaJson = aJsonSchema(opts.esquema);
  let texto = opts.texto;
  for (let intento = 1; intento <= 2; intento++) {
    if (usadasHoy() >= config.ia.peticiones_dia) throw new ErrorIA(`Has llegado al límite de ${config.ia.peticiones_dia} peticiones de hoy. Mañana vuelve a estar disponible.`);
    const t0 = Date.now();
    let r;
    try { r = await llamar({ tarea: opts.tarea, sistema, texto, esquemaJson, imagenes: opts.imagenes, carpetaImagenes: opts.carpetaImagenes }); }
    catch (e) { apuntar(opts.tarea, null, false, Date.now() - t0); throw e instanceof ErrorIA ? e : new ErrorIA('La IA no respondió. Vuelve a intentarlo.'); }
    const v = opts.esquema.safeParse(r.datos);
    const problema = v.success ? opts.comprobar?.(v.data) ?? null : `La respuesta no cumplía el formato: ${v.error.issues.slice(0, 3).map(i => `${i.path.join('.')}: ${i.message}`).join('; ')}`;
    // El motivo guarda solo qué campo falló (por ejemplo «formato: adaptada.avisos.4»), nunca el contenido.
    const motivo = !v.success ? `formato: ${v.error.issues.slice(0, 3).map(i => `${i.path.join('.')} (${i.code})`).join(', ')}` : problema ? 'reglas' : null;
    apuntar(opts.tarea, r, !problema, Date.now() - t0, motivo);
    if (!problema) return (v as { data: T }).data;
    if (intento === 2) throw new ErrorIA(v.success ? problema : 'La IA no devolvió una respuesta válida. Vuelve a intentarlo.');
    texto = `${opts.texto}\n\n## Corrige tu respuesta anterior\n${problema}`;
  }
  throw new ErrorIA('La IA no devolvió una respuesta válida.');
}
