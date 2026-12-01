// Historial de la receta (maqueta 4): versiones guardadas en la app, veces que se hizo y lo que traían tus notas.
import { api, estado, esc, t, hoja, tostada, recetaPorId, fechaHumana, estrellasTexto, icono, md, actualizarReceta } from '../nucleo.js';

const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const cant = i => [i.gramos != null ? `${i.gramos} ${i.ml ? 'ml' : 'g'}` : null, i.medida].filter(Boolean).join(' · ');

/** Diferencias de ingredientes y pasos entre dos versiones. */
function diferencias(a, b) {
  const out = [];
  const ia = new Map((a.ingredientes ?? []).map(i => [norm(i.nombre), i]));
  const ib = new Map((b.ingredientes ?? []).map(i => [norm(i.nombre), i]));
  for (const [k, i] of ia) if (!ib.has(k)) out.push({ tipo: 'quita', html: `<span class="antes">${esc(cant(i))} ${esc(i.nombre)}</span>` });
  for (const [k, i] of ib) {
    const v = ia.get(k);
    if (!v) out.push({ tipo: 'pone', html: `<b>${esc(cant(i))}</b> ${esc(i.nombre)}` });
    else if (cant(v) !== cant(i)) out.push({ tipo: 'cambia', html: `${esc(i.nombre)}: <span class="antes">${esc(cant(v))}</span> → <b>${esc(cant(i))}</b>` });
  }
  const pa = (a.pasos ?? []).map(p => p.texto), pb = (b.pasos ?? []).map(p => p.texto);
  for (let n = 0; n < Math.max(pa.length, pb.length); n++) {
    if (pa[n] === pb[n]) continue;
    if (pa[n] == null) out.push({ tipo: 'pone', html: `${esc(t('editar.paso_n', { n: n + 1 }))}: ${esc(pb[n])}` });
    else if (pb[n] == null) out.push({ tipo: 'quita', html: `<span class="antes">${esc(t('editar.paso_n', { n: n + 1 }))}: ${esc(pa[n])}</span>` });
    else out.push({ tipo: 'cambia', html: `${esc(t('editar.paso_n', { n: n + 1 }))}: <span class="antes">${esc(pa[n])}</span><br><b>${esc(pb[n])}</b>` });
  }
  return out;
}

