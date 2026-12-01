// Modo cocinar. Brief 7.4: un paso cada vez, pantalla encendida, temporizador y paso a paso deslizando.
import { estado, esc, t, resaltar, tiempoDePaso, recetaEnUso, factorTexto } from '../nucleo.js';
import { escalarIngrediente } from '../escalar.js';
import { abrirChat } from './chat.js';

const pasoGuardado = {}; // id → paso, para volver al mismo paso después del chat o de una propuesta

const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const IGNORAR = new Set(['harina', 'aceite', 'polvo', 'bebida', 'chocolate', 'crema', 'mantequilla']);

/** Ingredientes que se nombran en el texto del paso. */
function ingredientesDelPaso(r, texto, factor) {
  const tx = norm(texto);
  return (r.ingredientes ?? []).filter(i => {
    const palabras = norm(i.producto ?? i.nombre).split(/[^a-z]+/).filter(p => p.length > 3);
    const clave = palabras.find(p => !IGNORAR.has(p)) ?? palabras[0];
    return clave && tx.includes(clave.slice(0, Math.max(4, clave.length - 2)));
  }).map(i => {
    const e = escalarIngrediente(i, factor);
    return `${e.gramos ?? e.medida ?? ''} ${i.nombre}`.trim();
  });
}

const mmss = s => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

export function pintar(vista, id) {
  const r = recetaEnUso(id);
  if (!r) { location.hash = '#/recetas'; return; }
  const factor = estado.escalas[id] ?? 1;
  const pasos = r.pasos ?? [];
  let n = Math.min(pasoGuardado[id] ?? 0, Math.max(0, (r.pasos ?? []).length - 1));
  let restante = null, total = null, intervalo = null, corriendo = false;
  let candado = null;

  const pedirPantalla = async () => {
    try { candado = await navigator.wakeLock?.request('screen'); } catch { candado = null; }
    const ind = vista.querySelector('#pantalla');
    if (ind) ind.hidden = !candado;
  };
  const alVolver = () => { if (document.visibilityState === 'visible') pedirPantalla(); };

  const pararReloj = () => { clearInterval(intervalo); intervalo = null; corriendo = false; };

  const pintarPaso = () => {
    pararReloj();
    if (!pasos.length) {
      vista.innerHTML = `<div class="cocinar"><div class="barra-sup"><a class="volver" href="#/receta/${esc(id)}">${esc(t('cocinar.salir'))}</a></div><p>${esc(t('cocinar.sin_pasos'))}</p></div>`;
      return;
    }
    const p = pasos[n];
    pasoGuardado[id] = n;
    total = tiempoDePaso(p.texto);
    restante = total;
    const ings = ingredientesDelPaso(r, p.texto, factor);
    const ultimo = n === pasos.length - 1;
    vista.innerHTML = `
    <div class="cocinar" id="zona">
      <div class="barra-sup">
        <a class="volver" href="#/receta/${esc(id)}">${esc(t('cocinar.salir'))}</a>
        <span class="estado-pantalla" id="pantalla" hidden>${esc(t('cocinar.pantalla'))}</span>
        <button class="btn2 btn-chat" id="chat">${esc(t('chat.abrir'))}</button>
      </div>
      <h1 class="sr">${esc(r.nombre)}</h1>
      ${r.temporal ? `<p class="ayuda">${esc(t('propuesta.temporal', { titulo: r.temporal }))}</p>` : ''}
      <div class="ayuda">${esc(t('cocinar.paso', { n: n + 1, t: pasos.length }))}${factor !== 1 ? ' · ' + esc(t('cocinar.escala', { x: factorTexto(factor) + '×' })) : ''}</div>
      <div class="progreso" role="progressbar" aria-valuemin="1" aria-valuemax="${pasos.length}" aria-valuenow="${n + 1}" aria-label="${esc(t('cocinar.paso', { n: n + 1, t: pasos.length }))}"><span id="barra"></span></div>
      ${ings.length ? `<div class="chips mt14">${ings.map(x => `<span class="chip">${esc(x)}</span>`).join('')}</div>` : ''}
      <p class="texto-paso" aria-live="polite">${resaltar(p.texto)}</p>
      ${total ? `<div class="reloj" id="reloj" role="timer" aria-label="${esc(t('cocinar.temporizador'))}">
        <span class="t" id="tiempo">${mmss(total)}</span>
        <div class="fila-botones"><button class="btn1" id="iniciar">${esc(t('cocinar.iniciar'))}</button></div>
      </div>
      <div class="ayuda mt8" id="aviso-reloj" role="status" aria-live="assertive"></div>` : ''}
      <div class="pie-cocinar">
        <button class="btn2" id="ant" ${n === 0 ? 'disabled' : ''}>${esc(t('cocinar.anterior'))}</button>
        <button class="btn1" id="sig">${esc(ultimo ? t('cocinar.terminar') : t('cocinar.siguiente'))}</button>
      </div>
    </div>`;
    vista.querySelector('#barra').style.width = `${((n + 1) / pasos.length) * 100}%`;
    vista.querySelector('#pantalla').hidden = !candado;
    vista.querySelector('#chat').onclick = () => abrirChat(id, { escala: factor, paso: n + 1, total: pasos.length, volver: `#/receta/${id}/cocinar` });
    vista.querySelector('#ant').onclick = () => { if (n > 0) { n--; pintarPaso(); } };
    vista.querySelector('#sig').onclick = () => {
      if (ultimo) { delete pasoGuardado[id]; location.hash = `#/receta/${id}/salio`; return; }
      n++; pintarPaso();
    };
    const iniciar = vista.querySelector('#iniciar');
    if (iniciar) iniciar.onclick = () => {
      const reloj = vista.querySelector('#reloj');
      if (corriendo) { pararReloj(); iniciar.textContent = t('cocinar.seguir'); reloj.classList.remove('corre'); return; }
      if (restante <= 0) { restante = total; reloj.classList.remove('fin'); }
      corriendo = true; iniciar.textContent = t('cocinar.pausar'); reloj.classList.add('corre');
      const fin = Date.now() + restante * 1000;
      intervalo = setInterval(() => {
        restante = Math.round((fin - Date.now()) / 1000);
        vista.querySelector('#tiempo').textContent = mmss(restante);
        if (restante <= 0) {
          pararReloj();
          reloj.classList.remove('corre'); reloj.classList.add('fin');
          vista.querySelector('#tiempo').textContent = '0:00';
          vista.querySelector('#aviso-reloj').textContent = t('cocinar.tiempo_fin');
          iniciar.textContent = t('cocinar.reiniciar');
          navigator.vibrate?.([300, 150, 300]);
        }
      }, 250);
    };
  };

  // Deslizar a izquierda o derecha para cambiar de paso.
  let x0 = null;
  const inicioToque = e => { x0 = e.touches[0].clientX; };
  const finToque = e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) < 60) return;
    if (dx < 0 && n < pasos.length - 1) { n++; pintarPaso(); }
    if (dx > 0 && n > 0) { n--; pintarPaso(); }
  };
  vista.addEventListener('touchstart', inicioToque, { passive: true });
  vista.addEventListener('touchend', finToque);
  document.addEventListener('visibilitychange', alVolver);

  pintarPaso();
  pedirPantalla();

  return () => {
    pararReloj();
    candado?.release?.().catch(() => {});
    vista.removeEventListener('touchstart', inicioToque);
    vista.removeEventListener('touchend', finToque);
    document.removeEventListener('visibilitychange', alVolver);
  };
}
