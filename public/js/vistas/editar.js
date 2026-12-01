// Crear («Escribirla yo») y editar una receta. Crear con Claude y desde fotos llegan en la fase 4.
import { api, estado, esc, t, icono, recetaPorId, actualizarReceta } from '../nucleo.js';
import { segmento } from './crear-ia.js';
import { recetaFinal } from '../sugerencias.js';

const filaIng = (i = {}, n) => `
  <div class="fila-ing" data-fila>
    <label class="sr" for="in-${n}">${esc(t('editar.ing_nombre'))}</label>
    <input class="campo" id="in-${n}" data-c="nombre" value="${esc(i.nombre ?? '')}" placeholder="${esc(t('editar.ing_nombre'))}" maxlength="120">
    <label class="sr" for="ig-${n}">${esc(t('editar.ing_gramos'))}</label>
    <input class="campo" id="ig-${n}" data-c="gramos" inputmode="decimal" value="${esc(i.gramos ?? '')}" placeholder="g">
    <label class="sr" for="im-${n}">${esc(t('editar.ing_medida'))}</label>
    <input class="campo" id="im-${n}" data-c="medida" value="${esc(i.medida ?? '')}" placeholder="${esc(t('editar.ing_medida'))}" maxlength="60">
    <button class="icono-btn" type="button" data-quitar aria-label="${esc(t('editar.ing_quitar'))}">×</button>
    <label class="op"><input type="checkbox" class="casilla" data-c="opcional" ${i.opcional ? 'checked' : ''}>${esc(t('editar.ing_opcional'))}
      <input type="hidden" data-c="grupo" value="${esc(i.grupo ?? '')}"><input type="hidden" data-c="gramos_aprox" value="${i.gramos_aprox ? '1' : ''}"><input type="hidden" data-c="ml" value="${i.ml ? '1' : ''}"></label>
  </div>`;

const filaPaso = (p = {}, n) => `
  <div class="fila-paso" data-paso>
    <span class="num-paso" aria-hidden="true">${n + 1}</span>
    <label class="sr" for="p-${n}">${esc(t('editar.paso_n', { n: n + 1 }))}</label>
    <textarea class="campo campo-area" id="p-${n}" maxlength="1500">${esc(p.texto ?? '')}</textarea>
    <button class="icono-btn" type="button" data-quitar aria-label="${esc(t('editar.paso_quitar'))}">×</button>
  </div>`;

