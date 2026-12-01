// Despensa (brief 7.5): categorías plegadas, buscar o añadir, filtro por categoría, tres estados y la pregunta de
// la lista al acabarse algo.
import * as sc from '../sin-conexion.js';
import { api, estado, esc, t, hoja, tostada } from '../nucleo.js';
import { soloLoQueTengo } from './recetas.js';

const ESTADOS = ['siempre', 'tengo', 'acabo'];
const abiertas = new Set(); // categorías abiertas mientras dura la visita
let busqueda = '';
let filtro = '';            // categoría elegida arriba; vacío = todas
let catNueva = '';          // categoría para lo que se va a añadir; vacío = automática

const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const opciones = elegida => estado.despensa.categorias.map(c => `<option ${c === elegida ? 'selected' : ''}>${esc(c)}</option>`).join('');

export function pintar(vista) {
  let pregunta = null; // producto recién acabado

  const repintar = () => {
    const d = estado.despensa;
    if (!d.categorias.includes(filtro)) filtro = '';
    vista.innerHTML = `
    <div class="cabecera">
      <div class="ante">${esc(t('app.antetitulo'))}</div>
      <h1 class="titulo">${esc(t('despensa.titulo'))}</h1>
      <p class="ayuda mt8">${esc(t('despensa.ayuda'))}</p>
      <form class="anadir-fila" id="anadir">
        <label class="sr" for="nuevo">${esc(t('despensa.buscar'))}</label>
        <input class="campo" id="nuevo" type="search" placeholder="${esc(t('despensa.buscar'))}" maxlength="80" autocomplete="off" value="${esc(busqueda)}">
        <label class="sr" for="filtro">${esc(t('despensa.categoria'))}</label>
        <select class="campo" id="filtro"><option value="">${esc(t('despensa.todas'))}</option>${opciones(filtro)}</select>
      </form>
      <div id="alta"></div>
      <button class="btn1 ancho mt8" id="ideas">${esc(t('despensa.ideas'))}</button>
      ${pregunta ? `<div class="pregunta" role="status"><span>${esc(t('despensa.a_la_lista', { nombre: pregunta.nombre }))}</span>
        <button class="btn2" id="si-lista">${esc(t('despensa.anadir_lista'))}</button><button class="enlace" id="no-lista">${esc(t('despensa.no_gracias'))}</button></div>` : ''}
      ${!d.productos.length ? `<div class="vacio mt14"><p>${esc(t('despensa.vacia'))}</p></div>` : ''}
      <div class="despensa-cats" id="lista"></div>
    </div>`;

    vista.querySelector('#ideas').onclick = () => { soloLoQueTengo(); location.hash = '#/recetas'; };
    vista.querySelector('#nuevo').oninput = e => { busqueda = e.target.value; pintarAlta(); pintarLista(); };
    vista.querySelector('#filtro').onchange = e => { filtro = e.target.value; catNueva = ''; pintarAlta(); pintarLista(); };
    vista.querySelector('#anadir').onsubmit = anadir;
    vista.querySelector('#si-lista')?.addEventListener('click', async () => {
      try { estado.compra = await api('POST', '/api/compra/items', { nombre: pregunta.nombre }, { sinConexion: () => sc.compraAnadir(pregunta.nombre) }); tostada(t('ficha.anadido_compra', { n: 1 })); }
      catch (err) { tostada(err.message); }
      pregunta = null; repintar();
    });
    vista.querySelector('#no-lista')?.addEventListener('click', () => { pregunta = null; repintar(); });
    pintarAlta();
    pintarLista();
  };

  const yaEsta = () => estado.despensa.productos.find(p => norm(p.nombre) === norm(busqueda));

  /** Si lo escrito no está en la despensa, se ofrece añadirlo y elegir su categoría. */
  const pintarAlta = () => {
    const caja = vista.querySelector('#alta');
    const nombre = busqueda.trim();
    if (!nombre || yaEsta()) { caja.innerHTML = ''; return; }
    caja.innerHTML = `<div class="pregunta"><span>${esc(t('despensa.no_esta', { nombre }))}</span>
      <label class="sr" for="cat-nueva">${esc(t('despensa.categoria'))}</label>
      <select class="campo" id="cat-nueva"><option value="">${esc(t('despensa.automatica'))}</option>${opciones(catNueva || filtro)}</select>
      <button class="btn2" type="submit" form="anadir">${esc(t('despensa.anadir_boton'))}</button></div>`;
    caja.querySelector('#cat-nueva').onchange = e => { catNueva = e.target.value; if (!catNueva) { filtro = ''; vista.querySelector('#filtro').value = ''; pintarLista(); } };
  };

  const pintarLista = () => {
    const d = estado.despensa;
    const q = norm(busqueda);
    const abrirTodo = !!(q || filtro);
    const porCat = (filtro ? [filtro] : d.categorias)
      .map(c => [c, d.productos.filter(p => p.categoria === c && (!q || norm(p.nombre).includes(q))).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))])
      .filter(([, ps]) => ps.length);
    const lista = vista.querySelector('#lista');
    lista.innerHTML = porCat.map(([c, ps]) => `
      <details class="cat" data-cat="${esc(c)}" ${abrirTodo || abiertas.has(c) ? 'open' : ''}>
        <summary><span>${esc(c)}</span><span class="n">${esc(t('despensa.en_casa', { casa: ps.filter(p => p.estado !== 'acabo').length, n: ps.length }))}</span></summary>
        ${ps.map(p => `<div class="producto">
          <button class="nombre" data-editar="${esc(p.id)}">${esc(p.nombre)}</button>
          <div class="selector3" role="group" aria-label="${esc(t('despensa.estado_de', { nombre: p.nombre }))}">
            ${ESTADOS.map(e => `<button class="s-${e}" data-p="${esc(p.id)}" data-e="${e}" aria-pressed="${p.estado === e}">${esc(t('despensa.' + e))}</button>`).join('')}
          </div></div>`).join('')}
      </details>`).join('') || (d.productos.length ? `<p class="ayuda mt14">${esc(t('despensa.nada'))}</p>` : '');

    lista.querySelectorAll('details.cat').forEach(dt => dt.addEventListener('toggle', () => {
      if (busqueda || filtro) return; // abiertas por la búsqueda: no se recuerdan
      if (dt.open) abiertas.add(dt.dataset.cat); else abiertas.delete(dt.dataset.cat);
    }));
    lista.querySelectorAll('[data-e]').forEach(b => b.onclick = async () => {
      const id = b.dataset.p, nuevo = b.dataset.e;
      try {
        estado.despensa = await api('PUT', `/api/despensa/productos/${id}`, { estado: nuevo }, { sinConexion: () => sc.despensaEstado(id, nuevo) });
        pregunta = nuevo === 'acabo' ? estado.despensa.productos.find(p => p.id === id) : null;
        repintar();
        vista.querySelector(`[data-p="${CSS.escape(id)}"][data-e="${nuevo}"]`)?.focus();
      } catch (err) { tostada(err.message); }
    });
    lista.querySelectorAll('[data-editar]').forEach(b => b.onclick = () => editarProducto(b.dataset.editar, repintar));
  };

  const anadir = async e => {
    e.preventDefault();
    const nombre = busqueda.trim();
    if (!nombre || yaEsta()) return;
    const categoria = catNueva || filtro || undefined;
    try {
      estado.despensa = await api('POST', '/api/despensa/productos', { nombre, estado: 'tengo', categoria }, { sinConexion: () => sc.despensaAnadir(nombre, categoria) });
      const puesto = estado.despensa.productos.find(p => norm(p.nombre) === norm(nombre));
      if (puesto) { abiertas.add(puesto.categoria); tostada(t('despensa.anadido_en', { nombre: puesto.nombre, categoria: puesto.categoria })); }
      busqueda = ''; filtro = ''; catNueva = '';
      repintar();
      vista.querySelector('#nuevo').focus();
    } catch (err) { tostada(err.message); }
  };

  repintar();
}

