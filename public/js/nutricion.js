// Estimación de proteína y azúcar por ración (estrategia 5.7). Se calcula al abrir la receta, no se guarda.
import { leerMedida } from './escalar.js';

const CDTA_POR = { taza: 48, cda: 3, cdta: 1 };

/** Gramos de un ingrediente: los suyos, o los de su medida casera según la tabla. null si no se sabe. */
export function gramosDe(ing, alimento) {
  if (ing.gramos != null) return ing.gramos;
  if (!alimento || !ing.medida) return null;
  if (/pizca/i.test(ing.medida)) return 0.5;
  const m = leerMedida(ing.medida);
  if (!m || m.numero == null) return null;
  const gp = alimento.g_por ?? {};
  if (m.unidad) {
    if (gp[m.unidad] != null) return m.numero * gp[m.unidad];
    // Si hay gramos por cdta o cda, se pasa de una a otra.
    for (const [u, g] of Object.entries(gp)) if (CDTA_POR[u]) return m.numero * CDTA_POR[m.unidad] / CDTA_POR[u] * g;
    return null;
  }
  return gp.unidad != null ? m.numero * gp.unidad : null;
}

/**
 * @param receta    receta con ingredientes y raciones
 * @param tabla     { alimentos } de config/nutricion-usda.json
 * @param etiquetas { [producto]: { proteina, azucar } } por 100 g, de las etiquetas de tus productos (mandan sobre la tabla)
 * @returns { proteina, azucar, faltan: [nombres], usaEtiqueta } por ración, o null si no hay raciones
 */
export function estimar(receta, tabla, etiquetas = {}) {
  const raciones = receta.raciones;
  if (!raciones || !(receta.ingredientes ?? []).length) return null;
  let proteina = 0, azucar = 0, usaEtiqueta = false;
  const faltan = [];
  for (const ing of receta.ingredientes) {
    if (ing.opcional) continue;
    const etiqueta = ing.producto ? etiquetas[ing.producto] : null;
    const alimento = ing.alimento ? tabla.alimentos[ing.alimento] : null;
    const valores = etiqueta ?? alimento;
    // Lo que no tiene proteína ni azúcar (agua, aceite, sal, bicarbonato) no hace falta pesarlo.
    if (valores && valores.proteina === 0 && valores.azucar === 0) continue;
    const g = gramosDe(ing, etiqueta?.g_por ? { g_por: etiqueta.g_por } : alimento);
    if (!valores || valores.proteina == null || valores.azucar == null || g == null) { faltan.push(ing.nombre); continue; }
    if (etiqueta) usaEtiqueta = true;
    proteina += (g * valores.proteina) / 100;
    azucar += (g * valores.azucar) / 100;
  }
  return { proteina: proteina / raciones, azucar: azucar / raciones, faltan, usaEtiqueta };
}

/** «≈ 3 g» con medio gramo de precisión por debajo de 10. */
export const redondear = n => (n < 10 ? Math.round(n * 2) / 2 : Math.round(n)).toString().replace('.', ',');
