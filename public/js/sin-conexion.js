// Cómo queda cada dato si el cambio se guarda en la cola sin conexión (fase 5).
// Solo se usa para que la pantalla siga igual que si se hubiera guardado; al volver la conexión
// se recargan los datos de verdad del ordenador.
import { estado } from './nucleo.js';

const copia = o => JSON.parse(JSON.stringify(o));
const tmpId = () => `sin-conexion-${Date.now().toString(36)}`;

export function compraTachar(id, tachado) {
  const c = copia(estado.compra);
  const it = c.items.find(x => x.id === id);
  if (it) it.tachado = tachado;
  return c;
}

export function compraAnadir(nombre) {
  const c = copia(estado.compra);
  c.items.push({ id: tmpId(), nombre, categoria: 'Otros', para: [], tachado: false, sinConexion: true });
  return c;
}

export function despensaEstado(id, nuevo) {
  const d = copia(estado.despensa);
  const p = d.productos.find(x => x.id === id);
  if (p) p.estado = nuevo;
  return d;
}

export function despensaAnadir(nombre, categoria = 'Otros') {
  const d = copia(estado.despensa);
  d.productos.push({ id: tmpId(), nombre, categoria, estado: 'tengo', sinConexion: true });
  return d;
}

export function favorita(rid, si) {
  const p = copia(estado.personal);
  p.favoritas = p.favoritas.filter(x => x !== rid);
  if (si) p.favoritas.push(rid);
  return p;
}

/** El plan de la semana abierta con una comida puesta (o quitada si `comida` es null). */
export function plan(dia, momento, comida) {
  const p = copia(estado.plan ?? { dias: {} });
  if (!(dia in p.dias)) return p; // otra semana: se verá al volver la conexión
  if (comida) p.dias[dia][momento] = comida;
  else delete p.dias[dia][momento];
  return p;
}

export function hecha(cuerpo, receta) {
  return { ...cuerpo, id: tmpId(), version: receta?.version ?? 1, sinConexion: true };
}