function editarProducto(id, repintar) {
  const p = estado.despensa.productos.find(x => x.id === id);
  if (!p) return;
  const { el, cerrar } = hoja(`<h2>${esc(p.nombre)}</h2>
    <div class="campo-grupo"><label class="etiqueta" for="cat-p">${esc(t('despensa.categoria'))}</label>
      <select class="campo" id="cat-p">${opciones(p.categoria)}</select></div>
    <button class="btn1 ancho mt14" id="cambiar">${esc(t('despensa.editar'))}</button>
    <button class="opcion peligro mt8" id="quitar">${esc(t('despensa.quitar'))}</button>`, { etiqueta: p.nombre });
  el.querySelector('#cambiar').onclick = async () => {
    const categoria = el.querySelector('#cat-p').value;
    try { estado.despensa = await api('PUT', `/api/despensa/productos/${id}`, { categoria }); abiertas.add(categoria); cerrar(); repintar(); }
    catch (e) { tostada(e.message); }
  };
  el.querySelector('#quitar').onclick = async () => {
    if (!confirm(t('despensa.quitar_confirma', { nombre: p.nombre }))) return;
    try { estado.despensa = await api('DELETE', `/api/despensa/productos/${id}`); cerrar(); repintar(); }
    catch (e) { tostada(e.message); }
  };
}
