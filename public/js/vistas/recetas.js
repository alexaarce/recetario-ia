// Recetas (biblioteca). Brief 7.2.
import { estado, esc, t, icono, puedoHacerla, portada, urlFoto, minutos } from '../nucleo.js';

const filtros = { texto: '', momento: null, categoria: '', puedo: false, favoritas: false, porProbar: false };
/** Desde la despensa: «Ideas con lo que tengo» abre Recetas con «Puedo hacerla ya». */
export function soloLoQueTengo() {
  Object.assign(filtros, { texto: '', momento: null, categoria: '', puedo: true, favoritas: false, porProbar: false });
}

const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function filtrar() {
  const q = norm(filtros.texto.trim());
  return estado.recetas.filter(r => {
    if (q && !norm(r.nombre).includes(q) && !(r.ingredientes ?? []).some(i => norm(i.nombre).includes(q))) return false;
    if (filtros.momento && r.momento !== filtros.momento) return false;
    if (filtros.categoria && r.categoria !== filtros.categoria) return false;
    if (filtros.puedo && !puedoHacerla(r)) return false;
    if (filtros.favoritas && !estado.personal.favoritas.includes(r.id)) return false;
    if (filtros.porProbar && r.estado !== 'Por probar') return false;
    return true;
  });
}

function tarjeta(r) {
  const f = portada(r);
  const fav = estado.personal.favoritas.includes(r.id);
  const meta = [r.momento ?? r.categoria, r.coccion_min != null ? minutos((r.prep_min ?? 0) + r.coccion_min) : null].filter(Boolean).join(' · ');
  return `<a class="tarjeta-receta" href="#/receta/${esc(r.id)}">
    <div class="foto-tarjeta f-${esc(r.momento ?? 'ninguno')}">
      ${f ? `<img src="${esc(urlFoto(r, f))}" alt="" loading="lazy">` : icono.cuenco}
      ${f ? '' : `<span class="pastilla">${esc(t('recetas.sin_foto'))}</span>`}
    </div>
    <div class="cuerpo-tarjeta">
      <div class="nombre-tarjeta">${esc(r.nombre)}</div>
      <div class="meta">${esc(meta)}</div>
      <div class="chips">
        ${r.momento ? `<span class="tag m-${esc(r.momento)}">${esc(r.momento)}</span>` : `<span class="tag">${esc(r.categoria)}</span>`}
        <span class="tag e-${esc(r.estado.replace(' ', '-'))}">${esc(r.estado)}${fav ? ' ★' : ''}</span>
      </div>
    </div>
  </a>`;
}

export function pintar(vista) {
  const momentos = estado.config.recetas.momentos;
  const categorias = estado.config.recetas.categorias;
  vista.innerHTML = `
  <div class="cabecera">
    <div class="titulo-fila">
      <div><div class="ante">${esc(t('app.antetitulo'))}</div><h1 class="titulo">${esc(t('recetas.titulo'))}</h1></div>
      <div class="cuenta" id="cuenta"></div>
    </div>
    <label class="buscador mt14">${icono.buscar}<span class="sr">${esc(t('recetas.buscar'))}</span>
      <input id="buscar" type="search" placeholder="${esc(t('recetas.buscar'))}" value="${esc(filtros.texto)}" autocomplete="off"></label>
    <div class="chips desliza mt14" role="group" aria-label="Momento">
      <button class="chip" data-momento="">${esc(t('recetas.todas'))}</button>
      ${momentos.map(m => `<button class="chip" data-momento="${esc(m)}">${esc(m)}</button>`).join('')}
    </div>
    <div class="chips mt8" role="group" aria-label="Filtros">
      <button class="chip" data-filtro="puedo"><span class="punto" aria-hidden="true"></span>${esc(t('recetas.puedo_ya'))}</button>
      <button class="chip" data-filtro="favoritas">${esc(t('recetas.favoritas'))}</button>
      <button class="chip" data-filtro="porProbar">${esc(t('recetas.por_probar'))}</button>
      <label class="sr" for="cat">${esc(t('recetas.categoria'))}</label>
      <select id="cat" class="select">
        <option value="">${esc(t('recetas.todas_categorias'))}</option>
        ${categorias.map(c => `<option ${filtros.categoria === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
    </div>
  </div>
  <div id="lista"></div>`;

  const lista = vista.querySelector('#lista');
  const repintar = () => {
    for (const b of vista.querySelectorAll('[data-momento]')) b.setAttribute('aria-pressed', String((b.dataset.momento || null) === filtros.momento));
    for (const b of vista.querySelectorAll('[data-filtro]')) b.setAttribute('aria-pressed', String(filtros[b.dataset.filtro]));
    const rs = filtrar();
    vista.querySelector('#cuenta').textContent = rs.length === 1 ? t('recetas.total_1') : t('recetas.total', { n: rs.length });
    if (!estado.recetas.length) {
      lista.innerHTML = `<div class="vacio"><p>${esc(t('recetas.vacio_primera'))}</p><a class="btn1" href="#/crear">${esc(t('recetas.crear_primera'))}</a></div>`;
    } else if (!rs.length) {
      lista.innerHTML = `<div class="vacio"><p>${esc(t('recetas.vacio'))}</p><button class="btn2" id="quitar">${esc(t('recetas.quitar_filtros'))}</button></div>`;
      lista.querySelector('#quitar').onclick = () => {
        Object.assign(filtros, { texto: '', momento: null, categoria: '', puedo: false, favoritas: false, porProbar: false });
        pintar(vista);
      };
    } else lista.innerHTML = `<div class="rejilla">${rs.map(tarjeta).join('')}</div>`;
  };

  vista.querySelector('#buscar').addEventListener('input', e => { filtros.texto = e.target.value; repintar(); });
  vista.querySelector('#cat').addEventListener('change', e => { filtros.categoria = e.target.value; repintar(); });
  for (const b of vista.querySelectorAll('[data-momento]')) b.onclick = () => { filtros.momento = b.dataset.momento || null; repintar(); };
  for (const b of vista.querySelectorAll('[data-filtro]')) b.onclick = () => { filtros[b.dataset.filtro] = !filtros[b.dataset.filtro]; repintar(); };
  repintar();
}
