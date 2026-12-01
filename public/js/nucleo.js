// Núcleo de la app en el navegador: estado, textos, llamadas a la API y piezas comunes.

export const estado = {
  usuario: null, version: '', textos: {}, config: {}, nutricion: { tabla: { alimentos: {} }, etiquetas: {} },
  recetas: [], despensa: { categorias: [], productos: [] }, compra: { items: [] }, personal: { favoritas: [], hechas: [] },
  escalas: {},     // id de receta → factor (½, 1, 2…) mientras dura la visita
  temporales: {},  // id de receta → propuesta aplicada «solo a esta vez»
  borrador: null,  // receta propuesta por la IA, aún sin guardar
  propuesta: null, // propuesta de cambio abierta
  ia: null,
  pautas: null,    // lectura del archivo de pautas: { estado: 'ok', pautas } o { estado, motivo }
};

/** Texto de config/textos.json con {variables}. */
export function t(clave, vars = {}) {
  const [g, c] = clave.split('.');
  const base = estado.textos[g]?.[c] ?? clave;
  return base.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---- API ----
// Cambios sin conexión (fase 5): los que se hacen en la cocina (tachar la compra, la despensa, el plan,
// favoritas, «Cómo me salió») se guardan en una cola en este aparato y se mandan solos cuando vuelve
// la conexión con el ordenador, en el mismo orden. Fotos, IA y edición de recetas siguen pidiendo conexión.
const CLAVE_COLA = 'recetario_cola';
const leerCola = () => { try { return JSON.parse(localStorage.getItem(CLAVE_COLA) || '[]'); } catch { return []; } };
const guardarCola = c => { try { localStorage.setItem(CLAVE_COLA, JSON.stringify(c)); return true; } catch { return false; } };
export const pendientes = () => leerCola().length;
const cambios = n => (n === 1 ? t('app.cambios_1') : t('app.cambios_n', { n }));

// ---- Token CSRF (src/acceso.ts) ----
// Toda acción lleva el token en X-CSRF-Token. Si caduca (el ordenador se reinició),
// se pide otro y se repite una vez.
let token = null;
async function pedirToken() {
  const r = await fetch('/api/csrf', { credentials: 'same-origin', cache: 'no-store' });
  if (!r.ok) throw new Error(t('errores.servidor'));
  token = (await r.json()).token;
  return token;
}
/** Manda un cambio con el token. Si el ordenador dice que el token no vale, pide otro y repite una vez. */
async function enviarCambio(metodo, ruta, body, cabeceras = {}) {
  const una = async () => fetch(ruta, { method: metodo, headers: { ...cabeceras, 'X-CSRF-Token': token ?? await pedirToken() }, body, credentials: 'same-origin' });
  let r = await una();
  if (r.status === 403 && (await r.clone().json().catch(() => ({}))).csrf) { await pedirToken(); r = await una(); }
  return r;
}

let sinConexion = false;
function pintarAviso() {
  const aviso = document.getElementById('aviso-conexion');
  if (!aviso) return;
  const n = pendientes();
  const txt = sinConexion
    ? (n ? t('app.sin_conexion_cola', { n: cambios(n) }) : t('app.sin_conexion'))
    : (n ? t('app.enviando_cola', { n: cambios(n) }) : '');
  aviso.textContent = txt;
  aviso.hidden = !txt;
}
function marcarConexion(ok) {
  const antes = sinConexion;
  sinConexion = !ok;
  pintarAviso();
  if (antes && ok && pendientes()) vaciarCola();
}

let vaciando = null;
/** Manda la cola en orden. Para al primer fallo de red; lo que el ordenador rechaza se descarta y se avisa. */
export function vaciarCola() {
  if (vaciando) return vaciando;
  vaciando = (async () => {
    let enviados = 0, rechazados = 0;
    for (;;) {
      const cola = leerCola();
      if (!cola.length) break;
      const p = cola[0];
      let r;
      try {
        r = await enviarCambio(p.metodo, p.ruta, p.cuerpo === undefined ? undefined : JSON.stringify(p.cuerpo), { 'Content-Type': 'application/json' });
      } catch { sinConexion = true; break; }
      if (r.status >= 500) { sinConexion = true; break; }
      if (!r.ok) rechazados++; else enviados++;
      guardarCola(leerCola().slice(1));
    }
    if (!pendientes()) sinConexion = false;
    pintarAviso();
    if (enviados || rechazados) {
      if (rechazados) tostada(t('app.cola_rechazados', { n: cambios(rechazados) }));
      else tostada(t('app.cola_enviada', { n: cambios(enviados) }));
      try { await cargarTodo(); estado.plan = null; } catch { /* se queda con lo que había */ }
      window.dispatchEvent(new Event('recetario:datos'));
    }
  })().finally(() => { vaciando = null; });
  return vaciando;
}
// Se intenta al volver la conexión, al volver a la app y cada 20 s mientras quede algo.
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => vaciarCola());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && pendientes()) vaciarCola(); });
  setInterval(() => { if (pendientes()) vaciarCola(); }, 20000);
}

