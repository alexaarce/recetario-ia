// Arranque y rutas de la app (#/recetas, #/receta/<id>, …).
import { cargarTodo, estado, esc, t, pendientes, vaciarCola } from './nucleo.js';
import * as recetas from './vistas/recetas.js';
import * as ficha from './vistas/ficha.js';
import * as cocinar from './vistas/cocinar.js';
import * as hecha from './vistas/hecha.js';
import * as historial from './vistas/historial.js';
import * as editar from './vistas/editar.js';
import * as despensa from './vistas/despensa.js';
import * as compra from './vistas/compra.js';
import * as hoy from './vistas/hoy.js';
import * as plan from './vistas/plan.js';
import * as crearIA from './vistas/crear-ia.js';
import * as capturas from './vistas/capturas.js';
import * as borrador from './vistas/borrador.js';
import * as propuesta from './vistas/propuesta.js';
import * as misPautas from './vistas/mis-pautas.js';
import { pendiente } from './ia.js';

const RUTAS = [
  [/^\/recetas$/, recetas, 'recetas'],
  [/^\/receta\/([a-z0-9-]+)$/, ficha, 'recetas'],
  [/^\/receta\/([a-z0-9-]+)\/cocinar$/, cocinar, null],
  [/^\/receta\/([a-z0-9-]+)\/salio$/, hecha, null],
  [/^\/receta\/([a-z0-9-]+)\/historial$/, historial, 'recetas'],
  [/^\/receta\/([a-z0-9-]+)\/editar$/, editar, null],
  [/^\/receta\/([a-z0-9-]+)\/propuesta$/, propuesta, null],
  [/^\/crear$/, editar, null],
  [/^\/crear\/claude$/, crearIA, null],
  [/^\/crear\/fotos$/, capturas, null],
  [/^\/borrador$/, borrador, null],
  [/^\/despensa$/, despensa, 'despensa'],
  [/^\/compra$/, compra, 'compra'],
  [/^\/hoy$/, hoy, 'hoy'],
  [/^\/plan$/, plan, 'plan'],
  [/^\/pautas$/, misPautas, 'pautas'],
];

let limpiar = null;
export const WEB = window.matchMedia('(min-width: 900px)');

async function pintar() {
  const ruta = location.hash.replace(/^#/, '') || '/hoy';
  const vista = document.getElementById('vista');
  const encontrada = RUTAS.find(([re]) => re.test(ruta));
  if (limpiar) { try { limpiar(); } catch { /* nada */ } limpiar = null; }
  document.getElementById('capa').innerHTML = '';
  if (!encontrada) { location.hash = '#/hoy'; return; }
  const [re, modulo, seccion] = encontrada;
  const params = ruta.match(re).slice(1);
  document.body.classList.toggle('sin-barra', seccion === null);
  // En el móvil, Compra y Mis pautas cuelgan de Hoy; en el ordenador tienen su sitio en el menú lateral.
  const marcada = ['compra', 'pautas'].includes(seccion) && !WEB.matches ? 'hoy' : seccion;
  for (const a of document.querySelectorAll('.nav')) {
    if (a.dataset.seccion === marcada) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  try {
    limpiar = (await modulo.pintar(vista, ...params, ruta)) ?? null;
  } catch (e) {
    vista.innerHTML = `<div class="cabecera"><p class="aviso" role="alert">${esc(e.message || t('errores.servidor'))}</p></div>`;
  }
  window.scrollTo(0, 0);
  // Lleva el foco al título de la pantalla nueva, para quien navega con teclado o lector.
  const h1 = vista.querySelector('h1');
  if (h1) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); }
}

async function arrancar() {
  try {
    await cargarTodo();
  } catch (e) {
    document.getElementById('vista').innerHTML = `<div class="cabecera"><p class="aviso" role="alert">${esc(e.message)}</p></div>`;
    return;
  }
  document.title = t('app.nombre');
  window.addEventListener('hashchange', pintar);
  // Al guardarse los cambios hechos sin conexión, se repintan las pantallas de consulta (no los formularios a medias).
  window.addEventListener('recetario:datos', () => {
    const r = location.hash.replace(/^#/, '') || '/hoy';
    if (/^\/(hoy|plan|compra|despensa|recetas|pautas|receta\/[a-z0-9-]+)$/.test(r)) pintar();
  });
  // Si quedó un borrador de la IA sin recoger (se cerró la app mientras tanto), se abre su pantalla.
  const sinRecoger = pendiente('crear') ? '#/crear/claude' : pendiente('capturas') ? '#/crear/fotos' : null;
  if (sinRecoger && ['', '#/hoy'].includes(location.hash)) history.replaceState(null, '', sinRecoger);
  await pintar();
  if (pendientes()) vaciarCola();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

arrancar();
export { estado };
