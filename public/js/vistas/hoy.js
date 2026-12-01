// Hoy, la pantalla de inicio (brief 7.1), con el acceso a Mis pautas (fase 3).
import * as sc from '../sin-conexion.js';
import { estado, esc, t, icono, recetaPorId, fechaLocal, fechaHumana, lunesDe, loTengo, minutos } from '../nucleo.js';
import { cargarSemana, elegirReceta } from './plan.js';
import { api, tostada } from '../nucleo.js';

/** Recetas que se pueden hacer con lo que hay, o a las que les falta menos. */
function ideas() {
  return estado.recetas
    .filter(r => (r.ingredientes ?? []).some(i => i.producto))
    .map(r => {
      const necesarios = r.ingredientes.filter(i => !i.opcional && i.producto);
      return { r, faltan: necesarios.filter(i => !loTengo(i)).length, tiene: necesarios.filter(loTengo).length };
    })
    .filter(x => x.tiene > 0 && x.faltan <= 3)
    .sort((a, b) => a.faltan - b.faltan || ((a.r.prep_min ?? 0) + (a.r.coccion_min ?? 0)) - ((b.r.prep_min ?? 0) + (b.r.coccion_min ?? 0)))
    .slice(0, 2);
}

export async function pintar(vista) {
  const hoy = fechaLocal();
  const semana = estado.plan?.desde === lunesDe(hoy) ? estado.plan : await cargarSemana(lunesDe(hoy)).catch(() => null);
  const comidas = semana?.dias?.[hoy] ?? {};
  const pendientes = estado.compra.items.filter(i => !i.tachado).length;
  const lista = ideas();

  vista.innerHTML = `
  <div class="cabecera">
    <div class="ante">${esc(fechaHumana(hoy))}</div>
    <h1 class="titulo">${esc(t('hoy.titulo'))}</h1>
    <div class="sec">${esc(t('hoy.comes'))}</div>
    ${estado.config.recetas.momentos.map(m => {
      const c = comidas[m];
      const r = c ? recetaPorId(c.receta) : null;
      return c
        ? `<a class="fila-hoy" href="#/receta/${esc(c.receta)}"><span class="hueco-m">${esc(m)}</span><span class="punto pm-${esc(m)}" aria-hidden="true"></span><span class="fila-hoy-r">${esc(r?.nombre ?? t('plan.receta_borrada'))}</span>${icono.flecha}</a>`
        : `<button class="fila-hoy vacia" data-anadir="${esc(m)}"><span class="hueco-m">${esc(m)}</span><span class="punto p-sin" aria-hidden="true"></span><span class="fila-hoy-r">${esc(t('hoy.anadir', { momento: m.toLowerCase() }))}</span></button>`;
    }).join('')}
    <a class="enlace mt8" href="#/plan">${esc(t('hoy.ir_plan'))}</a>

    <div class="sec"><span>${esc(t('hoy.ideas'))}</span><a class="extra enlace-sec" href="#/despensa">${esc(t('hoy.ver_despensa'))}</a></div>
    ${lista.length ? `<div class="ideas mt14">${lista.map(({ r, faltan }) => `
      <a class="idea" href="#/receta/${esc(r.id)}">
        <div class="idea-foto f-${esc(r.momento ?? 'ninguno')}" aria-hidden="true"></div>
        <div class="idea-txt"><div class="nombre-tarjeta">${esc(r.nombre)}</div>
          <div class="meta"><span class="punto ${faltan ? 'p-parte' : ''}" aria-hidden="true"></span> ${esc(faltan === 0 ? t('hoy.tienes_todo') : faltan === 1 ? t('hoy.falta_1') : t('hoy.faltan_n', { n: faltan }))}${r.coccion_min != null ? ' · ' + esc(minutos((r.prep_min ?? 0) + r.coccion_min)) : ''}</div></div>
      </a>`).join('')}</div>` : `<p class="ayuda mt14">${esc(t('hoy.sin_ideas'))}</p>`}

    <div class="accesos mt18">
      <a class="acceso" href="#/compra">${esc(t('hoy.compra'))}<span class="ayuda">${esc(pendientes === 0 ? t('hoy.compra_0') : pendientes === 1 ? t('hoy.compra_1') : t('hoy.compra_n', { n: pendientes }))}</span></a>
      <a class="acceso acceso-pautas" href="#/pautas">${esc(t('hoy.pautas'))}<span class="ayuda">${esc(t('hoy.pautas_sub'))}</span></a>
    </div>
  </div>`;

  vista.querySelectorAll('[data-anadir]').forEach(b => b.onclick = () => elegirReceta(b.dataset.anadir, fechaHumana(hoy), async rid => {
    try { estado.plan = await api('PUT', `/api/plan/${hoy}/${encodeURIComponent(b.dataset.anadir)}`, { receta: rid, escala: 1 }, { sinConexion: () => sc.plan(hoy, b.dataset.anadir, { receta: rid, escala: 1 }) }); pintar(vista); }
    catch (e) { tostada(e.message); }
  }));
}
