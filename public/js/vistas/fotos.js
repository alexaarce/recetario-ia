// Hoja «Añadir foto» (brief 7.10, sin foto propuesta por Claude). Reduce la foto en el móvil antes de subirla.
import { api, estado, esc, hoja, icono, t, tostada, urlFoto, actualizarReceta } from '../nucleo.js';

/** Reduce la imagen a lado largo de N px y la pasa a JPEG. */
export async function reducir(archivo, lado) {
  const bitmap = await createImageBitmap(archivo).catch(() => null);
  if (!bitmap) throw new Error(t('fotos.error'));
  const escala = Math.min(1, lado / Math.max(bitmap.width, bitmap.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(bitmap.width * escala);
  lienzo.height = Math.round(bitmap.height * escala);
  lienzo.getContext('2d').drawImage(bitmap, 0, 0, lienzo.width, lienzo.height);
  return new Promise((ok, mal) => lienzo.toBlob(b => (b ? ok(b) : mal(new Error(t('fotos.error')))), 'image/jpeg', 0.85));
}

/** Sube una foto a la receta. Devuelve la foto guardada. */
export async function subirFoto(receta, archivo) {
  tostada(t('fotos.subiendo'));
  const blob = await reducir(archivo, estado.config.fotos.lado_largo_px);
  const foto = await api('POST', `/api/recetas/${receta.id}/fotos`, blob);
  receta.fotos = [...(receta.fotos ?? []), foto];
  actualizarReceta(receta);
  tostada(t('fotos.subida'));
  return foto;
}

/**
 * Pide fotos (cámara o galería). El campo va metido en la página: en el iPhone, uno suelto puede no avisar
 * cuando se elige la foto, y entonces no pasa nada.
 */
export function elegirArchivos({ camara = false, varias = false } = {}) {
  document.querySelectorAll('input[data-elegir]').forEach(i => i.remove());
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = varias;
  if (camara) input.capture = 'environment';
  input.className = 'sr';
  input.tabIndex = -1;
  input.dataset.elegir = '';
  input.setAttribute('aria-hidden', 'true');
  document.body.append(input);
  return new Promise(ok => {
    const fin = () => { const elegidos = [...(input.files ?? [])]; input.remove(); ok(elegidos); };
    input.addEventListener('change', fin, { once: true });
    input.addEventListener('cancel', fin, { once: true });
    input.click();
  });
}
export const selectorArchivo = async camara => (await elegirArchivos({ camara }))[0] ?? null;

export function abrirFotos(receta, alCambiar) {
  const pintarHoja = () => {
    const fotos = receta.fotos ?? [];
    return `<h2>${esc(t('fotos.titulo'))}</h2>
      <button class="opcion" data-accion="camara">${icono.camara}${esc(t('fotos.hacer'))}</button>
      <button class="opcion" data-accion="galeria">${icono.galeria}${esc(t('fotos.galeria'))}</button>
      <p role="status" id="foto-estado"></p>
      ${fotos.length ? `<div class="sec">${esc(t('fotos.tus_fotos'))}</div>
      <div class="miniaturas">${fotos.map(f => `<button class="mini" aria-pressed="${f.portada}" data-foto="${esc(f.archivo)}" aria-label="${esc(t('fotos.alt', { nombre: receta.nombre }))}${f.portada ? ' · ' + esc(t('recetas.portada')) : ''}"><img src="${esc(urlFoto(receta, f))}" alt=""></button>`).join('')}</div>
      <p class="ayuda">${esc(t('fotos.toca_portada'))}</p>
      <button class="enlace" data-accion="quitar">${esc(t('fotos.quitar'))}</button>` : ''}`;
  };
  const { el, cerrar } = hoja(pintarHoja(), { etiqueta: t('fotos.titulo') });
  const enlazar = () => {
    el.querySelectorAll('[data-accion="camara"],[data-accion="galeria"]').forEach(b => b.onclick = async () => {
      const archivo = await selectorArchivo(b.dataset.accion === 'camara');
      if (!archivo) return;
      // El avance y el fallo se quedan escritos en la hoja: el aviso flotante dura solo unos segundos.
      const linea = el.querySelector('#foto-estado');
      linea.className = 'ayuda'; linea.textContent = t('fotos.subiendo');
      try { await subirFoto(receta, archivo); alCambiar?.(); cerrar(); } catch (e) { linea.className = 'aviso'; linea.textContent = e.message; tostada(e.message); }
    });
    el.querySelectorAll('[data-foto]').forEach(b => b.onclick = async () => {
      try {
        const r = await api('PUT', `/api/recetas/${receta.id}/fotos/${b.dataset.foto}`, {});
        Object.assign(receta, r); actualizarReceta(r); tostada(t('fotos.portada_ok')); alCambiar?.();
        el.innerHTML = '<div class="tirador" aria-hidden="true"></div>' + pintarHoja(); enlazar();
      } catch (e) { tostada(e.message); }
    });
    const quitar = el.querySelector('[data-accion="quitar"]');
    if (quitar) quitar.onclick = async () => {
      const p = (receta.fotos ?? []).find(f => f.portada) ?? receta.fotos[0];
      if (!p || !confirm(t('fotos.quitar_confirma'))) return;
      try {
        const r = await api('DELETE', `/api/recetas/${receta.id}/fotos/${p.archivo}`);
        Object.assign(receta, r); actualizarReceta(r); alCambiar?.();
        el.innerHTML = '<div class="tirador" aria-hidden="true"></div>' + pintarHoja(); enlazar();
      } catch (e) { tostada(e.message); }
    };
  };
  enlazar();
}
