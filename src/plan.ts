// Plan semanal (fase 2): qué receta va en cada comida de cada día.
// Cada cambio deja en salida/plan/semana-AAAA-SS.json el plan de esa semana, para leerlo desde otra app (agenda).
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { config, ruta, version } from './config.ts';
import { enDatos, escribir, hoyISO, leer, listarJson } from './almacen.ts';
import { ErrorDatos, id, numero, opcion } from './validar.ts';
import { diaLocal, escribirRaciones } from './raciones.ts';

type Comida = { receta: string; escala: number };
type Plan = { dias: Record<string, Record<string, Comida>> };
type RecetaMin = { id: string; nombre: string; momento: string | null; prep_min: number | null; coccion_min: number | null; raciones: number | null };

const archivoPlan = () => enDatos('plan.json');
export const leerPlan = () => leer<Plan>(archivoPlan(), { dias: {} });

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
export function fecha(v: unknown, campo = 'La fecha'): string {
  if (typeof v !== 'string' || !RE_FECHA.test(v) || Number.isNaN(Date.parse(`${v}T12:00:00Z`))) throw new ErrorDatos(`${campo} no es válida.`);
  return v;
}

const aDate = (f: string) => new Date(`${f}T12:00:00Z`);
const aTexto = (d: Date) => d.toISOString().slice(0, 10);
export const sumarDias = (f: string, n: number) => { const d = aDate(f); d.setUTCDate(d.getUTCDate() + n); return aTexto(d); };
/** Lunes de la semana de esa fecha. */
export const lunesDe = (f: string) => { const d = aDate(f); return sumarDias(f, -((d.getUTCDay() + 6) % 7)); };
export const diasDeSemana = (lunes: string) => Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));

/** Semana ISO 8601: «2026-46». */
export function semanaISO(f: string): string {
  const d = aDate(f);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)); // jueves de esa semana
  const enero4 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const n = 1 + Math.round(((d.getTime() - enero4.getTime()) / 86_400_000 - 3 + ((enero4.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-${String(n).padStart(2, '0')}`;
}

/** Escribe el archivo de la semana. Solo lo que hace falta para una agenda: nada de salud. */
export function escribirSalida(lunes: string, plan: Plan, recetas: Map<string, RecetaMin>) {
  const dias = diasDeSemana(lunes).map(f => ({
    fecha: f,
    comidas: config.recetas.momentos
      .filter(m => plan.dias[f]?.[m])
      .map(m => {
        const c = plan.dias[f][m];
        const r = recetas.get(c.receta);
        const minutos = r ? (r.prep_min ?? 0) + (r.coccion_min ?? 0) : null;
        return { momento: m, receta: r?.nombre ?? '(receta borrada)', receta_id: c.receta, escala: c.escala, minutos: minutos || null };
      }),
  }));
  const salida = {
    app: 'recetario', version, generado: hoyISO(), actualizado: hoyISO(),
    semana: semanaISO(lunes), desde: lunes, hasta: sumarDias(lunes, 6),
    dias,
  };
  escribir(path.join(ruta('salida'), 'plan', `semana-${semanaISO(lunes)}.json`), salida);
}

/** Rehace los archivos de esta semana y la siguiente (aunque estén vacías) y los de las posteriores con comidas. */
export function refrescarSalida(hoy = diaLocal(new Date().toISOString())) {
  const plan = leerPlan();
  const esta = lunesDe(hoy);
  const semanas = new Set([esta, sumarDias(esta, 7), ...Object.keys(plan.dias).map(lunesDe).filter(l => l > esta)]);
  const recetas = new Map(listarJson(enDatos('recetas')).map(f => leer<RecetaMin | null>(f, null)).filter(r => r !== null).map(r => [r.id, r]));
  for (const lunes of semanas) escribirSalida(lunes, plan, recetas);
}

function json(res: ServerResponse, estado: number, datos: unknown) {
  res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(datos));
}

/** Plan de una semana: { desde, dias: { fecha: { momento: comida } } } */
function semana(plan: Plan, lunes: string) {
  return { desde: lunes, semana: semanaISO(lunes), dias: Object.fromEntries(diasDeSemana(lunes).map(f => [f, plan.dias[f] ?? {}])) };
}

/**
 * Rutas /api/plan…
 *   GET    /api/plan?desde=AAAA-MM-DD           semana que contiene esa fecha
 *   PUT    /api/plan/<fecha>/<momento>  {receta, escala}
 *   DELETE /api/plan/<fecha>/<momento>
 *   POST   /api/plan/copiar  {desde}            rellena los huecos vacíos con la semana anterior
 */
export function atenderPlan(
  req: IncomingMessage, res: ServerResponse, partes: string[], url: URL,
  cuerpo: () => Record<string, unknown>, recetas: () => Map<string, RecetaMin>,
) {
  const metodo = req.method ?? 'GET';
  const [, , b, c] = partes; // ['api', 'plan', b, c]
  const plan = leerPlan();

  if (!b && metodo === 'GET') {
    const lunes = lunesDe(fecha(url.searchParams.get('desde') ?? hoyISO().slice(0, 10)));
    return json(res, 200, semana(plan, lunes));
  }

  if (b === 'copiar' && metodo === 'POST') {
    const lunes = lunesDe(fecha(cuerpo().desde));
    let n = 0;
    for (const f of diasDeSemana(lunes)) {
      const antes = plan.dias[sumarDias(f, -7)] ?? {};
      for (const [m, comida] of Object.entries(antes)) {
        plan.dias[f] ??= {};
        if (!plan.dias[f][m] && recetas().has(comida.receta)) { plan.dias[f][m] = { ...comida }; n++; }
      }
    }
    escribir(archivoPlan(), plan);
    escribirSalida(lunes, plan, recetas());
    diasDeSemana(lunes).forEach(escribirRaciones);
    return json(res, 200, { copiadas: n, ...semana(plan, lunes) });
  }

  if (b && c) {
    const f = fecha(b);
    const momento = opcion(decodeURIComponent(c), 'El momento', config.recetas.momentos)!;
    if (metodo === 'PUT') {
      const o = cuerpo();
      const receta = id(o.receta, 'receta');
      if (!recetas().has(receta)) return json(res, 404, { error: 'Esa receta no existe.' });
      plan.dias[f] ??= {};
      plan.dias[f][momento] = { receta, escala: numero(o.escala, 'La escala', 0.25, 10) ?? 1 };
    } else if (metodo === 'DELETE') {
      if (plan.dias[f]) { delete plan.dias[f][momento]; if (!Object.keys(plan.dias[f]).length) delete plan.dias[f]; }
    } else return json(res, 405, { error: 'No permitido.' });
    escribir(archivoPlan(), plan);
    escribirSalida(lunesDe(f), plan, recetas());
    escribirRaciones(f);
    return json(res, 200, semana(plan, lunesDe(f)));
  }

  return json(res, 404, { error: 'No existe.' });
}
