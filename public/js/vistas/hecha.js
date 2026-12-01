// «Cómo me salió» (estrategia 5.9, maqueta 3). Se guarda siempre; las sugerencias de IA llegan en la fase 4.
import * as sc from '../sin-conexion.js';
import { api, estado, esc, t, tostada, recetaPorId, fechaHumana, urlFoto, hoja, md } from '../nucleo.js';
import { pedirIA, recogerIA, pendiente, olvidar, textoEspera } from '../ia.js';
import { selectorArchivo, subirFoto } from './fotos.js';

export function pintar(vista, id) {
  const r = recetaPorId(id);
  if (!r) { location.hash = '#/recetas'; return; }
  const factor = estado.escalas[id] ?? 1;
  const datos = { estrellas: 0, chips: new Set(), foto: null, probada: r.estado !== 'Probada' };

  vista.innerHTML = `
  <div class="cabecera">
    <div class="barra-sup"><span></span><a class="enlace" href="#/receta/${esc(id)}">${esc(t('hecha.saltar'))}</a></div>
    <div class="ante">${esc(t('hecha.ante', { fecha: fechaHumana(new Date().toISOString()) }))}</div>
    <h1 class="titulo">${esc(t('hecha.titulo'))}</h1>
    <div class="mt8 dato-val">${esc(r.nombre)} · v${r.version}</div>
    <div class="estrellas" role="radiogroup" aria-label="${esc(t('hecha.estrellas'))}">
      ${[1, 2, 3, 4, 5].map(n => `<button role="radio" aria-checked="false" class="apagada" data-e="${n}" aria-label="${esc(t('hecha.estrella_n', { n }))}">★</button>`).join('')}
    </div>
    <div class="sec">${esc(t('hecha.palabra'))}</div>
    <div class="chips mt8">${estado.config.chips_hecha.map(c => `<button class="chip" aria-pressed="false" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <div class="campo-grupo"><label class="etiqueta" for="cambie">${esc(t('hecha.cambie'))}</label><textarea class="campo campo-area" id="cambie" maxlength="1000"></textarea></div>
    <div class="campo-grupo"><label class="etiqueta" for="salio">${esc(t('hecha.salio'))}</label><textarea class="campo campo-area" id="salio" maxlength="1000"></textarea></div>
    <div class="campo-grupo"><label class="etiqueta" for="proxima">${esc(t('hecha.proxima'))}</label><textarea class="campo campo-area" id="proxima" maxlength="1000" placeholder="${esc(t('hecha.proxima_ayuda'))}"></textarea></div>
    <div class="miniaturas mt14" id="fotos"><button class="mini-mas" id="foto" aria-label="${esc(t('hecha.anadir_foto'))}">+</button><span class="ayuda">${esc(t('hecha.foto'))}</span></div>
    ${r.estado !== 'Probada' ? `<div class="interruptor-fila"><span><b>${esc(t('hecha.marcar_probada'))}</b><br><span class="ayuda">${esc(t('hecha.ahora'))}</span></span>
      <button class="interruptor" role="switch" aria-checked="true" id="probada" aria-label="${esc(t('hecha.marcar_probada'))}"></button></div>` : ''}
    <p class="aviso" role="alert" id="error"></p>
  </div>
  <div class="fija fila-botones">
    <button class="btn2" id="sugerencias">${esc(t('hecha.sugerencias'))}</button>
    <button class="btn1" id="guardar">${esc(t('app.guardar'))}</button>
  </div>`;

  const estrellas = [...vista.querySelectorAll('[data-e]')];
  const marcar = n => {
    datos.estrellas = n;
    estrellas.forEach(b => { const on = Number(b.dataset.e) <= n; b.setAttribute('aria-checked', String(Number(b.dataset.e) === n)); b.classList.toggle('apagada', !on); });
  };
  estrellas.forEach(b => {
    b.onclick = () => marcar(Number(b.dataset.e));
    b.onkeydown = e => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); marcar(Math.min(5, datos.estrellas + 1)); estrellas[datos.estrellas - 1].focus(); }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); marcar(Math.max(1, datos.estrellas - 1)); estrellas[datos.estrellas - 1].focus(); }
    };
  });
  vista.querySelectorAll('[data-chip]').forEach(b => b.onclick = () => {
    const c = b.dataset.chip;
    if (datos.chips.has(c)) datos.chips.delete(c); else datos.chips.add(c);
    b.setAttribute('aria-pressed', String(datos.chips.has(c)));
  });
  const sw = vista.querySelector('#probada');
  if (sw) sw.onclick = () => { datos.probada = !datos.probada; sw.setAttribute('aria-checked', String(datos.probada)); };
  vista.querySelector('#foto').onclick = async () => {
    const archivo = await selectorArchivo(false);
    if (!archivo) return;
    try {
      const f = await subirFoto(r, archivo);
      datos.foto = f.archivo;
      const img = document.createElement('img');
      img.src = urlFoto(r, f); img.alt = t('fotos.alt', { nombre: r.nombre }); img.className = 'mini';
      vista.querySelector('#fotos').prepend(img);
    } catch (e) { tostada(e.message); }
  };
  // Si cocinó con cambios «solo a esta vez», se apuntan solos en «¿Qué cambiaste?».
  const tmp = estado.temporales[id];
  if (tmp) vista.querySelector('#cambie').value = tmp.titulo;

  let guardada = null;
  const guardar = async () => {
    const error = vista.querySelector('#error');
    if (!datos.estrellas) { error.textContent = t('hecha.faltan_estrellas'); estrellas[0].focus(); return null; }
    error.textContent = '';
    if (guardada) return guardada;
    // La fecha va con el apunte: si se manda más tarde desde la cola, cuenta el día en que cocinó.
    const cuerpo = {
      receta: id, escala: factor, estrellas: datos.estrellas, chips: [...datos.chips],
      cambie: vista.querySelector('#cambie').value, salio: vista.querySelector('#salio').value,
      proxima: vista.querySelector('#proxima').value, foto: datos.foto, marcar_probada: !!sw && datos.probada,
      fecha: new Date().toISOString(),
    };
    const h = await api('POST', '/api/hechas', cuerpo, { sinConexion: () => sc.hecha(cuerpo, r) });
    estado.personal.hechas.push(h);
    delete estado.temporales[id];
    if (sw && datos.probada) { r.estado = 'Probada'; r.nota_estado = null; }
    guardada = h;
    return h;
  };

  vista.querySelector('#guardar').onclick = async () => {
    try { if (await guardar()) { tostada(t('hecha.guardado')); location.hash = `#/receta/${id}`; } }
    catch (e) { vista.querySelector('#error').textContent = e.message; }
  };
  // Pedir sugerencias: primero se guarda lo apuntado; después la IA lo lee y propone una versión nueva.
  vista.querySelector('#sugerencias').onclick = async () => {
    const boton = vista.querySelector('#sugerencias');
    const tipo = `sugerencias:${id}`;
    try {
      const sinRecoger = pendiente(tipo); // ya se pidió y no se llegó a ver
      if (!sinRecoger && !(await guardar())) return;
      boton.disabled = true; boton.textContent = t('propuesta.pidiendo');
      const alEsperar = avance => { boton.textContent = textoEspera(avance); };
      const s = await (sinRecoger ? recogerIA(tipo, alEsperar) : pedirIA(tipo, `/api/ia/sugerencias/${id}`, undefined, { alEsperar }));
      if (!boton.isConnected) return; // se salió de la pantalla: queda guardado para cuando se vuelva
      olvidar(tipo);
      if (s.propuesta) {
        estado.propuesta = { ...s.propuesta, resumen: s.resumen, origen: 'sugerencias', receta: id, version: s.version };
        location.hash = `#/receta/${id}/propuesta`;
      } else {
        hoja(`<h2>${esc(t('propuesta.ante_sugerencias'))}</h2><p><b>${esc(t('propuesta.sin_cambios'))}</b></p><div class="texto-md">${md(s.resumen)}</div>
          <a class="btn1 ancho mt14" href="#/receta/${esc(id)}">${esc(r.nombre)}</a>`, { etiqueta: t('propuesta.ante_sugerencias') });
      }
    } catch (e) {
      vista.querySelector('#error').textContent = `${e.message}${guardada ? ' ' + t('hecha.guardado') + '.' : ''}`;
      boton.disabled = false; boton.textContent = t('ia.reintentar');
    }
  };
}
