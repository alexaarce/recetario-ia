// Mis pautas (brief 7.9, fase 3) y las piezas que usan la ficha, el plan y Hoy.
// Solo lectura: las pautas vienen de un archivo JSON (config/app.json → rutas.pautas).
import { api, estado, esc, t, icono, hoja } from '../nucleo.js';
import { estimar } from '../nutricion.js';
import { evaluar, linea, peor, PUNTO } from '../pautas.js';

/** Las pautas si se pudieron leer; si no, null. */
export const pautas = () => (estado.pautas?.estado === 'ok' ? estado.pautas.pautas : null);

/** Evaluación de una receta (por ración), o null si no hay pautas. */
export function evaluarReceta(r, momento = null) {
  const p = pautas();
  if (!p || !r) return null;
  return evaluar(r, p, { momento, estimacion: estimar(r, estado.nutricion.tabla, estado.nutricion.etiquetas) });
}

/** Estado de un día del plan: el más bajo de sus comidas. null si no hay pautas o el día está vacío. */
export function estadoDia(comidas, recetaPorId) {
  if (!pautas()) return null;
  const estados = Object.entries(comidas ?? {}).map(([m, c]) => evaluarReceta(recetaPorId(c.receta), m)?.estado).filter(Boolean);
  return estados.length ? peor(estados) : null;
}

export const palabraEstado = e => t(`pautas.${e}`);
export const puntoEstado = e => PUNTO[e];

/** Tarjeta «Con tus pautas» de la ficha (brief 7.3). Sin pautas, no sale. */
export function tarjeta(r, momento = null) {
  const ev = evaluarReceta(r, momento);
  if (!ev) return '';
  return `<button class="tarjeta-pautas" id="ver-pautas" aria-haspopup="dialog">
    <span class="tp-cab"><span class="punto ${PUNTO[ev.estado]}" aria-hidden="true"></span><b>${esc(palabraEstado(ev.estado))}</b> <span class="ayuda">· ${esc(t('pautas.tarjeta'))}</span></span>
    <span class="tp-linea">${esc(linea(ev, t))}</span></button>`;
}

/** Hoja con el porqué: todo lo que choca, no solo lo primero. */
export function abrirDetalle(r, momento = null) {
  const ev = evaluarReceta(r, momento);
  if (!ev) return;
  const filas = [
    ...ev.no.map(x => [t('pautas.detalle_no'), `${x.ingrediente}: ${x.texto}`]),
    ...ev.limitar.map(x => [t('pautas.detalle_limitar'), `${x.ingrediente}: ${x.texto}`]),
    ...ev.opcionales.map(x => [t('pautas.detalle_opcional'), `${x.ingrediente}: ${x.texto}`]),
    ...(ev.objetivo ? [[t('pautas.detalle_objetivo', { m: String(ev.momento).toLowerCase() }), ev.objetivo.o.texto]] : []),
  ];
  hoja(`
    <h2><span class="punto ${PUNTO[ev.estado]}" aria-hidden="true"></span> ${esc(palabraEstado(ev.estado))}</h2>
    <p>${esc(linea(ev, t))}</p>
    ${filas.length ? `<dl class="detalle-pautas">${filas.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>` : ''}
    <p class="ayuda">${esc(t('pautas.estimacion'))}</p>
    <a class="btn2 mt14" href="#/pautas">${esc(t('pautas.ver'))}</a>`);
}

const bloque = (titulo, items) => `<div class="sec">${esc(titulo)}</div>${items.length
  ? `<ul class="lista-pautas">${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`
  : `<p class="ayuda mt8">${esc(t('pautas.nada'))}</p>`}`;

export async function pintar(vista) {
  try { estado.pautas = await api('GET', '/api/pautas'); } catch { /* se queda con lo que había */ }
  const l = estado.pautas;
  const cab = `<a class="volver" href="#/hoy">${icono.volver}${esc(t('nav.hoy'))}</a>
    <div class="ante">${esc(t('pautas.antetitulo'))}</div><h1 class="titulo">${esc(t('pautas.titulo'))}</h1>`;
  if (!l || l.estado !== 'ok') {
    const msg = l?.estado === 'no_valido' ? t('pautas.no_valido', { m: l.motivo }) : t('pautas.sin_archivo');
    vista.innerHTML = `<div class="cabecera">${cab}<p class="aviso mt14" role="alert">${esc(msg)}</p></div>`;
    return;
  }
  const p = l.pautas;
  const fecha = new Date(p.actualizado);
  const momentos = estado.config.recetas.momentos;
  vista.innerHTML = `<div class="cabecera">${cab}
    <div class="tarjeta-info">${esc(t('pautas.aviso'))}${Number.isNaN(fecha.getTime()) ? '' : `<span class="ayuda">${esc(t('pautas.actualizado', { f: fecha.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) }))}</span>`}</div>
    ${bloque(t('pautas.objetivos'), p.objetivos.map(o => o.texto))}
    <div class="sec">${esc(t('pautas.por_comida'))}</div>
    ${momentos.map(m => `<h3 class="sub-pautas"><span class="punto pm-${esc(m)}" aria-hidden="true"></span>${esc(m)}</h3>${(p.por_comida[m] ?? []).length
      ? `<ul class="lista-pautas">${p.por_comida[m].map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p class="ayuda">${esc(t('pautas.nada'))}</p>`}`).join('')}
    ${bloque(t('pautas.priorizar'), p.priorizar)}
    ${bloque(t('pautas.limitar'), p.limitar.map(x => x.texto))}
    ${bloque(t('pautas.restricciones'), p.restricciones.map(x => x.texto))}
    ${bloque(t('pautas.duras'), p.duras.map(x => x.texto))}
    ${bloque(t('pautas.notas'), p.notas)}
  </div>`;
}
