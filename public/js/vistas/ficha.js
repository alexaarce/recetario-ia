// Ficha de receta. Brief 7.3 con los cambios de la estrategia (punto 4): nutrición, ½ · 1 · 2.
import * as sc from '../sin-conexion.js';
import {
  api, estado, esc, t, icono, hoja, tostada, md, resaltar, minutos, factorTexto, portada, urlFoto,
  recetaPorId, recetaEnUso, actualizarReceta, loTengo, ultimaHecha, estrellasTexto,
} from '../nucleo.js';
import { escalarIngrediente, avisosEscala, FACTORES_RAPIDOS } from '../escalar.js';
import { estimar, redondear } from '../nutricion.js';
import { abrirFotos } from './fotos.js';
import { anadirAlPlan } from './plan.js';
import { abrirChat } from './chat.js';
import { tarjeta as tarjetaPautas, abrirDetalle as detallePautas } from './mis-pautas.js';

function cantidad(ing, factor) {
  const e = escalarIngrediente(ing, factor);
  if (e.gramos) return { fuerte: e.gramos, suave: e.medida };
  return { fuerte: e.medida ?? '', suave: null };
}

function bloqueNutricion(r, factor) {
  const est = estimar(r, estado.nutricion.tabla, estado.nutricion.etiquetas);
  if (!est) return r.ingredientes?.length ? `<div class="tarjeta-info">${esc(t('ficha.nutri_sin_raciones'))}</div>` : '';
  const lista = est.faltan.length > 3 ? t('ficha.y_mas', { x: est.faltan.slice(0, 3).join(', '), n: est.faltan.length - 3 }) : est.faltan.join(', ');
  const faltan = est.faltan.length ? `<span class="ayuda">${esc(t('ficha.nutri_incompleta', { x: lista }))}</span>` : '';
  const clave = est.faltan.length ? 'ficha.nutri_minimo' : 'ficha.nutri';
  return `<div class="tarjeta-info"><b>${esc(t(clave, { p: redondear(est.proteina), a: redondear(est.azucar) }))}</b>
    <span class="ayuda">${esc(est.usaEtiqueta ? t('ficha.nutri_etiqueta') : t('ficha.nutri_fuente'))}</span>${faltan}
    <button class="enlace" id="etiqueta">${esc(t('etiqueta.abrir'))}</button></div>`;
}

