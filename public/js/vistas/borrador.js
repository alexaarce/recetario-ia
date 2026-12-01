// Borrador de la IA: «Con Claude», o la receta copiada de las fotos con sus sugerencias aparte. Nada se guarda sin «Guardar».
import { api, estado, esc, t, icono, md, resaltar, tostada, actualizarReceta } from '../nucleo.js';
import { recetaFinal } from '../sugerencias.js';

const cant = i => [i.gramos != null ? `${i.gramos} ${i.ml ? 'ml' : 'g'}` : null, i.medida].filter(Boolean).join(' · ');

export function cuerpoGuardar(b) {
  const r = recetaFinal(b);
  return {
    nombre: r.nombre, momento: r.momento, categoria: r.categoria, raciones: r.raciones, prep_min: r.prep_min, coccion_min: r.coccion_min,
    dificultad: r.dificultad, equipo: r.equipo, ingredientes: r.ingredientes, pasos: r.pasos, notas: r.notas ?? [],
    origen: r.origen, avisos: r.avisos ?? [], por_que: r.por_que ?? [], capturas: b.capturas ?? [], fuente_origen: b.origen ?? '',
  };
}

export async function guardarBorrador(b) {
  const g = await api('POST', '/api/recetas', cuerpoGuardar(b));
  actualizarReceta(g);
  estado.borrador = null;
  tostada(t('borrador.guardada'));
  location.hash = `#/receta/${g.id}`;
}

export function pintar(vista) {
  const b = estado.borrador;
  if (!b) { vista.innerHTML = `<div class="cabecera"><p class="aviso" role="alert">${esc(t('borrador.no_hay'))}</p><a href="#/crear/claude">${esc(t('crear_ia.titulo'))}</a></div>`; return; }
  const esCapturas = b.tipo === 'capturas';
  b.aceptadas ??= [];
  const r = recetaFinal(b);
  const avisos = b.receta.avisos ?? [];
  const nuevos = new Set(b.aceptadas.map(n => b.sugerencias?.[n]?.nuevo?.nombre).filter(Boolean));
  const datos = [r.momento ?? r.categoria, r.raciones ? `${r.raciones} ${t('ficha.raciones').toLowerCase()}` : null, r.coccion_min != null ? `${r.coccion_min} min` : null, (r.equipo ?? []).join(', ')];

  const sugerencias = () => `<div class="sec">${esc(t('borrador.sugerencias'))}</div>
    <p class="ayuda mt8">${esc(b.sugerencias.length ? t('borrador.sugerencias_ayuda') : t('borrador.sin_sugerencias'))}</p>
    ${b.sugerencias.map((c, n) => { const si = b.aceptadas.includes(n); return `<div class="sugerencia">
      <div class="cambio"><span class="marca ${c.tipo}">${esc(t('propuesta.' + c.tipo))}</span><div>
        <b>${esc(c.que)}</b>${c.antes ? `: <span class="antes">${esc(c.antes)}</span>` : ''}${c.despues ? ` → <b>${esc(c.despues)}</b>` : ''}<span class="para">${esc(c.porque)}</span>${c.nota ? `<span class="para">${esc(t('borrador.nota'))}: ${esc(c.nota)}</span>` : ''}</div></div>
      <div class="si-no" role="group" aria-label="${esc(c.que)}">
        <button type="button" class="chip" data-sug="${n}" data-si="1" aria-pressed="${si}">${esc(t('borrador.si'))}</button>
        <button type="button" class="chip" data-sug="${n}" data-si="" aria-pressed="${!si}">${esc(t('borrador.no'))}</button>
      </div></div>`; }).join('')}`;

  vista.innerHTML = `
  <div class="cabecera">
    <div class="barra-sup">
      <a class="volver" href="${esCapturas ? '#/crear/fotos' : '#/crear/claude'}">${icono.volver}${esc(esCapturas ? t('editar.fotos') : t('editar.claude'))}</a>
      <span class="tag">${esc(t('borrador.estado'))}</span>
    </div>
    <div class="ante">${esc(esCapturas ? t('borrador.ante_capturas', { n: b.capturas.length }) : t('borrador.ante_claude'))}</div>
    <h1 class="titulo-receta mt4">${esc(r.nombre)}</h1>
    ${esCapturas && b.urls?.length ? `<div class="miniaturas mt8">${b.urls.map(u => `<img class="mini" src="${u}" alt="">`).join('')}</div>` : ''}
    ${avisos.length ? `<div class="tarjeta-aviso mt14"><b>${esc(t('borrador.avisos'))}</b><ul>${avisos.map(a => `<li>${esc(a)}</li>`).join('')}</ul></div>` : ''}
    <p class="ayuda mt14">${esc(datos.filter(Boolean).join(' · '))}</p>
    <div class="sec">${esc(t('ficha.ingredientes'))}</div>
    ${r.ingredientes.map(i => `<div class="ing"><span class="txt">${cant(i) ? `<b>${esc(cant(i))}</b> ` : ''}${esc(i.nombre)}${i.opcional ? ` <span class="medida">(${esc(t('ficha.opcional'))})</span>` : ''}${i.no_visible ? ` <span class="novisible">${esc(t('borrador.no_visible'))}</span>` : ''}${nuevos.has(i.nombre) ? ` <span class="medida">(${esc(t('borrador.aceptada'))})</span>` : ''}</span></div>`).join('')}
    <div class="sec">${esc(t('ficha.pasos'))}</div>
    <ol class="pasos">${r.pasos.map((p, n) => `<li><span class="num-paso">${n + 1}</span><span>${resaltar(p.texto)}</span></li>`).join('')}</ol>
    ${r.notas?.length ? `<div class="sec">${esc(t('editar.notas'))}</div><div class="texto-md"><ul>${r.notas.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    ${b.sugerencias ? sugerencias() : ''}
    ${!b.sugerencias && r.por_que?.length ? `<div class="sec">${esc(t('borrador.por_que'))}</div><div class="texto-md"><ul>${r.por_que.map(p => `<li>${md(p).replace(/^<p>|<\/p>$/g, '')}</li>`).join('')}</ul></div>` : ''}
    <p class="aviso" role="alert" id="error"></p>
  </div>
  <div class="fija columna">
    <button class="btn1 ancho" id="guardar">${esc(t('borrador.guardar'))}</button>
    <button class="btn2 ancho" id="editar">${esc(t('borrador.editar'))}</button>
  </div>`;

  vista.querySelectorAll('[data-sug]').forEach(x => x.onclick = () => {
    const n = Number(x.dataset.sug), si = !!x.dataset.si, arriba = window.scrollY;
    b.aceptadas = b.aceptadas.filter(m => m !== n).concat(si ? [n] : []);
    pintar(vista);
    window.scrollTo(0, arriba);
    vista.querySelector(`[data-sug="${n}"][data-si="${si ? '1' : ''}"]`)?.focus({ preventScroll: true });
  });
  vista.querySelector('#editar').onclick = () => { b.editando = true; location.hash = '#/crear'; };
  vista.querySelector('#guardar').onclick = async () => {
    vista.querySelector('#guardar').disabled = true;
    try { await guardarBorrador(b); } catch (e) { vista.querySelector('#error').textContent = e.message; vista.querySelector('#guardar').disabled = false; }
  };
}
