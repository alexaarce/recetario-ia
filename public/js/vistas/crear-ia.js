// Crear con Claude (brief 7.8, maqueta A-Crear). Devuelve un borrador que se revisa antes de guardar.
import { estado, esc, t, tostada, productoDe, estadoIA } from '../nucleo.js';
import { pedirIA, recogerIA, pendiente, olvidar, textoEspera } from '../ia.js';
import { pautas } from './mis-pautas.js';

/** Selector «Escribirla yo · Con Claude · Desde fotos» (enlaces a las tres pantallas). */
export const segmento = activo => `<nav class="segmento" aria-label="${esc(t('editar.titulo_nueva'))}">
  <a href="#/crear" aria-current="${activo === 'yo' ? 'page' : 'false'}">${esc(t('editar.yo'))}</a>
  <a href="#/crear/claude" aria-current="${activo === 'claude' ? 'page' : 'false'}">${esc(t('editar.claude'))}</a>
  <a href="#/crear/fotos" aria-current="${activo === 'fotos' ? 'page' : 'false'}">${esc(t('editar.fotos'))}</a>
</nav>`;

// Lo que no se toca (momento, categoría, raciones, tiempo) no se manda: Claude lo saca de lo que se escribe.
const form = { abierto: false, momento: null, categoria: null, usarCasa: true, seguirPautas: true, adaptar: true, ingredientes: [], tiempo: null, raciones: null, idea: '' };
let error = '';
let avance = null;                // { segundos, sinSenal } mientras se espera
const atendidas = new WeakSet();  // para no atender dos veces la misma espera
let pintarAhora = () => {};
const aqui = () => location.hash === '#/crear/claude';

function alEsperar(a) {
  avance = a;
  const linea = aqui() && document.getElementById('estado-ia');
  if (linea) linea.textContent = textoEspera(a);
}

/** Espera el borrador. Si ya no se está en esta pantalla, avisa y lo deja guardado para cuando se vuelva. */
function atender(promesa) {
  if (atendidas.has(promesa)) return;
  atendidas.add(promesa);
  promesa.then(r => {
    if (!aqui()) { tostada(t('ia.listo_en', { donde: t('editar.claude') })); return; }
    const adaptada = pendiente('crear')?.extra?.adaptar ?? true;
    olvidar('crear');
    estado.borrador = { receta: r.borrador, tipo: 'claude', adaptada };
    location.hash = '#/borrador';
  }).catch(async e => {
    if (e.cancelado) return;
    error = e.message;
    await estadoIA();
    if (aqui()) pintarAhora();
  });
}