/**
 * Llamada a la API. Con `opciones.sinConexion` (una función que devuelve el resultado como quedaría),
 * si no hay conexión el cambio va a la cola y se devuelve ese resultado: la pantalla sigue como si se hubiera guardado.
 */
export async function api(metodo, ruta, cuerpo, opciones = {}) {
  const cabeceras = { ...opciones.cabeceras };
  let body;
  if (cuerpo instanceof Blob) { body = cuerpo; cabeceras['Content-Type'] = cuerpo.type; }
  else if (cuerpo !== undefined) { body = JSON.stringify(cuerpo); cabeceras['Content-Type'] = 'application/json'; }
  const aCola = () => {
    const cola = leerCola();
    cola.push({ metodo, ruta, cuerpo, cuando: new Date().toISOString() });
    if (!guardarCola(cola)) throw new Error(t('app.error_guardar'));
    pintarAviso();
    return opciones.sinConexion();
  };
  // Si ya hay cambios esperando, este va detrás de ellos para no cambiar el orden.
  if (metodo !== 'GET' && opciones.sinConexion && pendientes()) { const v = aCola(); vaciarCola(); return v; }
  let r;
  try {
    r = metodo === 'GET' ? await fetch(ruta, { credentials: 'same-origin' }) : await enviarCambio(metodo, ruta, body, cabeceras);
  } catch {
    marcarConexion(false);
    if (metodo !== 'GET' && opciones.sinConexion) return aCola();
    throw Object.assign(new Error(metodo === 'GET' ? t('app.sin_conexion') : t('app.error_guardar')), { red: true });
  }
  marcarConexion(!r.headers.get('x-desde-cache'));
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) { if (opciones.silencio) return null; throw Object.assign(new Error(datos.mensaje || datos.error || t('errores.servidor')), { estado: r.status }); }
  return datos;
}

export async function cargarTodo() {
  const inicio = await api('GET', '/api/inicio');
  Object.assign(estado, { usuario: inicio.usuario, version: inicio.version, textos: inicio.textos, config: inicio.config, nutricion: inicio.nutricion, pautas: inicio.pautas });
  const [recetas, despensa, compra, personal] = await Promise.all([
    api('GET', '/api/recetas'), api('GET', '/api/despensa'), api('GET', '/api/compra'), api('GET', '/api/personal'),
  ]);
  Object.assign(estado, { recetas, despensa, compra, personal });
}