export function pintar(vista, id) {
  const r = id && id !== '/crear' ? recetaPorId(id) : null;
  const nueva = !r;
  const c = estado.config.recetas;
  // Si viene de «Editar» en un borrador de la IA, se parte de ese borrador.
  const borrador = nueva && estado.borrador?.editando ? estado.borrador : null;
  const propuesto = borrador ? recetaFinal(borrador) : null;
  const base = r ?? propuesto ?? { nombre: '', momento: null, categoria: c.categorias[0], raciones: 2, ingredientes: [{}, {}, {}], pasos: [{}, {}], notas: [], equipo: [] };
  let cambios = false;
  const salirA = borrador ? '#/borrador' : nueva ? '#/recetas' : `#/receta/${r.id}`;

  vista.innerHTML = `
  <form class="cabecera" id="form" novalidate>
    <div class="barra-sup"><a class="enlace" href="${salirA}" id="cancelar">${esc(t('app.cancelar'))}</a></div>
    <div class="ante">${esc(nueva ? t('editar.ante_nueva') : t('editar.ante_editar'))}</div>
    <h1 class="titulo">${esc(nueva ? t('editar.titulo_nueva') : t('editar.titulo_editar'))}</h1>
    ${nueva && !borrador ? segmento('yo') : ''}

    <div class="campo-grupo"><label class="etiqueta" for="nombre">${esc(t('editar.nombre'))}</label>
      <input class="campo" id="nombre" required maxlength="120" value="${esc(base.nombre)}"></div>

    <div class="campo-grupo"><span class="etiqueta" id="et-momento">${esc(t('editar.momento'))}</span>
      <div class="chips" role="group" aria-labelledby="et-momento">
        <button type="button" class="chip" data-momento="" aria-pressed="${!base.momento}">${esc(t('editar.sin_momento'))}</button>
        ${c.momentos.map(m => `<button type="button" class="chip" data-momento="${esc(m)}" aria-pressed="${base.momento === m}">${esc(m)}</button>`).join('')}
      </div></div>

    <div class="campo-grupo"><label class="etiqueta" for="categoria">${esc(t('editar.categoria'))}</label>
      <select class="campo" id="categoria">${c.categorias.map(x => `<option ${base.categoria === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>

    <div class="tres-col">
      <div class="campo-grupo"><label class="etiqueta" for="raciones">${esc(t('editar.raciones'))}</label><input class="campo" id="raciones" inputmode="numeric" value="${esc(base.raciones ?? '')}"></div>
      <div class="campo-grupo"><label class="etiqueta" for="prep">${esc(t('editar.prep'))}</label><input class="campo" id="prep" inputmode="decimal" value="${esc(base.prep_min ?? '')}"></div>
      <div class="campo-grupo"><label class="etiqueta" for="coccion">${esc(t('editar.coccion'))}</label><input class="campo" id="coccion" inputmode="decimal" value="${esc(base.coccion_min ?? '')}"></div>
    </div>
    <div class="dos-col">
      <div class="campo-grupo"><label class="etiqueta" for="dificultad">${esc(t('editar.dificultad'))}</label>
        <select class="campo" id="dificultad"><option value="">—</option>${[1, 2, 3, 4, 5].map(n => `<option ${base.dificultad === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="campo-grupo"><label class="etiqueta" for="equipo">${esc(t('editar.equipo'))}</label><input class="campo" id="equipo" value="${esc((base.equipo ?? []).join(', '))}"></div>
    </div>

    <div class="sec">${esc(t('editar.ingredientes'))}</div>
    <div id="ings">${(base.ingredientes ?? []).map(filaIng).join('')}</div>
    <button type="button" class="btn2 ancho mt8" id="mas-ing">+ ${esc(t('editar.ing_anadir'))}</button>

    <div class="sec">${esc(t('editar.pasos'))}</div>
    <div id="pasos">${(base.pasos ?? []).map(filaPaso).join('')}</div>
    <button type="button" class="btn2 ancho mt8" id="mas-paso">+ ${esc(t('editar.paso_anadir'))}</button>

    <div class="campo-grupo"><label class="etiqueta" for="notas">${esc(t('editar.notas'))}</label>
      <textarea class="campo campo-area" id="notas" aria-describedby="notas-ayuda">${esc((base.notas ?? []).join('\n'))}</textarea>
      <span class="ayuda" id="notas-ayuda">${esc(t('editar.notas_ayuda'))}</span></div>

    ${nueva ? '' : `<div class="interruptor-fila"><span><b>${esc(t('editar.nueva_version'))}</b><br><span class="ayuda">${esc(t('editar.nueva_version_ayuda'))}</span></span>
      <button type="button" class="interruptor" role="switch" aria-checked="false" id="nv" aria-label="${esc(t('editar.nueva_version'))}"></button></div>
      <div class="campo-grupo oculto" id="cambio-g"><label class="etiqueta" for="cambio">${esc(t('editar.cambio'))}</label><input class="campo" id="cambio" maxlength="500"></div>`}
    <p class="aviso" role="alert" id="error"></p>
  </form>
  <div class="fija"><button class="btn1 ancho" id="guardar">${esc(nueva ? t('editar.guardar_nueva') : t('editar.guardar_editar'))}</button></div>`;

  const $ = s => vista.querySelector(s);
  let momento = base.momento ?? null;
  vista.querySelectorAll('[data-momento]').forEach(b => b.onclick = () => {
    momento = b.dataset.momento || null;
    vista.querySelectorAll('[data-momento]').forEach(x => x.setAttribute('aria-pressed', String((x.dataset.momento || null) === momento)));
    cambios = true;
  });
  const renumerar = () => vista.querySelectorAll('[data-paso] .num-paso').forEach((s, n) => { s.textContent = n + 1; });
  const enlazarQuitar = () => vista.querySelectorAll('[data-quitar]').forEach(b => b.onclick = () => { b.closest('[data-fila],[data-paso]').remove(); renumerar(); cambios = true; });
  enlazarQuitar();
  $('#mas-ing').onclick = () => { const n = vista.querySelectorAll('[data-fila]').length + Date.now() % 1000; $('#ings').insertAdjacentHTML('beforeend', filaIng({}, n)); enlazarQuitar(); $(`#in-${n}`).focus(); };
  $('#mas-paso').onclick = () => { const n = vista.querySelectorAll('[data-paso]').length; $('#pasos').insertAdjacentHTML('beforeend', filaPaso({}, n + Date.now() % 1000)); enlazarQuitar(); renumerar(); vista.querySelector('[data-paso]:last-child textarea').focus(); };
  $('#form').addEventListener('input', () => { cambios = true; });
  const nv = $('#nv');
  let nuevaVersion = false;
  if (nv) nv.onclick = () => { nuevaVersion = !nuevaVersion; nv.setAttribute('aria-checked', String(nuevaVersion)); $('#cambio-g').classList.toggle('oculto', !nuevaVersion); };
  $('#cancelar').onclick = e => { if (cambios && !confirm(t('editar.descartar'))) e.preventDefault(); };

  $('#guardar').onclick = async () => {
    const error = $('#error');
    const ingredientes = [...vista.querySelectorAll('[data-fila]')].map(f => {
      const v = k => f.querySelector(`[data-c="${k}"]`);
      return {
        nombre: v('nombre').value.trim(), gramos: v('gramos').value.trim() || null, medida: v('medida').value.trim() || null,
        opcional: v('opcional').checked, grupo: v('grupo').value || null, gramos_aprox: !!v('gramos_aprox').value, ml: !!v('ml').value,
      };
    }).filter(i => i.nombre);
    const pasos = [...vista.querySelectorAll('[data-paso] textarea')].map(x => ({ texto: x.value.trim() })).filter(p => p.texto);
    const cuerpo = {
      nombre: $('#nombre').value, momento, categoria: $('#categoria').value, estado: r?.estado ?? 'Por probar',
      raciones: $('#raciones').value || null, prep_min: $('#prep').value || null, coccion_min: $('#coccion').value || null,
      dificultad: $('#dificultad').value || null,
      equipo: $('#equipo').value.split(',').map(s => s.trim()).filter(Boolean),
      ingredientes, pasos, notas: $('#notas').value.split('\n').map(s => s.trim()).filter(Boolean),
      nueva_version: nuevaVersion, cambio: $('#cambio')?.value ?? '',
    };
    if (!cuerpo.nombre.trim()) { error.textContent = `${t('editar.nombre')}: falta.`; $('#nombre').focus(); return; }
    error.textContent = '';
    $('#guardar').disabled = true;
    try {
      if (borrador) Object.assign(cuerpo, {
        origen: propuesto.origen, avisos: propuesto.avisos ?? [], por_que: propuesto.por_que ?? [],
        capturas: borrador.capturas ?? [], fuente_origen: borrador.origen ?? '',
      });
      const guardada = nueva ? await api('POST', '/api/recetas', cuerpo) : await api('PUT', `/api/recetas/${r.id}`, cuerpo);
      actualizarReceta(guardada);
      if (borrador) estado.borrador = null;
      cambios = false;
      location.hash = `#/receta/${guardada.id}`;
    } catch (e) { error.textContent = e.message; $('#guardar').disabled = false; }
  };
  void icono;
}
