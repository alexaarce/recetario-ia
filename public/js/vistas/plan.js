// Plan semanal (brief 7.7, fases 2 y 3). Cada día toma el estado más bajo de sus comidas según las pautas.
import * as sc from '../sin-conexion.js';
import {
  api, estado, esc, t, icono, hoja, tostada, recetaPorId, fechaLocal, sumarDias, lunesDe, deFecha, INICIAL_DIA, fechaHumana,
} from '../nucleo.js';

import { pautas, evaluarReceta, estadoDia, palabraEstado, puntoEstado } from './mis-pautas.js';
import { linea } from '../pautas.js';

let lunes = null;     // semana que se ve
let elegido = null;   // día elegido

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIA_LARGO = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const corto = f => { const d = deFecha(f); return `${d.getDate()} ${MESES[d.getMonth()]}`; };
const nombreDia = f => `${DIA_LARGO[deFecha(f).getDay()]} ${deFecha(f).getDate()}`;

export async function cargarSemana(desde) {
  estado.plan = await api('GET', `/api/plan?desde=${desde}`);
  return estado.plan;
}

/** Hoja para elegir receta: primero las de ese momento, después las demás. */
export function elegirReceta(momento, dia, alElegir) {
  const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const pintarLista = q => {
    const rs = estado.recetas.filter(r => (r.ingredientes ?? []).length && (!q || norm(r.nombre).includes(norm(q))));
    const delMomento = rs.filter(r => r.momento === momento), otras = rs.filter(r => r.momento !== momento);
    const fila = r => `<button class="opcion" data-r="${esc(r.id)}"><span>${esc(r.nombre)}<span class="para">${esc([r.momento ?? r.categoria, r.estado].join(' · '))}</span></span></button>`;
    return `${delMomento.length ? `<div class="sec">${esc(t('plan.sugeridas', { momento: momento.toLowerCase() }))}</div>${delMomento.map(fila).join('')}` : ''}
      ${otras.length ? `<div class="sec">${esc(t('plan.otras'))}</div>${otras.map(fila).join('')}` : ''}`;
  };
  const { el, cerrar } = hoja(`<h2>${esc(t('plan.elegir'))}</h2><p class="ayuda">${esc(t('plan.elegir_para', { momento, dia }))}</p>
    <label class="buscador mt8">${icono.buscar}<span class="sr">${esc(t('plan.buscar'))}</span><input id="q" type="search" placeholder="${esc(t('plan.buscar'))}" autocomplete="off"></label>
    <div id="lista-r">${pintarLista('')}</div>`, { etiqueta: t('plan.elegir') });
  const enlazar = () => el.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { cerrar(); alElegir(b.dataset.r); });
  el.querySelector('#q').addEventListener('input', e => { el.querySelector('#lista-r').innerHTML = pintarLista(e.target.value); enlazar(); });
  enlazar();
}