export function actualizarReceta(r) {
  const i = estado.recetas.findIndex(x => x.id === r.id);
  if (i >= 0) estado.recetas[i] = r; else estado.recetas.push(r);
  estado.recetas.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

export const recetaPorId = id => estado.recetas.find(r => r.id === id);

/** La receta como se está cocinando: con los cambios «solo a esta vez» si los hay. */
export function recetaEnUso(id) {
  const r = recetaPorId(id);
  const tmp = estado.temporales?.[id];
  if (!r || !tmp) return r;
  return { ...r, ingredientes: tmp.ingredientes, pasos: tmp.pasos, temporal: tmp.titulo };
}

/** Estado de la IA (contador de hoy). */
export async function estadoIA() {
  try { estado.ia = await api('GET', '/api/ia/estado'); } catch { /* sin datos */ }
  return estado.ia;
}

// ---- Despensa ----
const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
export const productoDe = nombre => estado.despensa.productos.find(p => norm(p.nombre) === norm(nombre));

/** ¿Está en casa? Siempre o Tengo. Los ingredientes sin producto (agua) cuentan como sí. */
export function loTengo(ing) {
  if (!ing.producto) return true;
  const p = productoDe(ing.producto);
  return !!p && p.estado !== 'acabo';
}

export function puedoHacerla(r) {
  const ings = (r.ingredientes ?? []).filter(i => !i.opcional);
  return ings.length > 0 && ings.every(loTengo);
}

// ---- Piezas de pantalla ----
let temporizadorTostada;
export function tostada(msg) {
  const el = document.getElementById('tostada');
  el.textContent = msg;
  clearTimeout(temporizadorTostada);
  temporizadorTostada = setTimeout(() => { el.textContent = ''; }, 3200);
}

/** Abre una hoja inferior. Devuelve { el, cerrar }. Cierra con Escape o tocando fuera. */
export function hoja(html, { etiqueta = '', alCerrar } = {}) {
  const capa = document.getElementById('capa');
  const anterior = document.activeElement;
  capa.innerHTML = `<div class="velo" data-cerrar></div><section class="hoja" role="dialog" aria-modal="true" aria-label="${esc(etiqueta)}"><div class="tirador" aria-hidden="true"></div>${html}</section>`;
  const el = capa.querySelector('.hoja');
  const cerrar = () => {
    capa.innerHTML = '';
    document.removeEventListener('keydown', teclas);
    anterior?.focus?.();
    alCerrar?.();
  };
  const teclas = e => {
    if (e.key === 'Escape') cerrar();
    if (e.key === 'Tab') {
      const f = [...el.querySelectorAll('button, [href], input, select, textarea')].filter(x => !x.disabled);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  document.addEventListener('keydown', teclas);
  capa.querySelector('[data-cerrar]').addEventListener('click', cerrar);
  (el.querySelector('button, [href], input') ?? el).focus();
  return { el, cerrar };
}

/** Lo que va entre `comillas de código`. Si es el archivo de una de sus recetas, sale el nombre de la receta. */
function codigo(c) {
  const m = /^([a-z0-9-]+)\.md$/.exec(c);
  if (!m) return `<code>${c}</code>`;
  const r = estado.recetas.find(x => x.fuente?.archivo?.endsWith(`/${c}`));
  return r ? `<a class="enlace" href="#/receta/${esc(r.id)}">${esc(r.nombre)}</a>` : m[1].replace(/-/g, ' ');
}

/** Markdown mínimo de las notas: **negrita**, `código`, listas con «- » y párrafos. */
export function md(texto) {
  const lineas = String(texto ?? '').split('\n');
  let html = '', enLista = false;
  // eslint-disable-next-line prefer-const
  const enLinea = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, (_, c) => codigo(c));
  let tabla = [];
  const cerrarTabla = () => {
    if (!tabla.length) return;
    const filas = tabla.filter(f => !/^\|\s*-/.test(f)).map(f => f.replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
    const [cab, ...resto] = filas;
    html += `<div class="tabla-md"><table><thead><tr>${cab.map(c => `<th scope="col">${enLinea(c)}</th>`).join('')}</tr></thead><tbody>${resto.map(f => `<tr>${f.map((c, i) => i === 0 ? `<th scope="row">${enLinea(c)}</th>` : `<td>${enLinea(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    tabla = [];
  };
  for (const l of lineas) {
    if (l.trim().startsWith('|')) { if (enLista) { html += '</ul>'; enLista = false; } tabla.push(l.trim()); continue; }
    cerrarTabla();
    const m = l.match(/^\s*[-*]\s+(.*)$/);
    if (m) { if (!enLista) { html += '<ul>'; enLista = true; } html += `<li>${enLinea(m[1])}</li>`; continue; }
    if (enLista) { html += '</ul>'; enLista = false; }
    if (l.trim()) html += `<p>${enLinea(l.trim())}</p>`;
  }
  cerrarTabla();
  if (enLista) html += '</ul>';
  return html;
}

const RE_TIEMPO = /(\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?\s*(?:°C|ºC|min\b|minutos\b|s\b|seg\b|horas?\b|h\b|W\b))/g;
/** Tiempos y temperaturas resaltados dentro de un paso (ya escapado). */
export const resaltar = texto => md(texto).replace(/^<p>|<\/p>$/g, '').replace(RE_TIEMPO, '<span class="hl">$1</span>');

/** Primer tiempo de un paso, en segundos (para el temporizador). */
export function tiempoDePaso(texto) {
  const m = String(texto).match(/(\d+(?:[.,]\d+)?)(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?\s*(min\b|minutos\b|s\b|seg\b|horas?\b)/);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  return Math.round(/^h/.test(m[2]) ? n * 3600 : /^m/.test(m[2]) ? n * 60 : n);
}

/** Fecha local en AAAA-MM-DD (no UTC: a medianoche cambiaría de día). */
export const fechaLocal = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const deFecha = f => { const [a, m, d] = f.split('-').map(Number); return new Date(a, m - 1, d, 12); };
export const sumarDias = (f, n) => { const d = deFecha(f); d.setDate(d.getDate() + n); return fechaLocal(d); };
export const lunesDe = f => sumarDias(f, -((deFecha(f).getDay() + 6) % 7));
export const INICIAL_DIA = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export function fechaHumana(iso, conDia = true) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? deFecha(iso) : new Date(iso);
  return `${conDia ? DIAS[d.getDay()] + ' ' : ''}${d.getDate()} ${MESES[d.getMonth()]}`;
}

export const minutos = n => (n == null ? '—' : n < 1 ? `${Math.round(n * 60)} s` : n % 1 ? `${Math.round(n * 60)} s` : `${n} min`);

export const factorTexto = f => ({ 0.5: '½', 0.25: '¼', 1.5: '1 ½' }[f] ?? String(f));

export const icono = {
  volver: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>',
  editar: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  mas: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  camara: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  galeria: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m3 16 5-5 5 5 3-3 5 5"/></svg>',
  cuenco: '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#3A2A22" stroke-opacity=".45" stroke-width="1.4" aria-hidden="true"><path d="M3 12h18a9 9 0 0 1-18 0Z"/><path d="M8 8c0-2 2-2 2-4M13 8c0-2 2-2 2-4"/></svg>',
  buscar: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  flecha: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>',
  luz: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
};

export const portada = r => (r.fotos ?? []).find(f => f.portada) ?? (r.fotos ?? [])[0];
export const urlFoto = (r, f) => `/fotos/${encodeURIComponent(r.id)}/${encodeURIComponent(f.archivo)}`;

/** Última valoración de la receta (de «Cómo me salió»). */
export function ultimaHecha(id) {
  const h = estado.personal.hechas.filter(x => x.receta === id);
  return h[h.length - 1] ?? null;
}

export const estrellasTexto = n => '★'.repeat(n) + '☆'.repeat(5 - n);
