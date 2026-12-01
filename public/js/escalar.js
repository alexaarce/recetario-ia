// Escalado de recetas: cantidades en gramos y en medidas de cocina (taza, cda, cdta, unidades).
// Se usa en el navegador y en las pruebas de Node. Sin dependencias.

const CDTA_POR = { taza: 48, cda: 3, cdta: 1 };
const FRACCIONES = [[0, ''], [1 / 4, '1/4'], [1 / 3, '1/3'], [1 / 2, '1/2'], [2 / 3, '2/3'], [3 / 4, '3/4']];

/** Normaliza el nombre de la unidad de cocina, o null si no es una. */
function unidadCocina(palabra) {
  const p = palabra.toLowerCase().replace(/\.$/, '');
  if (/^tazas?$/.test(p)) return 'taza';
  if (/^cdas?$|^cucharadas?$/.test(p)) return 'cda';
  if (/^cdtas?$|^cucharaditas?$/.test(p)) return 'cdta';
  return null;
}

function leerNumero(txt) {
  const t = txt.replace(',', '.');
  if (/^\d+\/\d+$/.test(t)) { const [a, b] = t.split('/').map(Number); return a / b; }
  return Number(t);
}

/** «1/2 taza», «1,5 cdas», «unos 4», «1 mediana», «1 pizca» → partes. */
export function leerMedida(medida) {
  if (!medida) return null;
  const m = medida.trim().match(/^(unos?|unas?)?\s*(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?)\s*(.*)$/i);
  if (!m) return { texto: medida, numero: null, unidad: null, resto: medida, aprox: false };
  let numero;
  if (/\s/.test(m[2].trim())) { const [e, f] = m[2].trim().split(/\s+/); numero = Number(e) + leerNumero(f); }
  else numero = leerNumero(m[2]);
  const resto = m[3].trim();
  const primera = resto.split(/\s+/)[0] ?? '';
  const unidad = unidadCocina(primera);
  return { texto: medida, numero, unidad, resto: unidad ? resto.slice(primera.length).trim() : resto, aprox: !!m[1] };
}

const plural = (n, uno, varios) => (n > 1 ? varios : uno);

/** Medio, uno y medio… para unidades sueltas. */
export function unidadesTexto(n) {
  const r = Math.round(n * 2) / 2;
  if (r === 0) return '½';
  const entero = Math.floor(r);
  return entero === 0 ? '½' : r % 1 ? `${entero} ½` : String(entero);
}

/** Cucharaditas totales → «1/3 taza + 1 cda», «2 cdas + 2 cdtas», «1/4 cdta». */
export function cocinaTexto(cdtas) {
  if (cdtas <= 0) return '';
  if (cdtas < 0.19) return 'una pizca';
  const partes = [];
  let resto = cdtas;
  if (resto >= 12 - 0.01) {
    const enteras = Math.floor((resto + 0.01) / 48);
    resto -= enteras * 48;
    let mejor = [0, ''];
    for (const f of FRACCIONES) if (f[0] * 48 <= resto + 0.26 && f[0] > mejor[0]) mejor = f;
    resto = Math.max(0, resto - mejor[0] * 48);
    const t = [enteras ? String(enteras) : '', mejor[1]].filter(Boolean).join(' ');
    if (t) partes.push(`${t} ${enteras > 1 || (enteras === 1 && mejor[1]) ? 'tazas' : 'taza'}`);
  }
  const cdas = Math.floor((resto + 0.01) / 3);
  resto -= cdas * 3;
  if (cdas) partes.push(`${cdas} ${plural(cdas, 'cda', 'cdas')}`);
  // Cucharaditas al cuarto más cercano.
  const q = Math.round(resto * 4) / 4;
  if (q >= 0.25) {
    const ent = Math.floor(q);
    const frac = { 0.25: '1/4', 0.5: '1/2', 0.75: '3/4' }[q - ent] ?? '';
    const t = [ent ? String(ent) : '', frac].filter(Boolean).join(' ');
    partes.push(`${t} ${q > 1 ? 'cdtas' : 'cdta'}`);
  }
  return partes.join(' + ') || 'una pizca';
}

/** Gramos redondeados: a 5 g desde 20 g; a 1 g por debajo. */
export function gramosTexto(g, aprox = false, ml = false) {
  const r = g >= 20 ? Math.round(g / 5) * 5 : Math.max(1, Math.round(g));
  return `${aprox ? '~' : ''}${r} ${ml ? 'ml' : 'g'}`;
}

/** Medida escalada en texto. Si no se puede escalar (pizca, texto libre), se deja igual. */
export function medidaEscalada(medida, factor) {
  if (!medida) return null;
  if (factor === 1) return medida;
  const m = leerMedida(medida);
  if (!m || m.numero === null || !Number.isFinite(m.numero)) return medida;
  if (/pizca/i.test(m.resto)) return medida;
  const pre = m.aprox ? 'unos ' : '';
  if (m.unidad) return pre + cocinaTexto(m.numero * CDTA_POR[m.unidad] * factor) + (m.resto ? ` ${m.resto}` : '');
  return pre + unidadesTexto(m.numero * factor) + (m.resto ? ` ${m.resto}` : '');
}

/** Ingrediente escalado: { cantidad (texto principal), medida (texto secundario) }. */
export function escalarIngrediente(ing, factor) {
  // A su tamaño, la cantidad sale como está escrita; solo al escalar se redondea.
  const gramos = ing.gramos == null ? null
    : factor === 1 ? `${ing.gramos_aprox ? '~' : ''}${String(ing.gramos).replace('.', ',')} ${ing.ml ? 'ml' : 'g'}`
      : gramosTexto(ing.gramos * factor, ing.gramos_aprox, ing.ml);
  const medida = medidaEscalada(ing.medida, factor);
  return { gramos, medida };
}

const RE_PIZCA = /pizca|^sal\b|especia|canela|pimienta|comino|vainilla/i;
const RE_LIGANTE = /linaza|chia|chía/i;

/** Avisos de lo que no escala igual (estrategia 5.8). Sin IA. */
export function avisosEscala(receta, factor) {
  if (factor === 1) return [];
  const avisos = [];
  const ings = receta.ingredientes ?? [];
  if (ings.some(i => RE_PIZCA.test(i.nombre) || /pizca/i.test(i.medida ?? ''))) {
    avisos.push('Sal, especias y vainilla: mejor casi igual que en la receta entera, y prueba de sabor.');
  }
  if (ings.some(i => RE_LIGANTE.test(i.nombre))) {
    avisos.push('Ligante: lo que importa es la proporción con el agua (1 cda por 3 cdas). Mídela bien aunque sea poca.');
  }
  const pasos = (receta.pasos ?? []).map(p => p.texto).join(' ');
  if (/molde/i.test(pasos) && factor < 1) avisos.push('Molde: usa uno más pequeño o la masa queda más fina y se cuece antes.');
  if (/molde/i.test(pasos) && factor > 1) avisos.push('Molde: usa uno más grande o dos; en uno alto el centro tarda mucho más.');
  if (receta.coccion_min) {
    avisos.push(factor < 1
      ? `El tiempo no se divide: revisa desde ${receta.coccion_min < 3 ? `los ${Math.max(30, Math.round(receta.coccion_min * 0.7 * 60 / 5) * 5)} s` : `el minuto ${Math.max(1, Math.round(receta.coccion_min * 0.7))}`} y mira el punto de «está listo».`
      : 'El tiempo no se multiplica: con más masa tarda algo más; revisa el punto de «está listo».');
  }
  return avisos;
}

export const FACTORES_RAPIDOS = [0.5, 1, 2];
