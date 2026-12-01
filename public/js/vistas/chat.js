// Hablar con la receta (maqueta 1): hoja inferior desde la Ficha o desde Modo cocinar. Sabe en qué paso vas.
import { api, estado, esc, t, md, hoja, recetaPorId, estadoIA } from '../nucleo.js';
import { pedirIA, recogerIA, pendiente, olvidar, textoEspera } from '../ia.js';

const RAPIDOS = [['falta', 'rapido_falta_txt'], ['sobra', 'rapido_sobra_txt'], ['mal', 'rapido_mal_txt'], ['rapida', 'rapido_rapida_txt']];

function burbuja(m, i, rid) {
  if (m.rol === 'yo') return `<div class="msg yo"><span class="sr">${esc(t('chat.yo'))}: </span>${esc(m.texto)}</div>`;
  return `<div class="msg chef"><div class="quien">${esc(t('chat.chef'))}</div><div class="texto-md">${md(m.texto)}</div>
    ${m.hipotesis ? `<div class="hipo"><b>${esc(t('chat.hipotesis'))}</b> ${esc(m.hipotesis)}</div>` : ''}
    ${m.propuesta ? `<a class="tarjeta-propuesta" href="#/receta/${esc(rid)}/propuesta" data-prop="${i}">
      <span class="marca cambia">${esc(t('borrador.cambios', { n: m.propuesta.cambios.length }))}</span>
      <span class="tp-txt"><b>${esc(m.propuesta.titulo)}</b><span class="ayuda">${esc(t('chat.ver_propuesta'))}</span></span></a>` : ''}
  </div>`;
}

/** Abre el chat de una receta. opts: { escala, paso, total } */
export async function abrirChat(rid, opts = {}) {
  const r = recetaPorId(rid);
  if (!r) return;
  let mensajes = [];
  try { mensajes = (await api('GET', `/api/chat/${rid}`)).mensajes; } catch { /* vacío */ }
  const ia = await estadoIA();

  const linea = opts.paso ? t('chat.linea_paso', { v: r.version, p: opts.paso, t: opts.total }) : t('chat.linea', { v: r.version, r: r.raciones ? Math.round(r.raciones * (opts.escala ?? 1) * 10) / 10 : '—' });
  const { el } = hoja(`
    <div class="chat-cab"><div><div class="ante">${esc(t('chat.ante'))}</div><h2>${esc(r.nombre)}</h2><div class="ayuda">${esc(linea)}</div></div>
      <button class="icono-btn" data-cerrar-chat aria-label="${esc(t('chat.cerrar'))}">×</button></div>
    <div class="chat-lista" id="lista" aria-live="polite"></div>
    <div class="chat-pie">
      <div class="chips desliza">${RAPIDOS.map(([k, txt]) => `<button class="chip" data-rapido="${txt}">${esc(t(`chat.rapido_${k}`))}</button>`).join('')}</div>
      <form class="chat-form mt8" id="form">
        <label class="sr" for="msg">${esc(t('chat.escribe'))}</label>
        <textarea class="campo" id="msg" rows="1" maxlength="1500" placeholder="${esc(t('chat.escribe'))}"></textarea>
        <button class="btn1 enviar" type="submit" aria-label="${esc(t('chat.enviar'))}">→</button>
      </form>
      <div class="ayuda mt4" id="pie"><span id="contador">${ia ? esc(t('ia.contador', { n: ia.usadas, l: ia.limite })) : ''}</span> · ${esc(t('ia.aviso_nutriologa'))}
        · <button class="enlace" id="borrar">${esc(t('chat.borrar'))}</button></div>
    </div>`, { etiqueta: t('chat.abrir') });
  el.classList.add('hoja-chat');
  el.querySelector('[data-cerrar-chat]').onclick = () => { document.getElementById('capa').innerHTML = ''; };

  const lista = el.querySelector('#lista');
  const pintarLista = (extra = '') => {
    lista.innerHTML = mensajes.length || extra ? mensajes.map((m, i) => burbuja(m, i, rid)).join('') + extra : `<p class="ayuda">${esc(t('chat.vacio'))}</p>`;
    lista.querySelectorAll('[data-prop]').forEach(a => a.onclick = () => {
      estado.propuesta = { ...mensajes[Number(a.dataset.prop)].propuesta, origen: 'chat', receta: rid, version: mensajes[Number(a.dataset.prop)].version ?? r.version, volver: opts.volver };
      document.getElementById('capa').innerHTML = '';
    });
    lista.scrollTop = lista.scrollHeight;
  };
  pintarLista();

  const campo = el.querySelector('#msg');
  const tipo = `chat:${rid}`;
  const pensando = (texto, avance) => `<div class="msg yo">${esc(texto)}</div><div class="msg chef pensando" role="status">${esc(avance ? textoEspera(avance) : t('ia.pensando'))}</div>`;
  /** Enseña la espera y, al llegar, la conversación. Sirve también para un mensaje que quedó sin recoger. */
  const esperar = async (texto, pedir) => {
    const enviar = el.querySelector('.enviar');
    enviar.disabled = true; campo.disabled = true;
    pintarLista(pensando(texto));
    try {
      const r = await pedir(avance => { const linea = lista.querySelector('.pensando'); if (linea) linea.textContent = textoEspera(avance); });
      if (!el.isConnected) return; // se cerró el chat: se verá al abrirlo otra vez
      olvidar(tipo);
      mensajes = r.mensajes;
      campo.value = '';
      pintarLista();
      const ia2 = await estadoIA();
      if (ia2) el.querySelector('#contador').textContent = t('ia.contador', { n: ia2.usadas, l: ia2.limite });
    } catch (err) {
      if (err.cancelado) return;
      campo.value = texto;
      pintarLista(`<div class="msg yo">${esc(texto)}</div><p class="aviso" role="alert">${esc(err.message)}</p>`);
    }
    enviar.disabled = false; campo.disabled = false; campo.focus();
  };
  const sinRecoger = pendiente(tipo);
  if (sinRecoger) esperar(sinRecoger.extra?.texto ?? '', alEsperar => recogerIA(tipo, alEsperar));
  el.querySelectorAll('[data-rapido]').forEach(b => b.onclick = () => { campo.value = t(`chat.${b.dataset.rapido}`); campo.focus(); });
  el.querySelector('#borrar').onclick = async () => {
    if (!confirm(t('chat.borrar_confirma'))) return;
    mensajes = (await api('DELETE', `/api/chat/${rid}`)).mensajes; pintarLista();
  };
  el.querySelector('#form').onsubmit = e => {
    e.preventDefault();
    const texto = campo.value.trim();
    if (!texto) return;
    const cuerpo = { mensaje: texto, escala: opts.escala ?? 1, paso: opts.paso ?? null };
    esperar(texto, alEsperar => pedirIA(tipo, `/api/chat/${rid}`, cuerpo, { extra: { texto }, alEsperar }));
  };
}
