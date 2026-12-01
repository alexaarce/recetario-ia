// Pedidos a la IA. El ordenador sigue trabajando aunque el móvil se vaya (otra app, pantalla apagada o sin señal):
// aquí se apunta el número del pedido y se pregunta por él hasta que está listo.
import { api, t } from './nucleo.js';

const CLAVE = 'recetario_ia';
const CADA_MS = 2500;
const CADUCA_MS = 60 * 60_000;   // un pedido sin recoger se olvida al cabo de una hora
const PACIENCIA_MS = 8 * 60_000; // lo más que se espera seguido

const enMarcha = new Map(); // tipo → { promesa, alEsperar, cancelado }
const memoria = {};         // por si el navegador no deja guardar

const guardados = () => { try { return JSON.parse(localStorage.getItem(CLAVE) || '{}'); } catch { return {}; } };
function apuntar(tipo, pedido) {
  memoria[tipo] = pedido;
  const p = guardados();
  if (pedido) p[tipo] = pedido; else delete p[tipo];
  try { localStorage.setItem(CLAVE, JSON.stringify(p)); } catch { /* queda en memoria */ }
}

/** El pedido de ese tipo que está sin recoger, o null. */
export function pendiente(tipo) {
  const p = tipo in memoria ? memoria[tipo] : guardados()[tipo];
  return p && Date.now() - p.cuando < CADUCA_MS ? p : null;
}

/** Ya se enseñó el resultado, o no se quiere esperar más. */
export function olvidar(tipo) {
  const e = enMarcha.get(tipo);
  if (e) { e.cancelado = true; enMarcha.delete(tipo); }
  apuntar(tipo, null);
}

function seguir(tipo, alEsperar, hacer) {
  const e = { alEsperar, cancelado: false };
  e.promesa = hacer(e).finally(() => { if (enMarcha.get(tipo) === e) enMarcha.delete(tipo); });
  enMarcha.set(tipo, e);
  return e.promesa;
}

const nuevoNumero = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');

/**
 * Hace un pedido y devuelve su resultado. Quien lo pide llama a `olvidar(tipo)` cuando ya lo ha enseñado.
 * `extra` se guarda con el pedido; `alEsperar({ segundos, sinSenal })` sirve para enseñar el avance.
 */
export function pedirIA(tipo, ruta, cuerpo, { extra, alEsperar } = {}) {
  const pedido = { id: nuevoNumero(), cuando: Date.now(), extra };
  apuntar(tipo, pedido);
  return seguir(tipo, alEsperar, async e => {
    try {
      const r = await api('POST', ruta, cuerpo, { cabeceras: { 'X-Trabajo': pedido.id } });
      if (!r.trabajo) return r; // el ordenador aún no está actualizado: contesta de una vez
    } catch (err) {
      if (!err.red) { apuntar(tipo, null); throw err; } // el ordenador contestó que no
      // Se perdió la respuesta, pero el pedido pudo llegar: se pregunta por él.
    }
    return preguntar(tipo, pedido, e);
  });
}

/** Sigue esperando un pedido que quedó sin recoger (o el que ya se está esperando). */
export function recogerIA(tipo, alEsperar) {
  const e = enMarcha.get(tipo);
  if (e) { e.alEsperar = alEsperar; return e.promesa; }
  const pedido = pendiente(tipo);
  if (!pedido) return Promise.reject(new Error(t('ia.no_llego')));
  return seguir(tipo, alEsperar, nuevo => preguntar(tipo, pedido, nuevo));
}

async function preguntar(tipo, pedido, e) {
  const inicio = Date.now();
  let noEsta = 0;
  for (;;) {
    if (e.cancelado) throw Object.assign(new Error(''), { cancelado: true });
    let sinSenal = false;
    try {
      const r = await api('GET', `/api/ia/trabajo/${pedido.id}`);
      noEsta = 0;
      if (r.estado === 'listo') {
        if (r.status >= 400) { apuntar(tipo, null); throw new Error(r.datos?.error || t('errores.servidor')); }
        return r.datos;
      }
    } catch (err) {
      if (err.red) sinSenal = true;
      else if (err.estado === 404) {
        if (++noEsta >= 3) { apuntar(tipo, null); throw new Error(t('ia.no_llego')); }
      } else throw err;
    }
    if (Date.now() - inicio > PACIENCIA_MS) throw new Error(t('ia.sigue_pendiente'));
    e.alEsperar?.({ segundos: Math.round((Date.now() - pedido.cuando) / 1000), sinSenal });
    await new Promise(ok => setTimeout(ok, CADA_MS));
  }
}

/** La línea de avance que se enseña mientras se espera. */
export const textoEspera = ({ segundos, sinSenal } = {}) =>
  t(sinSenal ? 'ia.sin_senal' : 'ia.esperando', { s: segundos ?? 0 });