export function pintar(vista, id) {
  const r = recetaEnUso(id);
  if (!r) { vista.innerHTML = `<div class="cabecera"><p class="aviso" role="alert">${esc(t('ficha.no_existe'))}</p><a href="#/recetas">${esc(t('nav.recetas'))}</a></div>`; return; }
  const factor = estado.escalas[id] ?? 1;
  const fav = estado.personal.favoritas.includes(id);
  const f = portada(r);
  const ings = r.ingredientes ?? [];
  const obligatorios = ings.filter(i => !i.opcional && i.producto);
  const enCasa = obligatorios.filter(loTengo).length;
  const faltan = obligatorios.length - enCasa;
  const h = ultimaHecha(id);
  const raciones = r.raciones ? Math.round(r.raciones * factor * 10) / 10 : null;
  const avisosE = avisosEscala(r, factor);

  let grupo = null;
  const filasIng = ings.map((i, n) => {
    const c = cantidad(i, factor);
    const tiene = loTengo(i);
    const cab = i.grupo && i.grupo !== grupo ? `<div class="grupo-ing">${esc(i.grupo)}</div>` : '';
    grupo = i.grupo;
    return `${cab}<label class="ing"><input type="checkbox" class="casilla" data-ing="${n}">
      <span class="txt"><b>${esc(c.fuerte)}</b> ${esc(i.nombre)}${i.opcional ? ` <span class="medida">(${esc(t('ficha.opcional'))})</span>` : ''}${c.suave ? `<br><span class="medida">${esc(c.suave)}</span>` : ''}</span>
      ${i.producto ? `<span class="tag ${tiene ? 'tiene' : 'falta'}">${esc(tiene ? t('ficha.lo_tengo') : t('ficha.falta'))}</span>` : ''}
    </label>`;
  }).join('');

  vista.innerHTML = `
  <div class="cabecera">
    <div class="barra-sup">
      <a class="volver" href="#/recetas">${icono.volver}${esc(t('nav.recetas'))}</a>
      <div>
        <a class="icono-btn" href="#/receta/${esc(id)}/editar" aria-label="${esc(t('ficha.editar'))}">${icono.editar}</a>
        <button class="icono-btn" id="mas" aria-label="${esc(t('ficha.mas'))}">${icono.mas}</button>
      </div>
    </div>
  </div>
  <div class="foto-ficha f-${esc(r.momento ?? 'ninguno')} mt8">
    ${f ? `<img src="${esc(urlFoto(r, f))}" alt="${esc(t('fotos.alt', { nombre: r.nombre }))}">` : `${icono.cuenco}<span class="mano">${esc(t('ficha.sin_foto'))}</span>`}
    <button class="btn-foto" id="foto">${icono.camara}${esc(t('ficha.anadir_foto'))}</button>
  </div>
  <div class="bloque mt18">
    <div class="ante">${esc(t('ficha.receta_n', { categoria: r.categoria.toLowerCase() }))}</div>
    <h1 class="titulo-receta mt4">${esc(r.nombre)}</h1>
    <div class="chips mt8">
      ${r.momento ? `<span class="tag m-${esc(r.momento)}">${esc(r.momento)}</span>` : ''}
      <span class="tag e-${esc(r.estado.replace(' ', '-'))}">${esc(r.estado)}</span>
      <span class="tag">${esc(r.origen)} · ${esc(t('ficha.version', { n: r.version }))}</span>
      ${fav ? `<span class="tag">★ ${esc(t('ficha.favorita'))}</span>` : ''}
    </div>
  </div>
  ${r.nota_estado ? `<div class="tarjeta-aviso">${esc(r.nota_estado)}</div>` : ''}
  <div class="datos-ficha">
    <div><div class="dato-et">${esc(t('ficha.prep'))}</div><div class="dato-val">${esc(minutos(r.prep_min))}</div></div>
    <div><div class="dato-et">${esc(t('ficha.coccion'))}</div><div class="dato-val">${esc(minutos(r.coccion_min))}</div></div>
    <div><div class="dato-et">${esc(t('ficha.raciones'))}</div>
      <div class="mas-menos">
        <button class="redondo" id="menos" aria-label="${esc(t('ficha.menos_raciones'))}" ${!r.raciones ? 'disabled' : ''}>−</button>
        <span class="dato-val" aria-live="polite">${raciones ?? '—'}</span>
        <button class="redondo" id="mas-r" aria-label="${esc(t('ficha.mas_raciones'))}" ${!r.raciones ? 'disabled' : ''}>+</button>
      </div></div>
    <div><div class="dato-et">${esc(t('ficha.dificultad'))}</div>
      ${r.dificultad ? `<div class="puntos" role="img" aria-label="${esc(t('editar.dificultad_n', { n: r.dificultad }))}">${[1, 2, 3, 4, 5].map(n => `<span class="${n <= r.dificultad ? 'lleno' : ''}"></span>`).join('')}</div>` : '<div class="dato-val">—</div>'}</div>
  </div>
  ${ings.length ? `<div class="escala" role="group" aria-label="${esc(t('ficha.veces'))}">
    <span class="ayuda">${esc(t('ficha.veces'))}</span>
    ${FACTORES_RAPIDOS.map(x => `<button class="chip" data-factor="${x}" aria-pressed="${x === factor}">${esc(factorTexto(x))}</button>`).join('')}
  </div>` : ''}
  ${avisosE.length ? `<div class="tarjeta-aviso"><b>${esc(t('ficha.escala_aviso'))}</b><ul>${avisosE.map(a => `<li>${esc(a)}</li>`).join('')}</ul></div>` : ''}
  <div class="estrellas-linea">${h ? `<span class="e" role="img" aria-label="${esc(t('hecha.estrella_n', { n: h.estrellas }))}">${estrellasTexto(h.estrellas)}</span>${esc(t('ficha.valoracion'))}` : esc(t('ficha.sin_valorar'))}</div>
  ${r.temporal ? `<div class="tarjeta-aviso" role="status">${esc(t('propuesta.temporal', { titulo: r.temporal }))} · <button class="enlace" id="quitar-temporal">${esc(t('propuesta.quitar_temporal'))}</button></div>` : ''}
  ${tarjetaPautas(r)}
  ${bloqueNutricion(r, factor)}
  <div class="bloque mt14"><button class="btn2 ancho" id="chat">${esc(t('chat.abrir'))}</button></div>
  ${r.avisos?.length ? `<div class="tarjeta-aviso"><b>${esc(t('ficha.avisos'))}</b><div class="texto-md">${r.avisos.map(md).join('')}</div></div>` : ''}
  ${r.resumen ? `<div class="bloque texto-md mt14">${md(r.resumen)}</div>` : ''}
  <div class="ficha-cuerpo">
  ${ings.length ? `<div class="bloque">
    <div class="sec"><span>${esc(t('ficha.ingredientes'))}</span><span class="extra">${esc(t('ficha.en_casa', { n: enCasa, t: obligatorios.length }))}</span></div>
    ${filasIng}
    <button class="btn2 ancho mt14" id="compra" ${faltan ? '' : 'disabled'}>${esc(faltan ? t('ficha.anadir_compra', { n: faltan }) : t('ficha.nada_falta'))}</button>
  </div>` : ''}
  ${r.pasos?.length ? `<div class="bloque"><div class="sec">${esc(t('ficha.pasos'))}</div>
    <ol class="pasos">${r.pasos.map((p, n) => `<li><span class="num-paso">${n + 1}</span><span>${resaltar(p.texto)}</span></li>`).join('')}</ol></div>` : ''}
  </div>
  ${r.notas?.length ? `<div class="bloque"><div class="sec">${esc(t('ficha.notas'))}</div><div class="notas-mano">${r.notas.map(esc).join('<br>')}</div></div>` : ''}
  <div class="bloque mt18">
    ${r.por_que?.length ? `<details class="plegable"><summary>${esc(t('ficha.por_que'))}</summary><div class="texto-md"><ul>${r.por_que.map(p => `<li>${md(p).replace(/^<p>|<\/p>$/g, '')}</li>`).join('')}</ul></div></details>` : ''}
    ${(r.secciones ?? []).map(s => `<details class="plegable"><summary>${esc(s.titulo)}</summary><div class="texto-md">${md(s.texto)}</div></details>`).join('')}
    <a class="opcion" href="#/receta/${esc(id)}/historial">${esc(t('ficha.historial'))}<span class="oculto"></span></a>
    <a class="opcion" href="#/receta/${esc(id)}/salio">${esc(t('ficha.como_salio'))}</a>
  </div>
  <div class="fija fila-botones">
    <button class="btn2" id="plan">${esc(t('ficha.anadir_plan'))}</button>
    <a class="btn1" href="#/receta/${esc(id)}/cocinar">${esc(t('ficha.modo_cocinar'))}</a>
  </div>`;

  const repintar = () => pintar(vista, id);
  const ponerFactor = x => { estado.escalas[id] = x; repintar(); };
  vista.querySelectorAll('[data-factor]').forEach(b => b.onclick = () => ponerFactor(Number(b.dataset.factor)));
  if (r.raciones) {
    vista.querySelector('#menos').onclick = () => { const n = Math.max(1, Math.round(r.raciones * factor) - 1); ponerFactor(n / r.raciones); };
    vista.querySelector('#mas-r').onclick = () => { const n = Math.round(r.raciones * factor) + 1; ponerFactor(n / r.raciones); };
  }
  vista.querySelector('#foto').onclick = () => abrirFotos(r, repintar);
  vista.querySelector('#plan').onclick = () => anadirAlPlan(r, factor);
  vista.querySelector('#compra')?.addEventListener('click', async () => {
    try {
      const res = await api('POST', `/api/recetas/${id}/compra`, {});
      estado.compra = res.compra;
      tostada(t('ficha.anadido_compra', { n: res.anadidos }));
    } catch (e) { tostada(e.message); }
  });
  vista.querySelector('#mas').onclick = () => abrirMas(recetaPorId(id), repintar);
  vista.querySelector('#chat').onclick = () => abrirChat(id, { escala: factor });
  vista.querySelector('#ver-pautas')?.addEventListener('click', () => detallePautas(r));
  vista.querySelector('#quitar-temporal')?.addEventListener('click', () => { delete estado.temporales[id]; repintar(); });
  vista.querySelector('#etiqueta')?.addEventListener('click', () => abrirEtiqueta(r, repintar));
}

