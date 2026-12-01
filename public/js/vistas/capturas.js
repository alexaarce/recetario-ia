// Receta desde capturas (maqueta 5a). Las capturas se reducen en el móvil, se suben y se interpretan.
import { api, estado, esc, t, tostada, estadoIA } from '../nucleo.js';
import { pedirIA, recogerIA, pendiente, olvidar, textoEspera } from '../ia.js';
import { reducir, elegirArchivos } from './fotos.js';
import { segmento } from './crear-ia.js';

const elegidas = []; // { archivo: File, url }
let origen = '';
let error = '';
let subiendo = false;
let avance = null;
const atendidas = new WeakSet();
let pintarAhora = () => {};
const aqui = () => location.hash === '#/crear/fotos';

function alEsperar(a) {
  avance = a;
  const linea = aqui() && document.getElementById('estado');
  if (linea) linea.textContent = textoEspera(a);
}

/** Espera el borrador. Si ya no se está en esta pantalla, avisa y lo deja guardado para cuando se vuelva. */
function atender(promesa) {
  if (atendidas.has(promesa)) return;
  atendidas.add(promesa);
  promesa.then(r => {
    if (!aqui()) { tostada(t('ia.listo_en', { donde: t('editar.fotos') })); return; }
    olvidar('capturas');
    if (!r.receta) { error = t('capturas.reinicia'); pintarAhora(); return; } // el ordenador sigue con la versión anterior
    // Si la app se cerró mientras tanto, las miniaturas ya no están en el móvil (las capturas sí quedaron en el ordenador).
    estado.borrador = { receta: r.receta, tipo: 'capturas', sugerencias: r.sugerencias, aceptadas: [], capturas: r.ids, origen: r.origen, urls: elegidas.map(c => c.url) };
    location.hash = '#/borrador';
  }).catch(async e => {
    if (e.cancelado) return;
    error = e.message;
    await estadoIA();
    pintarAhora();
  });
}

export async function pintar(vista) {
  await estadoIA();
  const repintar = () => {
    const ia = estado.ia;
    const esperando = !!pendiente('capturas') && !error;
    const ocupado = subiendo || esperando;
    const boton = subiendo ? t('capturas.subiendo') : esperando ? t('capturas.interpretando') : error ? t('ia.reintentar') : t('capturas.boton');
    vista.innerHTML = `
    <div class="cabecera">
      <div class="barra-sup"><a class="enlace" href="#/hoy">${esc(t('app.cancelar'))}</a></div>
      <div class="ante">${esc(t('editar.ante_nueva'))}</div>
      <h1 class="titulo">${esc(t('capturas.titulo'))}</h1>
      ${segmento('fotos')}
      <div class="sec">${esc(t('capturas.tus', { n: elegidas.length }))}</div>
      <p class="ayuda mt8">${esc(t('capturas.ayuda'))}</p>
      <div class="capturas-rejilla">
        ${elegidas.map((c, i) => `<button class="captura" data-quitar="${i}" aria-label="${esc(t('capturas.quitar', { n: i + 1 }))}">
          <img src="${c.url}" alt=""><span class="num-captura" aria-hidden="true">${i + 1}</span><span class="x-captura" aria-hidden="true">×</span></button>`).join('')}
        ${elegidas.length < 10 ? `<button class="captura-mas" id="mas" aria-label="${esc(t('capturas.anadir'))}">+</button>` : ''}
      </div>
      <div class="campo-grupo"><label class="etiqueta" for="origen">${esc(t('capturas.origen'))}</label>
        <input class="campo" id="origen" maxlength="300" value="${esc(origen)}" placeholder="${esc(t('capturas.origen_ayuda'))}"></div>
      <p class="ayuda mt14">${esc(t('capturas.literal'))}</p>
      <p class="aviso" role="alert" id="error">${esc(error)}</p>
    </div>
    <div class="fija">
      <button class="btn1 ancho" id="ok" ${!ocupado && elegidas.length ? '' : 'disabled'}>${esc(boton)}</button>
      <p class="ayuda mt8" role="status" id="estado">${esperando ? esc(textoEspera(avance ?? {})) : esc(t('capturas.nota')) + (ia ? ' · ' + esc(t('ia.contador', { n: ia.usadas, l: ia.limite })) : '')}</p>
      ${esperando ? `<button class="enlace" id="dejar">${esc(t('ia.dejar'))}</button>` : ''}
    </div>`;
    const $ = s => vista.querySelector(s);
    vista.querySelectorAll('[data-quitar]').forEach(b => b.onclick = () => { URL.revokeObjectURL(elegidas[b.dataset.quitar].url); elegidas.splice(Number(b.dataset.quitar), 1); repintar(); });
    $('#origen').oninput = e => { origen = e.target.value; };
    $('#mas')?.addEventListener('click', async () => {
      const archivos = await elegirArchivos({ varias: true });
      if (!archivos.length) return;
      for (const f of archivos) if (elegidas.length < 10) elegidas.push({ archivo: f, url: URL.createObjectURL(f) });
      error = '';
      pintarAhora();
    });
    $('#dejar')?.addEventListener('click', () => { olvidar('capturas'); repintar(); });
    $('#ok').onclick = async () => {
      error = ''; avance = null; subiendo = true; repintar();
      try {
        const ids = [];
        for (const c of elegidas) {
          const blob = await reducir(c.archivo, estado.config.fotos.lado_largo_px);
          ids.push((await api('POST', '/api/capturas', blob)).id);
        }
        atender(pedirIA('capturas', '/api/ia/capturas', { ids, origen }, { alEsperar }));
      } catch (e) {
        error = e.message;
      }
      subiendo = false;
      pintarAhora();
    };
  };
  pintarAhora = () => { if (aqui()) repintar(); };
  if (pendiente('capturas')) { error = ''; atender(recogerIA('capturas', alEsperar)); }
  repintar();
}