export function pintar(vista, id) {
  const r = recetaPorId(id);
  if (!r) { location.hash = '#/recetas'; return; }
  let filtro = 'todo';
  const elegidas = new Set();
  const snaps = new Map([...(r.versiones ?? []).map(v => [v.version, v.receta]), [r.version, r]]);

  const pintarTodo = () => {
    const hechas = estado.personal.hechas.filter(h => h.receta === id).map(h => ({ tipo: 'hecha', fecha: h.fecha, h }));
    // Cada entrada guardada es la versión de antes del cambio: el texto del cambio es de la versión siguiente,
    // y la fecha del cambio es cuando nació la siguiente.
    const vs = r.versiones ?? [];
    const nacio = v => vs.find(x => x.version === v - 1)?.fecha ?? null;
    const cambioDe = v => vs.find(x => x.version === v - 1)?.cambio ?? '';
    const versiones = [
      ...vs.map(v => ({ tipo: 'version', fecha: nacio(v.version) ?? '', v: v.version, cambio: cambioDe(v.version) })),
      { tipo: 'version', fecha: nacio(r.version) ?? '', v: r.version, actual: true, cambio: cambioDe(r.version) },
    ];
    let items = [...hechas, ...versiones];
    if (filtro === 'versiones') items = versiones;
    if (filtro === 'hechas') items = hechas;
    // Lo más nuevo arriba. Una versión sin fecha (la importada) va detrás de todo lo fechado, por número.
    items.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.v ?? 0) - (a.v ?? 0));

    const html = items.map(it => {
      if (it.tipo === 'hecha') {
        const h = it.h;
        const notas = [h.salio, h.cambie, h.proxima].filter(Boolean);
        return `<div class="hito"><div class="fecha">${esc(fechaHumana(h.fecha).toUpperCase())} · ${esc(t('historial.hecha'))} · v${h.version}${h.escala !== 1 ? ' · ' + esc(t('historial.escala', { x: h.escala + '×' })) : ''}</div>
          <div class="chips mt4"><span class="e" role="img" aria-label="${esc(t('hecha.estrella_n', { n: h.estrellas }))}">${estrellasTexto(h.estrellas)}</span>${h.chips.map(c => `<span class="tag">${esc(c)}</span>`).join('')}</div>
          ${notas.map(n => `<div class="nota-mano">${esc(n)}</div>`).join('')}</div>`;
      }
      const conSnap = snaps.has(it.v);
      return `<div class="hito version"><div class="fila-hito"><div class="fecha">${esc(it.actual ? t('historial.actual', { n: it.v }) : t('historial.version', { n: it.v }))}${it.fecha ? ' · ' + esc(fechaHumana(it.fecha, false).toUpperCase()) : ''}</div>
        ${conSnap ? `<label class="chips"><input type="checkbox" class="casilla" data-v="${it.v}" ${elegidas.has(it.v) ? 'checked' : ''}>${esc(t('historial.comparar'))}</label>` : ''}</div>
        ${it.cambio ? `<div>${esc(it.cambio)}</div>` : ''}</div>`;
    }).join('');

    const antiguas = r.historial ?? [];
    const sel = [...elegidas].sort((a, b) => a - b);
    vista.innerHTML = `
    <div class="cabecera">
      <div class="barra-sup"><a class="volver" href="#/receta/${esc(id)}">${icono.volver}${esc(t('nav.recetas'))}</a></div>
      <div class="ante">${esc(t('historial.ante'))}</div>
      <h1 class="titulo-receta mt4">${esc(r.nombre)}</h1>
      <div class="chips mt14" role="group">
        ${['todo', 'versiones', 'hechas'].map(f => `<button class="chip" data-f="${f}" aria-pressed="${filtro === f}">${esc(t('historial.' + f))}</button>`).join('')}
      </div>
      ${items.length > 1 || hechas.length ? `<div class="linea-t">${html}</div>` : antiguas.length && filtro !== 'hechas' ? '' : `<p class="ayuda mt14">${esc(t('historial.vacio'))}</p>`}
      ${antiguas.length && filtro !== 'hechas' ? `<div class="sec">${esc(t('historial.notas_antiguas'))}</div>
        <div class="linea-t">${antiguas.map(a => `<div class="hito version"><div class="fecha">${esc(String(a.etiqueta).toUpperCase())}</div><div class="texto-md">${md(a.texto)}</div>${a.porque ? `<span class="porque">${esc(a.porque)}</span>` : ''}</div>`).join('')}</div>` : ''}
    </div>
    ${sel.length ? `<div class="fija fila-botones">
      ${sel.length === 1 && sel[0] !== r.version ? `<button class="btn1" id="volver">${esc(t('historial.volver_a', { n: sel[0] }))}</button>` : ''}
      ${sel.length === 2 ? `<button class="btn1" id="comparar">${esc(t('historial.comparar_btn', { a: sel[0], b: sel[1] }))}</button>` : ''}
      ${sel.length === 1 && sel[0] === r.version ? `<p class="ayuda">${esc(t('historial.elige_dos'))}</p>` : ''}
    </div>` : ''}`;

    vista.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filtro = b.dataset.f; pintarTodo(); });
    vista.querySelectorAll('[data-v]').forEach(c => c.onchange = () => {
      const v = Number(c.dataset.v);
      if (c.checked) { elegidas.add(v); if (elegidas.size > 2) elegidas.delete([...elegidas][0]); } else elegidas.delete(v);
      pintarTodo();
    });
    vista.querySelector('#comparar')?.addEventListener('click', () => {
      const d = diferencias(snaps.get(sel[0]), snaps.get(sel[1]));
      hoja(`<h2>${esc(t('historial.comparar_btn', { a: sel[0], b: sel[1] }))}</h2>
        ${d.length ? d.map(x => `<div class="cambio"><span class="marca ${x.tipo}">${esc(t('historial.' + x.tipo))}</span><div>${x.html}</div></div>`).join('') : `<p>${esc(t('historial.sin_diferencias'))}</p>`}
        <button class="btn2 ancho mt14" data-cerrar-hoja>${esc(t('app.cerrar'))}</button>`, { etiqueta: t('historial.diferencias') });
      document.querySelector('[data-cerrar-hoja]').onclick = () => { document.getElementById('capa').innerHTML = ''; };
    });
    vista.querySelector('#volver')?.addEventListener('click', async () => {
      if (!confirm(t('historial.volver_confirma', { n: sel[0] }))) return;
      try {
        const nueva = await api('POST', `/api/recetas/${id}/volver`, { version: sel[0] });
        actualizarReceta(nueva); location.hash = `#/receta/${id}`;
      } catch (e) { tostada(e.message); }
    });
  };
  pintarTodo();
}
