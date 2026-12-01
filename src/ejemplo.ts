// Datos de ejemplo. En el primer arranque, si no hay ninguna receta en datos/recetas, se cargan las de
// data/ejemplo/recetas.json (inventadas) y una despensa pequeña. Nunca pisa recetas que ya existan.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { config, ruta } from './config.ts';
import { enDatos, escribir, hoyISO, listarJson, slug } from './almacen.ts';
import { apuntarId } from './ids.ts';
import { reconocer } from './ingredientes.ts';
import { avisoReglas } from './reglas.ts';
import { USUARIO } from './acceso.ts';

type IngEjemplo = { nombre: string; gramos?: number; medida?: string; grupo?: string; opcional?: boolean; ml?: boolean };
type RecetaEjemplo = {
  nombre: string; momento: string; categoria: string; estado?: string; raciones: number; prep_min: number; coccion_min: number;
  dificultad: number; equipo: string[]; resumen?: string; ingredientes: IngEjemplo[]; pasos: string[]; notas?: string[]; por_que?: string[];
};
type Ejemplo = { recetas: RecetaEjemplo[]; despensa?: { nombre: string; categoria: string; estado: 'siempre' | 'tengo' | 'acabo' }[] };

/** Carga los ejemplos si no hay recetas. Devuelve cuántas recetas cargó (0 si no hizo nada). */
export function cargarEjemploSiHaceFalta(forzar = false): number {
  if (!forzar && listarJson(enDatos('recetas')).length) return 0;
  const archivo = path.join(ruta('ejemplo'), 'recetas.json');
  if (!existsSync(archivo)) return 0;
  const ej: Ejemplo = JSON.parse(readFileSync(archivo, 'utf8'));
  let n = 0;
  for (const e of ej.recetas) {
    const id = slug(e.nombre);
    if (existsSync(enDatos('recetas', `${id}.json`))) continue;
    if (!config.recetas.categorias.includes(e.categoria)) throw new Error(`Categoría desconocida en el ejemplo: ${e.categoria}`);
    escribir(enDatos('recetas', `${id}.json`), {
      id, usuario: USUARIO, compartida_con: [], nombre: e.nombre, momento: e.momento, categoria: e.categoria,
      estado: e.estado ?? 'Probada', nota_estado: null, origen: 'Mía', version: 1, raciones: e.raciones,
      prep_min: e.prep_min, coccion_min: e.coccion_min, dificultad: e.dificultad, equipo: e.equipo,
      ...(e.resumen ? { resumen: e.resumen } : {}),
      avisos: [avisoReglas(e.ingredientes)].filter((a): a is string => !!a),
      ingredientes: e.ingredientes.map(i => {
        const r = reconocer(i.nombre);
        return {
          grupo: i.grupo ?? null, nombre: i.nombre, gramos: i.gramos ?? null, gramos_aprox: false, ml: i.ml ?? false,
          medida: i.medida ?? null, opcional: i.opcional ?? false, producto: r.producto, alimento: r.alimento,
        };
      }),
      pasos: e.pasos.map(texto => ({ texto })), por_que: e.por_que ?? [], secciones: [], notas: e.notas ?? [],
      historial: [], versiones: [], fuente: { tipo: 'mia', origen: 'Receta de ejemplo' }, fotos: [], editada: false, actualizado: hoyISO(),
    });
    apuntarId('recetas', id);
    n++;
  }
  if (ej.despensa && !existsSync(enDatos('despensa.json'))) {
    escribir(enDatos('despensa.json'), {
      categorias: config.despensa.categorias,
      productos: ej.despensa.map(p => ({ id: slug(p.nombre), ...p })),
    });
  }
  return n;
}
