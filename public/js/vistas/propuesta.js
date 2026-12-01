// Propuesta de cambio (maqueta 2). Viene del chat o de las sugerencias. La receta no cambia hasta tocar un botón.
import { api, estado, esc, t, icono, md, tostada, recetaPorId, actualizarReceta } from '../nucleo.js';

export function pintar(vista, id) {
  const r = recetaPorId(id);
  const p = estado.propuesta;
  if (!r || !p || p.receta !== id) {
    vista.innerHTML = `<div class="cabecera"><p class="aviso" role="alert">${esc(t('propuesta.no_hay'))}</p><a href="#/receta/${esc(id)}">${esc(r?.nombre ?? t('nav.recetas'))}</a></div>`;
    return;
  }
  const volver = p.volver ?? `#/receta/${id}`;
  vista.innerHTML = `
  <div class="cabecera">
    <div class="barra-sup"><a class="volver" href="${esc(volver)}">${icono.volver}${esc(r.nombre)}</a><span class="tag">v${r.version} → v${r.version + 1}</span></div>
    <div class="ante">${esc(p.origen === 'sugerencias' ? t('propuesta.ante_sugerencias') : t('propuesta.ante_chat'))}</div>
    <h1 class="titulo-receta mt4">${esc(r.nombre)}</h1>
    ${p.resumen ? `<div class="texto-md mt8">${md(p.resumen)}</div>` : ''}
    <p class="mt8"><b>${esc(p.titulo)}</b></p>
    ${p.version && p.version !== r.version ? `<p class="aviso" role="alert">${esc(t('propuesta.otra_version', { a: p.version, b: r.version }))}</p>` : ''}
    <div class="sec">${esc(t('propuesta.que_cambia'))}</div>
    ${p.cambios.map(c => `<div class="cambio"><span class="marca ${c.tipo}"><span aria-hidden="true">${{ quita: '−', pone: '+', cambia: '↻' }[c.tipo]}</span> ${esc(t('propuesta.' + c.tipo))}</span>
      <div><b>${esc(c.que)}</b>${c.antes ? `: <span class="antes">${esc(c.antes)}</span>` : ''}${c.despues ? ` → <b>${esc(c.despues)}</b>` : ''}<span class="para">${esc(c.porque)}</span></div></div>`).join('')}
    <div class="tarjeta-aviso mt14"><b>${esc(t('propuesta.sin_probar'))}</b> ${esc(t('propuesta.sin_probar_txt', { n: r.version + 1, v: r.version }))}</div>
    <p class="aviso" role="alert" id="error"></p>
  </div>
  <div class="fija">
    <button class="btn1 ancho" id="guardar">${esc(t('propuesta.guardar'))}</button>
    <div class="fila-botones mt8"><button class="btn2" id="aplicar">${esc(t('propuesta.aplicar'))}</button><button class="enlace" id="descartar">${esc(t('propuesta.descartar'))}</button></div>
  </div>`;

  vista.querySelector('#guardar').onclick = async () => {
    try {
      const g = await api('PUT', `/api/recetas/${id}`, {
        nombre: r.nombre, momento: r.momento, categoria: r.categoria, estado: r.estado, raciones: r.raciones,
        prep_min: r.prep_min, coccion_min: r.coccion_min, dificultad: r.dificultad, equipo: r.equipo, notas: r.notas,
        ingredientes: p.ingredientes, pasos: p.pasos, nueva_version: true, cambio: p.titulo,
      });
      actualizarReceta(g);
      delete estado.temporales[id];
      estado.propuesta = null;
      tostada(t('propuesta.guardada', { n: g.version }));
      location.hash = `#/receta/${id}`;
    } catch (e) { vista.querySelector('#error').textContent = e.message; }
  };
  vista.querySelector('#aplicar').onclick = () => {
    estado.temporales[id] = { titulo: p.titulo, ingredientes: p.ingredientes, pasos: p.pasos };
    estado.propuesta = null;
    tostada(t('propuesta.aplicada'));
    location.hash = volver;
  };
  vista.querySelector('#descartar').onclick = () => { estado.propuesta = null; location.hash = volver; };
}