export async function pintar(vista) {
  const c = estado.config.recetas;
  await estadoIA();

  const hayPautas = !!pautas();
  const repintar = () => {
    const ia = estado.ia;
    const esperando = !!pendiente('crear') && !error;
    const enCasa = estado.despensa.productos.filter(p => p.estado !== 'acabo').length;
    vista.innerHTML = `
    <div class="cabecera">
      <div class="barra-sup"><a class="enlace" href="#/hoy">${esc(t('app.cancelar'))}</a></div>
      <div class="ante">${esc(t('editar.ante_nueva'))}</div>
      <h1 class="titulo">${esc(t('crear_ia.titulo'))}</h1>
      ${segmento('claude')}

      <div class="campo-grupo"><label class="etiqueta" for="idea">${esc(t('crear_ia.idea'))}</label>
        <textarea class="campo campo-area campo-prompt" id="idea" maxlength="4000" placeholder="${esc(t('crear_ia.idea_ayuda'))}">${esc(form.idea)}</textarea></div>

      <div class="interruptor-fila"><span><b>${esc(t('crear_ia.usar_casa'))}</b><br><span class="ayuda">${esc(t('crear_ia.usar_casa_ayuda', { n: enCasa }))}</span></span>
        <button class="interruptor" role="switch" aria-checked="${form.usarCasa}" id="casa" aria-label="${esc(t('crear_ia.usar_casa'))}"></button></div>

      <div class="interruptor-fila"><span><b>${esc(t('crear_ia.adaptar'))}</b><br><span class="ayuda">${esc(form.adaptar ? t('crear_ia.adaptar_si') : t('crear_ia.adaptar_no'))}</span></span>
        <button class="interruptor" role="switch" id="adaptar" aria-checked="${form.adaptar}" aria-label="${esc(t('crear_ia.adaptar'))}"></button></div>

      <details class="ajustes"${form.abierto ? ' open' : ''}><summary>${esc(t('crear_ia.ajustar'))}</summary>
      <div class="campo-grupo"><span class="etiqueta" id="et-m">${esc(t('crear_ia.momento'))}</span>
        <div class="chips" role="group" aria-labelledby="et-m">
          <button class="chip" data-m="" aria-pressed="${!form.momento}">${esc(t('crear_ia.cualquiera'))}</button>
          ${c.momentos.map(m => `<button class="chip" data-m="${esc(m)}" aria-pressed="${form.momento === m}">${esc(m)}</button>`).join('')}
        </div></div>

      <div class="campo-grupo"><span class="etiqueta" id="et-c">${esc(t('crear_ia.categoria'))}</span>
        <div class="chips" role="group" aria-labelledby="et-c">
          <button class="chip" data-c="" aria-pressed="${!form.categoria}">${esc(t('crear_ia.cualquiera'))}</button>
          ${c.categorias.map(x => `<button class="chip" data-c="${esc(x)}" aria-pressed="${form.categoria === x}">${esc(x)}</button>`).join('')}
        </div></div>

      ${form.usarCasa ? `<div class="campo-grupo"><span class="etiqueta">${esc(t('crear_ia.si_o_si'))}</span>
        <div class="chips">${form.ingredientes.map((n, i) => `<button class="chip" data-quitar="${i}" aria-label="${esc(n)}: quitar">${esc(n)} ×</button>`).join('')}</div>
        <form id="mas-ing" class="anadir-fila mt8">
          <label class="sr" for="ing">${esc(t('crear_ia.anadir_ing_et'))}</label>
          <input class="campo" id="ing" list="productos" maxlength="80" placeholder="${esc(t('crear_ia.anadir_ing_et'))}">
          <datalist id="productos">${estado.despensa.productos.filter(p => p.estado !== 'acabo').map(p => `<option value="${esc(p.nombre)}">`).join('')}</datalist>
          <button class="btn2" type="submit">${esc(t('crear_ia.anadir_ing'))}</button>
        </form></div>` : ''}

      <div class="interruptor-fila"><span><b>${esc(t('crear_ia.pautas'))}</b><br><span class="ayuda">${esc(hayPautas ? t('crear_ia.pautas_ayuda') : t('crear_ia.pautas_sin'))}</span></span>
        <button class="interruptor" role="switch" id="pautas" aria-checked="${hayPautas && form.seguirPautas}" ${hayPautas ? '' : 'disabled'} aria-label="${esc(t('crear_ia.pautas'))}"></button></div>

      <div class="dos-col">
        <div class="campo-grupo"><span class="etiqueta" id="et-t">${esc(t('crear_ia.tiempo'))}</span>
          <div class="chips" role="group" aria-labelledby="et-t">${[15, 30, 45].map(n => `<button class="chip" data-t="${n}" aria-pressed="${form.tiempo === n}">${n}</button>`).join('')}
          <button class="chip" data-t="" aria-pressed="${form.tiempo === null}">${esc(t('crear_ia.sin_limite'))}</button></div></div>
        <div class="campo-grupo"><span class="etiqueta">${esc(t('crear_ia.raciones'))}</span>
          <div class="mas-menos"><button class="redondo" id="menos" aria-label="${esc(t('ficha.menos_raciones'))}">−</button><span class="dato-val" aria-live="polite">${form.raciones ?? t('crear_ia.raciones_auto')}</span><button class="redondo" id="mas" aria-label="${esc(t('ficha.mas_raciones'))}">+</button></div></div>
      </div>
      </details>
      <p class="aviso" role="alert" id="error">${esc(error)}</p>
    </div>
    <div class="fija">
      <button class="btn1 ancho" id="crear" ${esperando ? 'disabled' : ''}>${esc(esperando ? t('crear_ia.creando') : error ? t('ia.reintentar') : t('crear_ia.boton'))}</button>
      <p class="ayuda mt8" id="estado-ia" role="status">${esperando ? esc(textoEspera(avance ?? {})) : esc(t('crear_ia.nota')) + (ia ? ' · ' + esc(t('ia.contador', { n: ia.usadas, l: ia.limite })) : '')}</p>
      ${esperando ? `<button class="enlace" id="dejar">${esc(t('ia.dejar'))}</button>` : ''}
    </div>`;

    const $ = s => vista.querySelector(s);
    vista.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { form.momento = b.dataset.m || null; form.abierto = true; repintar(); });
    vista.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { form.categoria = b.dataset.c || null; form.abierto = true; repintar(); });
    vista.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { form.tiempo = b.dataset.t ? Number(b.dataset.t) : null; form.abierto = true; repintar(); });
    vista.querySelectorAll('[data-quitar]').forEach(b => b.onclick = () => { form.ingredientes.splice(Number(b.dataset.quitar), 1); form.abierto = true; repintar(); });
    $('#casa').onclick = () => { form.usarCasa = !form.usarCasa; repintar(); };
    $('#adaptar').onclick = () => { form.adaptar = !form.adaptar; repintar(); };
    $('.ajustes').addEventListener('toggle', e => { form.abierto = e.target.open; });
    $('#pautas').onclick = () => { form.seguirPautas = !form.seguirPautas; form.abierto = true; repintar(); };
    $('#menos').onclick = () => { form.raciones = Math.max(1, (form.raciones ?? 2) - 1); form.abierto = true; repintar(); };
    $('#mas').onclick = () => { form.raciones = Math.min(50, (form.raciones ?? 2) + 1); form.abierto = true; repintar(); };
    $('#idea').oninput = e => { form.idea = e.target.value; };
    $('#mas-ing')?.addEventListener('submit', e => {
      e.preventDefault();
      const v = $('#ing').value.trim();
      if (v && !form.ingredientes.includes(v)) form.ingredientes.push(productoDe(v)?.nombre ?? v);
      form.abierto = true; repintar(); $('#ing')?.focus();
    });
    $('#dejar')?.addEventListener('click', () => { olvidar('crear'); repintar(); });
    $('#crear').onclick = () => {
      error = ''; avance = null;
      atender(pedirIA('crear', '/api/ia/crear', {
        momento: form.momento, categoria: form.categoria, raciones: form.raciones, tiempo_max: form.tiempo,
        usar_casa: form.usarCasa, ingredientes: form.usarCasa ? form.ingredientes : [], idea: form.idea,
        seguir_pautas: hayPautas && form.seguirPautas, adaptar: form.adaptar,
      }, { extra: { adaptar: form.adaptar }, alEsperar }));
      repintar();
    };
  };
  pintarAhora = repintar;
  // Un pedido que quedó sin recoger (se salió de la app o se perdió la señal): se sigue esperando.
  if (pendiente('crear')) { error = ''; atender(recogerIA('crear', alEsperar)); }
  repintar();
}