/** Datos de la etiqueta de un producto suyo (estrategia 5.7): mandan sobre la tabla. */
function abrirEtiqueta(r, repintar) {
  const productos = [...new Set((r.ingredientes ?? []).map(i => i.producto).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const est = estimar(r, estado.nutricion.tabla, estado.nutricion.etiquetas);
  const primero = productos.find(p => est?.faltan.some(f => (r.ingredientes.find(i => i.nombre === f)?.producto) === p)) ?? productos[0];
  const { el, cerrar } = hoja(`<h2>${esc(t('etiqueta.titulo'))}</h2>
    <p class="ayuda">${esc(t('etiqueta.ayuda'))}</p>
    <div class="campo-grupo"><label class="etiqueta" for="et-p">${esc(t('etiqueta.producto'))}</label>
      <select class="campo" id="et-p">${productos.map(p => `<option ${p === primero ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></div>
    <div class="dos-col">
      <div class="campo-grupo"><label class="etiqueta" for="et-pr">${esc(t('etiqueta.proteina'))}</label><input class="campo" id="et-pr" inputmode="decimal"></div>
      <div class="campo-grupo"><label class="etiqueta" for="et-az">${esc(t('etiqueta.azucar'))}</label><input class="campo" id="et-az" inputmode="decimal"></div>
    </div>
    <div class="campo-grupo"><label class="etiqueta" for="et-cda">${esc(t('etiqueta.g_cda'))}</label><input class="campo" id="et-cda" inputmode="decimal" aria-describedby="et-cda-a"><span class="ayuda" id="et-cda-a">${esc(t('etiqueta.g_cda_ayuda'))}</span></div>
    <p class="aviso" role="alert" id="et-error"></p>
    <div class="fila-botones mt14"><button class="btn2" id="et-quitar">${esc(t('etiqueta.quitar'))}</button><button class="btn1" id="et-guardar">${esc(t('app.guardar'))}</button></div>`, { etiqueta: t('etiqueta.titulo') });
  const $ = s => el.querySelector(s);
  const rellenar = () => {
    const e = estado.nutricion.etiquetas[$('#et-p').value];
    $('#et-pr').value = e?.proteina ?? ''; $('#et-az').value = e?.azucar ?? ''; $('#et-cda').value = e?.g_por?.cda ?? '';
    $('#et-quitar').disabled = !e;
  };
  $('#et-p').onchange = rellenar; rellenar();
  $('#et-guardar').onclick = async () => {
    try {
      estado.nutricion.etiquetas = await api('PUT', '/api/etiquetas', {
        producto: $('#et-p').value, proteina: $('#et-pr').value, azucar: $('#et-az').value, g_cda: $('#et-cda').value || null,
      });
      cerrar(); tostada(t('app.guardado')); repintar();
    } catch (e) { $('#et-error').textContent = e.message; }
  };
  $('#et-quitar').onclick = async () => {
    try { estado.nutricion.etiquetas = await api('DELETE', '/api/etiquetas', { producto: $('#et-p').value }); cerrar(); repintar(); }
    catch (e) { $('#et-error').textContent = e.message; }
  };
}

function abrirMas(r, repintar) {
  const fav = estado.personal.favoritas.includes(r.id);
  const { el, cerrar } = hoja(`<h2>${esc(r.nombre)}</h2>
    <button class="opcion" data-a="fav">${esc(fav ? t('ficha.quitar_favorita') : t('ficha.marcar_favorita'))}</button>
    <a class="opcion" href="#/receta/${esc(r.id)}/historial">${esc(t('ficha.historial'))}</a>
    <a class="opcion" href="#/receta/${esc(r.id)}/salio">${esc(t('ficha.como_salio'))}</a>
    <button class="opcion" data-a="dup">${esc(t('ficha.duplicar'))}</button>
    <button class="opcion peligro" data-a="borrar">${esc(t('ficha.borrar'))}</button>`, { etiqueta: t('ficha.mas') });
  el.querySelectorAll('a').forEach(a => a.addEventListener('click', () => cerrar()));
  el.querySelector('[data-a="fav"]').onclick = async () => {
    try { estado.personal = await api('PUT', `/api/favoritas/${r.id}`, { favorita: !fav }, { sinConexion: () => sc.favorita(r.id, !fav) }); cerrar(); repintar(); } catch (e) { tostada(e.message); }
  };
  el.querySelector('[data-a="dup"]').onclick = async () => {
    try {
      const copia = await api('POST', '/api/recetas', {
        nombre: t('ficha.copia', { nombre: r.nombre }), momento: r.momento, categoria: r.categoria, estado: 'Por probar',
        raciones: r.raciones, prep_min: r.prep_min, coccion_min: r.coccion_min, dificultad: r.dificultad, equipo: r.equipo,
        ingredientes: r.ingredientes, pasos: r.pasos, notas: r.notas,
      });
      actualizarReceta(copia); cerrar(); location.hash = `#/receta/${copia.id}`;
    } catch (e) { tostada(e.message); }
  };
  el.querySelector('[data-a="borrar"]').onclick = async () => {
    if (!confirm(t('ficha.borrar_confirma', { nombre: r.nombre }))) return;
    try {
      await api('DELETE', `/api/recetas/${r.id}`);
      estado.recetas = estado.recetas.filter(x => x.id !== r.id);
      cerrar(); tostada(t('ficha.borrada')); location.hash = '#/recetas';
    } catch (e) { tostada(e.message); }
  };
}
