// Lista de la compra (brief 7.6 + «Copiar lista», P13). Al tachar, pasa a «Tengo» en la despensa.
import * as sc from '../sin-conexion.js';
import { api, estado, esc, t, icono, tostada, pendientes } from '../nucleo.js';

function comoTexto() {
  const porCat = new Map();
  for (const i of estado.compra.items.filter(x => !x.tachado)) {
    if (!porCat.has(i.categoria)) porCat.set(i.categoria, []);
    porCat.get(i.categoria).push(i.nombre);
  }
  return [...porCat].map(([c, ns]) => `${c}\n${ns.map(n => `- ${n}`).join('\n')}`).join('\n\n');
}

export function pintar(vista) {
  const repintar = () => {
    const items = estado.compra.items;
    const cats = [...new Set([...estado.despensa.categorias, ...items.map(i => i.categoria)])];
    const tachados = items.filter(i => i.tachado).length;
    vista.innerHTML = `
    <div class="cabecera">
      <div class="barra-sup"><a class="volver" href="#/hoy">${icono.volver}${esc(t('compra.volver'))}</a></div>
      <h1 class="titulo">${esc(t('compra.titulo'))}</h1>
      <p class="ayuda mt8">${esc(t('compra.ayuda'))}</p>
      <form class="anadir-fila" id="anadir">
        <label class="sr" for="nuevo">${esc(t('compra.anadir'))}</label>
        <input class="campo" id="nuevo" placeholder="${esc(t('compra.anadir'))}" maxlength="80" autocomplete="off">
        <button class="btn2" type="submit">${esc(t('compra.anadir_boton'))}</button>
      </form>
      ${!items.length ? `<div class="vacio mt14"><p>${esc(t('compra.vacia'))}</p></div>` : ''}
      ${cats.map(c => [c, items.filter(i => i.categoria === c)]).filter(([, is]) => is.length).map(([c, is]) => `
        <div class="sec"><span>${esc(c)}</span><span class="extra">${is.length}</span></div>
        ${is.map(i => `<label class="ing ${i.tachado ? 'tachado' : ''}">
          <input type="checkbox" class="casilla" data-item="${esc(i.id)}" ${i.tachado ? 'checked' : ''}>
          <span class="txt">${esc(i.nombre)}<span class="para">${esc(i.para.length ? t('compra.para', { r: i.para.join(', ') }) : t('compra.a_mano'))}</span></span>
        </label>`).join('')}`).join('')}
    </div>
    ${items.length ? `<div class="fija fila-botones">
      <button class="btn2" id="copiar">${esc(t('compra.copiar'))}</button>
      <button class="btn1" id="quitar" ${tachados ? '' : 'disabled'}>${esc(t('compra.quitar_tachado'))}</button>
    </div>` : ''}`;

    vista.querySelector('#anadir').onsubmit = async e => {
      e.preventDefault();
      const nombre = vista.querySelector('#nuevo').value.trim();
      if (!nombre) return;
      try { estado.compra = await api('POST', '/api/compra/items', { nombre }, { sinConexion: () => sc.compraAnadir(nombre) }); repintar(); vista.querySelector('#nuevo').focus(); }
      catch (err) { tostada(err.message); }
    };
    vista.querySelectorAll('[data-item]').forEach(c => c.onchange = async () => {
      try {
        estado.compra = await api('PUT', `/api/compra/items/${c.dataset.item}`, { tachado: c.checked }, { sinConexion: () => sc.compraTachar(c.dataset.item, c.checked) });
        if (c.checked && !pendientes()) estado.despensa = await api('GET', '/api/despensa').catch(() => estado.despensa);
        repintar();
        vista.querySelector(`[data-item="${CSS.escape(c.dataset.item)}"]`)?.focus();
      } catch (err) { tostada(err.message); c.checked = !c.checked; }
    });
    vista.querySelector('#quitar')?.addEventListener('click', async () => {
      try { estado.compra = await api('POST', '/api/compra/quitar-tachado', {}); repintar(); } catch (err) { tostada(err.message); }
    });
    vista.querySelector('#copiar')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(comoTexto()); tostada(t('compra.copiada')); }
      catch { tostada(t('compra.copiar_error')); }
    });
  };
  repintar();
}