/** Desde la ficha: elegir día y comida. */
export async function anadirAlPlan(r, escala = 1) {
  const hoy = fechaLocal();
  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(hoy, i));
  let dia = hoy, momento = r.momento ?? estado.config.recetas.momentos[0];
  const { el, cerrar } = hoja(`<h2>${esc(t('plan.anadir_titulo'))}</h2><p class="ayuda">${esc(r.nombre)}</p>
    <div class="campo-grupo"><span class="etiqueta" id="et-dia">${esc(t('plan.dia_et'))}</span>
      <div class="chips" role="group" aria-labelledby="et-dia">${dias.map(f => `<button class="chip" data-dia="${f}" aria-pressed="${f === dia}">${esc(fechaHumana(f))}</button>`).join('')}</div></div>
    <div class="campo-grupo"><span class="etiqueta" id="et-mom">${esc(t('plan.momento_et'))}</span>
      <div class="chips" role="group" aria-labelledby="et-mom">${estado.config.recetas.momentos.map(m => `<button class="chip" data-mom="${esc(m)}" aria-pressed="${m === momento}">${esc(m)}</button>`).join('')}</div></div>
    <p class="ayuda" id="ocupado" role="status"></p>
    <button class="btn1 ancho mt14" id="ok">${esc(t('plan.guardar'))}</button>`, { etiqueta: t('plan.anadir_titulo') });
  const semanaDe = {};
  const revisar = async () => {
    const l = lunesDe(dia);
    semanaDe[l] ??= await api('GET', `/api/plan?desde=${l}`).catch(() => null);
    const ya = semanaDe[l]?.dias?.[dia]?.[momento];
    const otra = ya && ya.receta !== r.id ? recetaPorId(ya.receta) : null;
    el.querySelector('#ocupado').textContent = otra ? t('plan.ocupado', { receta: otra.nombre, momento: momento.toLowerCase() }) : '';
  };
  el.querySelectorAll('[data-dia]').forEach(b => b.onclick = () => { dia = b.dataset.dia; el.querySelectorAll('[data-dia]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); revisar(); });
  el.querySelectorAll('[data-mom]').forEach(b => b.onclick = () => { momento = b.dataset.mom; el.querySelectorAll('[data-mom]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); revisar(); });
  el.querySelector('#ok').onclick = async () => {
    try {
      estado.plan = await api('PUT', `/api/plan/${dia}/${encodeURIComponent(momento)}`, { receta: r.id, escala }, { sinConexion: () => sc.plan(dia, momento, { receta: r.id, escala }) });
      cerrar(); tostada(t('plan.anadido', { momento: momento.toLowerCase(), dia: fechaHumana(dia) }));
    } catch (e) { tostada(e.message); }
  };
  revisar();
}

/** Semana entera en tabla, para el ordenador (brief 7.7 web). Las recetas se arrastran de un hueco a otro. */
function tablaSemana(semana, momentos, hoy) {
  const dias = Object.keys(semana.dias);
  const cab = dias.map(f => {
    const comidas = semana.dias[f];
    const tiene = Object.keys(comidas).length > 0;
    const ed = tiene ? estadoDia(comidas, recetaPorId) : null;
    return `<button class="ts-cab${f === hoy ? ' hoy' : ''}" data-f="${f}" aria-pressed="${f === elegido}">${esc(INICIAL_DIA[deFecha(f).getDay()])}<b>${deFecha(f).getDate()}</b>
      <span class="punto ${ed ? puntoEstado(ed) : tiene ? 'p-con' : 'p-sin'}" aria-hidden="true"></span><span class="sr">${esc(ed ? palabraEstado(ed) : tiene ? t('plan.con_comidas') : t('plan.sin_plan'))}</span></button>`;
  }).join('');
  const filas = momentos.map(m => `<div class="ts-mom"><span class="punto pm-${esc(m)}" aria-hidden="true"></span>${esc(m)}</div>${dias.map(f => {
    const c = semana.dias[f][m];
    const r = c ? recetaPorId(c.receta) : null;
    const ev = r ? evaluarReceta(r, m) : null;
    return c
      ? `<div class="ts-celda llena" draggable="true" data-celda-d="${f}" data-celda-m="${esc(m)}">
          <a href="#/receta/${esc(c.receta)}">${esc(r?.nombre ?? t('plan.receta_borrada'))}${c.escala !== 1 ? ` <span class="ayuda">×${esc(String(c.escala).replace('.', ','))}</span>` : ''}</a>
          ${ev ? `<span class="ayuda hueco-pauta"><span class="punto ${puntoEstado(ev.estado)}" aria-hidden="true"></span> ${esc(palabraEstado(ev.estado))}</span>` : ''}
          <button class="ts-quitar" data-qd="${f}" data-qm="${esc(m)}" aria-label="${esc(t('plan.quitar', { receta: r?.nombre ?? '', momento: m.toLowerCase() }))}">${esc(t('plan.quitar_corto'))}</button></div>`
      : `<div class="ts-celda" data-celda-d="${f}" data-celda-m="${esc(m)}"><button class="ts-poner" data-pd="${f}" data-pm="${esc(m)}" aria-label="${esc(t('plan.anadir_en', { momento: m.toLowerCase(), dia: nombreDia(f) }))}">${esc(t('plan.anadir'))}</button></div>`;
  }).join('')}`).join('');
  return `<div class="tabla-semana solo-web" role="region" aria-label="${esc(t('plan.tabla'))}"><span></span>${cab}${filas}</div>
    <p class="ayuda ts-ayuda solo-web">${esc(t('plan.arrastrar'))}</p>`;
}

export async function pintar(vista) {
  const hoy = fechaLocal();
  lunes ??= lunesDe(hoy);
  elegido ??= hoy;
  if (lunesDe(elegido) !== lunes) elegido = lunes;
  const semana = estado.plan?.desde === lunes ? estado.plan : await cargarSemana(lunes);
  const momentos = estado.config.recetas.momentos;
  const dias = Object.keys(semana.dias);
  const conComidas = dias.filter(f => Object.keys(semana.dias[f]).length);
  const nComidas = dias.reduce((n, f) => n + Object.keys(semana.dias[f]).length, 0);
  const delDia = semana.dias[elegido] ?? {};
  const conPautas = !!pautas();

  vista.innerHTML = `
  <div class="cabecera">
    <div class="ante">${esc(t('plan.semana', { a: corto(lunes), b: corto(sumarDias(lunes, 6)) }))}</div>
    <div class="titulo-fila">
      <h1 class="titulo">${esc(t('plan.titulo'))}</h1>
      <div>
        <button class="icono-btn" id="ant" aria-label="${esc(t('plan.anterior'))}">${icono.volver}</button>
        <button class="icono-btn" id="sig" aria-label="${esc(t('plan.siguiente'))}">${icono.flecha}</button>
      </div>
    </div>
    ${lunes !== lunesDe(hoy) ? `<button class="enlace" id="esta">${esc(t('plan.esta'))}</button>` : ''}
    <div class="dias mt14 solo-movil-plan" role="group" aria-label="${esc(t('plan.titulo'))}">
      ${dias.map(f => {
        const tiene = conComidas.includes(f);
        const ed = tiene ? estadoDia(semana.dias[f], recetaPorId) : null;
        const palabra = ed ? palabraEstado(ed) : tiene ? t('plan.con_comidas') : t('plan.sin_plan');
        return `<button class="dia" data-f="${f}" aria-pressed="${f === elegido}" aria-label="${esc(nombreDia(f))}, ${esc(palabra)}${f === hoy ? ' · ' + esc(t('hoy.titulo')) : ''}">
          <span class="dia-l">${INICIAL_DIA[deFecha(f).getDay()]}</span><span class="dia-n">${deFecha(f).getDate()}</span>
          <span class="punto ${ed ? puntoEstado(ed) : tiene ? 'p-con' : 'p-sin'}" aria-hidden="true"></span></button>`;
      }).join('')}
    </div>
    ${conPautas
      ? `<div class="leyenda mt8">${['encaja', 'parte', 'no'].map(e => `<span><span class="punto ${puntoEstado(e)}" aria-hidden="true"></span>${esc(e === 'parte' ? t('plan.parte') : palabraEstado(e))}</span>`).join('')}<span><span class="punto p-sin" aria-hidden="true"></span>${esc(t('plan.sin_plan'))}</span></div>`
      : `<div class="leyenda mt8"><span><span class="punto p-con" aria-hidden="true"></span>${esc(t('plan.con_comidas'))}</span><span><span class="punto p-sin" aria-hidden="true"></span>${esc(t('plan.sin_plan'))}</span></div>
    <p class="ayuda">${esc(t('plan.sin_pautas'))}</p>`}
    ${tablaSemana(semana, momentos, hoy)}
    <div class="tarjeta mt14 solo-movil-plan">
      <div class="dato-val">${esc(nombreDia(elegido))}${elegido === hoy ? ` <span class="tag">${esc(t('hoy.titulo'))}</span>` : ''}</div>
      ${momentos.map(m => {
        const c = delDia[m];
        const r = c ? recetaPorId(c.receta) : null;
        const ev = r ? evaluarReceta(r, m) : null;
        return `<div class="hueco"><span class="hueco-m">${esc(m)}</span>
          ${c ? `<a class="hueco-r" href="#/receta/${esc(c.receta)}">${esc(r?.nombre ?? t('plan.receta_borrada'))}${c.escala !== 1 ? ` <span class="ayuda">×${esc(String(c.escala).replace('.', ','))}</span>` : ''}${ev ? `<span class="ayuda hueco-pauta"><span class="punto ${puntoEstado(ev.estado)}" aria-hidden="true"></span> ${esc(palabraEstado(ev.estado))} · ${esc(linea(ev, t))}</span>` : ''}</a>
            <button class="icono-btn" data-quitar="${esc(m)}" aria-label="${esc(t('plan.quitar', { receta: r?.nombre ?? '', momento: m.toLowerCase() }))}">×</button>`
            : `<button class="enlace hueco-r" data-anadir="${esc(m)}">${esc(t('plan.anadir'))}</button>`}
        </div>`;
      }).join('')}
    </div>
    <p class="ayuda mt14">${esc(nComidas ? t('plan.resumen', {
      c: nComidas === 1 ? t('plan.comida_1') : t('plan.comidas_n', { n: nComidas }),
      d: conComidas.length === 1 ? t('plan.dia_1') : t('plan.dias_n', { n: conComidas.length }),
      s: 7 - conComidas.length === 1 ? t('plan.dia_1') : t('plan.dias_n', { n: 7 - conComidas.length }),
    }) : t('plan.resumen_vacio'))}</p>
  </div>
  <div class="fija">
    <button class="btn1 ancho" id="compra" ${nComidas ? '' : 'disabled'}>${esc(t('plan.generar_compra'))}</button>
    <button class="btn2 ancho mt8" id="copiar">${esc(t('plan.copiar'))}</button>
  </div>`;

  const repintar = () => pintar(vista);
  const semanaActual = () => (estado.plan?.desde === lunes ? estado.plan : semana);
  vista.querySelector('#ant').onclick = async () => { lunes = sumarDias(lunes, -7); elegido = lunes; await cargarSemana(lunes); repintar(); };
  vista.querySelector('#sig').onclick = async () => { lunes = sumarDias(lunes, 7); elegido = lunes; await cargarSemana(lunes); repintar(); };
  vista.querySelector('#esta')?.addEventListener('click', async () => { lunes = lunesDe(hoy); elegido = hoy; await cargarSemana(lunes); repintar(); });
  vista.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { elegido = b.dataset.f; repintar(); });
  vista.querySelectorAll('[data-anadir]').forEach(b => b.onclick = () => elegirReceta(b.dataset.anadir, nombreDia(elegido), async rid => {
    try { estado.plan = await api('PUT', `/api/plan/${elegido}/${encodeURIComponent(b.dataset.anadir)}`, { receta: rid, escala: 1 }, { sinConexion: () => sc.plan(elegido, b.dataset.anadir, { receta: rid, escala: 1 }) }); repintar(); }
    catch (e) { tostada(e.message); }
  }));
  // Tabla del ordenador: poner, quitar y arrastrar entre huecos.
  const poner = (f, m, comida) => api('PUT', `/api/plan/${f}/${encodeURIComponent(m)}`, comida, { sinConexion: () => sc.plan(f, m, comida) });
  const quitar = (f, m) => api('DELETE', `/api/plan/${f}/${encodeURIComponent(m)}`, undefined, { sinConexion: () => sc.plan(f, m, null) });
  vista.querySelectorAll('[data-pd]').forEach(b => b.onclick = () => elegirReceta(b.dataset.pm, nombreDia(b.dataset.pd), async rid => {
    try { estado.plan = await poner(b.dataset.pd, b.dataset.pm, { receta: rid, escala: 1 }); repintar(); } catch (e) { tostada(e.message); }
  }));
  vista.querySelectorAll('[data-qd]').forEach(b => b.onclick = async () => {
    try { estado.plan = await quitar(b.dataset.qd, b.dataset.qm); tostada(t('plan.quitado')); repintar(); } catch (e) { tostada(e.message); }
  });
  let origen = null;
  vista.querySelectorAll('[data-celda-d]').forEach(c => {
    c.addEventListener('dragstart', e => { origen = { f: c.dataset.celdaD, m: c.dataset.celdaM }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', `${origen.f}|${origen.m}`); });
    c.addEventListener('dragover', e => { if (origen) { e.preventDefault(); c.classList.add('sobre'); } });
    c.addEventListener('dragleave', () => c.classList.remove('sobre'));
    c.addEventListener('dragend', () => { origen = null; });
    c.addEventListener('drop', async e => {
      e.preventDefault(); c.classList.remove('sobre');
      const o = origen; origen = null;
      const d = { f: c.dataset.celdaD, m: c.dataset.celdaM };
      if (!o || (o.f === d.f && o.m === d.m)) return;
      const mover = semanaActual().dias[o.f][o.m];
      const habia = semanaActual().dias[d.f][d.m];
      try {
        estado.plan = await poner(d.f, d.m, { receta: mover.receta, escala: mover.escala });
        // Si el hueco de destino tenía receta, se cambian de sitio.
        estado.plan = habia ? await poner(o.f, o.m, { receta: habia.receta, escala: habia.escala }) : await quitar(o.f, o.m);
        tostada(t(habia ? 'plan.cambiadas' : 'plan.movida', { dia: nombreDia(d.f).toLowerCase(), momento: d.m.toLowerCase() }));
        repintar();
      } catch (err) { tostada(err.message); }
    });
  });
  vista.querySelectorAll('[data-quitar]').forEach(b => b.onclick = async () => {
    try { estado.plan = await api('DELETE', `/api/plan/${elegido}/${encodeURIComponent(b.dataset.quitar)}`, undefined, { sinConexion: () => sc.plan(elegido, b.dataset.quitar, null) }); tostada(t('plan.quitado')); repintar(); }
    catch (e) { tostada(e.message); }
  });
  vista.querySelector('#compra').onclick = async () => {
    try {
      const r = await api('POST', '/api/compra/desde-plan', { desde: lunes });
      estado.compra = r.compra;
      tostada(t('plan.compra_hecha', { n: r.anadidos, r: r.recetas }));
      location.hash = '#/compra';
    } catch (e) { tostada(e.message); }
  };
  vista.querySelector('#copiar').onclick = async () => {
    try {
      const r = await api('POST', '/api/plan/copiar', { desde: lunes });
      estado.plan = { desde: r.desde, semana: r.semana, dias: r.dias };
      tostada(r.copiadas ? t('plan.copiadas', { n: r.copiadas }) : t('plan.copiadas_0'));
      repintar();
    } catch (e) { tostada(e.message); }
  };
}
