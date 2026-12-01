// Pautas como sugerencia. Lo usan la ficha, el plan y Hoy.
// No juzga: dice qué estado tiene la receta y qué hacer para acercarse a la pauta.
//   No encaja: lleva algo de «restricciones» (o de las reglas duras del recetario).
//   En parte:  lleva algo de «limitar», o no llega (o se pasa) de un objetivo con cifra de su momento.
//   Encaja:    nada de lo anterior.
import { redondear } from './nutricion.js';

const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** ¿Sale la palabra (o su plural) entera en el texto? «harina» no sale en «harinas» de otra palabra ni «pan» en «manzana». */
export function contiene(texto, palabra) {
  const p = norm(palabra).trim();
  if (!p) return false;
  return new RegExp(`(^|[^a-z0-9])${escRe(p)}(s|es)?($|[^a-z0-9])`).test(norm(texto));
}

/** ¿Lleva el ingrediente esa palabra? «Cacao sin azúcar» no lleva azúcar: «sin X» nunca cuenta. */
export function lleva(texto, palabra) {
  const p = norm(palabra).trim();
  if (!p) return false;
  const quitado = norm(texto).replace(new RegExp(`(^|[^a-z0-9])sin ${escRe(p)}(s|es)?(?=$|[^a-z0-9])`, 'g'), '$1');
  return contiene(quitado, p);
}

/** Qué entradas de la lista choca la receta, con el primer ingrediente que choca. */
function choques(ingredientes, lista, momento) {
  const out = [];
  for (const item of lista ?? []) {
    if (item.momento && item.momento !== momento) continue;
    for (const ing of ingredientes) {
      if ((item.excepto ?? []).some(e => contiene(ing.nombre, e))) continue;
      if ((item.palabras ?? []).some(w => lleva(ing.nombre, w))) { out.push({ texto: item.texto, ingrediente: ing.nombre }); break; }
    }
  }
  return out;
}

export const ORDEN = { no: 0, parte: 1, encaja: 2 };
/** El estado más bajo de una lista (para un día del plan). */
export const peor = estados => estados.reduce((a, b) => (ORDEN[b] < ORDEN[a] ? b : a), 'encaja');

/**
 * @param receta  con ingredientes y momento
 * @param pautas  el archivo de pautas ya validado, con `duras` (reglas del recetario) añadidas
 * @param opc     { momento: el del plan si va en el plan, estimacion: de nutricion.estimar }
 * @returns { estado: 'encaja'|'parte'|'no', no, limitar, opcionales, objetivo }
 */
export function evaluar(receta, pautas, opc = {}) {
  const momento = opc.momento ?? receta.momento ?? null;
  const ings = receta.ingredientes ?? [];
  const fijos = ings.filter(i => !i.opcional);
  const opcionales = ings.filter(i => i.opcional);
  const prohibido = [...(pautas.duras ?? []), ...(pautas.restricciones ?? [])];
  const no = choques(fijos, prohibido, momento);
  const limitar = choques(fijos, pautas.limitar, momento);
  const opc_no = choques(opcionales, [...prohibido, ...(pautas.limitar ?? [])], momento);

  // Objetivo con cifra de su momento (por ración). Si la estimación está incompleta, solo se dice si se pasa.
  let objetivo = null;
  const est = opc.estimacion;
  if (momento && est) {
    for (const o of pautas.objetivos ?? []) {
      if (o.momento !== momento || !o.nutriente || (o.min_g == null && o.max_g == null)) continue;
      const valor = est[o.nutriente];
      if (valor == null) continue;
      const completa = !est.faltan?.length;
      if (o.max_g != null && valor > o.max_g) { objetivo = { tipo: 'sobra', o, valor }; break; }
      if (o.min_g != null && completa && valor < o.min_g * 0.8) {
        const n = valor > 0 ? Math.ceil((o.min_g * 0.9) / valor) : null;
        objetivo = { tipo: 'falta', o, valor, raciones: n && n <= 3 ? n : null };
        break;
      }
      if (completa) objetivo = { tipo: 'cumple', o, valor };
    }
  }

  const estado = no.length ? 'no' : (limitar.length || opc_no.length || objetivo?.tipo === 'falta' || objetivo?.tipo === 'sobra') ? 'parte' : 'encaja';
  return { estado, momento, no, limitar, opcionales: opc_no, objetivo };
}

const NUTRIENTE = { proteina: 'proteína', azucar: 'azúcar' };
const momentoTexto = m => String(m ?? '').toLowerCase();
const sinPunto = s => String(s).replace(/[.\s]+$/, '');

/** Una línea de sugerencia para la evaluación. `t` es la función de textos de la app. */
export function linea(ev, t) {
  const o = ev.objetivo;
  const base = { m: momentoTexto(ev.momento) };
  if (ev.no.length) return t('pautas.linea_no', { x: ev.no[0].ingrediente, p: sinPunto(ev.no[0].texto) });
  if (ev.limitar.length) return t('pautas.linea_limitar', { x: ev.limitar[0].ingrediente, p: sinPunto(ev.limitar[0].texto) });
  if (o?.tipo === 'falta') {
    const datos = { ...base, n: o.raciones, g: o.o.min_g, nut: NUTRIENTE[o.o.nutriente], v: redondear(o.valor) };
    return o.raciones && o.raciones > 1 ? t('pautas.linea_raciones', datos) : t('pautas.linea_sumar', datos);
  }
  if (o?.tipo === 'sobra') return t('pautas.linea_sobra', { ...base, g: o.o.max_g, nut: NUTRIENTE[o.o.nutriente], v: redondear(o.valor) });
  if (ev.opcionales.length) return t('pautas.linea_opcional', { x: ev.opcionales[0].ingrediente });
  if (o?.tipo === 'cumple') return t('pautas.linea_cumple', { ...base, nut: NUTRIENTE[o.o.nutriente], v: redondear(o.valor) });
  return t('pautas.linea_encaja');
}

/** Clase del punto y palabra del estado. */
export const PUNTO = { encaja: 'p-ok', parte: 'p-parte', no: 'p-no' };
