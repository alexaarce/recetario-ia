// Raciones exportadas: salida/raciones/AAAA-MM-DD.json, para que otra app (por ejemplo, de salud) las lea.
// Una ración por comida del plan de ese día. «cocinada» si ese día apuntó «Cómo me salió» de esa receta.
// Lo que sale del plan no se borra: queda como «cancelada».
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { RAIZ, config, ruta } from './config.ts';
import { enDatos, escribir, leer, listarJson, slug } from './almacen.ts';
import { leerPlan } from './plan.ts';
import { estimar } from '../public/js/nutricion.js';

type Racion = {
  id: string; estado: 'planeada' | 'cocinada' | 'cancelada'; momento: string | null; hora: string | null;
  receta: string; racion: string; proteina_g: number | null; azucar_g: number | null; fuente: string; ingredientes_sin_dato: number | null;
};

const USUARIO = 'local'; // La versión local tiene un solo usuario.
/** Fecha local (AAAA-MM-DD) de una marca ISO. */
export const diaLocal = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const un = (n: number) => Math.round(n * 10) / 10;

/** Reescribe el archivo de ese día, si cambió algo. */
export function escribirRaciones(dia: string) {
  const comidas = leerPlan().dias[dia] ?? {};
  const recetas = new Map(listarJson(enDatos('recetas')).map(f => leer<any>(f, null)).filter(Boolean).map(r => [r.id, r]));
  const hechas = leer<{ hechas: { receta: string; fecha: string }[] }>(enDatos('personal', `${USUARIO}.json`), { hechas: [] }).hechas
    .filter(h => diaLocal(h.fecha) === dia);
  const tabla = JSON.parse(readFileSync(path.join(RAIZ, 'config/nutricion-usda.json'), 'utf8'));
  const etiquetas = leer(enDatos('nutricion', 'etiquetas.json'), {});

  const ahora: Racion[] = config.recetas.momentos.filter(m => comidas[m]).map(m => {
    const c = comidas[m];
    const r = recetas.get(c.receta);
    const est = r ? estimar(r, tabla, etiquetas) : null;
    return {
      id: `${dia}-${slug(m)}-${c.receta}`,
      estado: hechas.some(h => h.receta === c.receta) ? 'cocinada' : 'planeada',
      momento: m, hora: null,
      receta: r?.nombre ?? '(receta borrada)',
      racion: r?.raciones ? `1 ración (1/${r.raciones} de la receta)` : '1 ración (la receta no dice cuántas salen)',
      proteina_g: est ? un(est.proteina) : null,
      azucar_g: est ? un(est.azucar) : null,
      fuente: est
        ? `Estimación por ingredientes: tabla USDA${est.usaEtiqueta ? ' y etiquetas de sus productos' : ''}${est.faltan.length ? ` (sin dato: ${est.faltan.join(', ')})` : ''}`
        : 'Sin estimación: la receta no tiene raciones o ingredientes',
      ingredientes_sin_dato: est ? est.faltan.length : null,
    };
  });

  const archivo = path.join(ruta('salida'), 'raciones', `${dia}.json`);
  const antes = leer<{ raciones: Racion[] }>(archivo, { raciones: [] }).raciones;
  const canceladas = antes.filter(x => !ahora.some(y => y.id === x.id)).map(x => ({ ...x, estado: 'cancelada' as const }));
  const raciones = [...ahora, ...canceladas];
  if (!raciones.length || JSON.stringify(raciones) === JSON.stringify(antes)) return;
  escribir(archivo, { app: 'recetario', version: 1, fecha: dia, actualizado: new Date().toISOString(), raciones });
}

/** Al cambiar una receta o al arrancar: los días del plan desde hoy en adelante (las estimaciones pueden cambiar). */
export function refrescarRaciones(desde = diaLocal(new Date().toISOString())) {
  for (const dia of Object.keys(leerPlan().dias).filter(d => d >= desde)) escribirRaciones(dia);
}
