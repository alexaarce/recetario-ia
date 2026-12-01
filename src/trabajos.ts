// Pedidos largos a la IA. El móvil puede irse mientras tanto (otra app, pantalla apagada, sin señal): el pedido
// sigue aquí y lo que sale queda en datos/ia-trabajos/<número>.json hasta que el móvil pregunta por él.
import { existsSync } from 'node:fs';
import { textos } from './config.ts';
import { enDatos, escribir, hoyISO, leer } from './almacen.ts';
import { ErrorDatos } from './validar.ts';

type Trabajo = { id: string; usuario: string; creado: string; estado: 'en_marcha' | 'listo'; status?: number; datos?: unknown };

const vivos = new Set<string>(); // los que se están haciendo en este arranque
const archivo = (tid: string) => enDatos('ia-trabajos', `${tid}.json`);

/** El número lo pone el aparato que pide, para poder preguntar aunque se pierda la primera respuesta. */
export function idTrabajo(v: unknown): string {
  if (typeof v !== 'string' || !/^[a-f0-9]{24}$/.test(v)) throw new ErrorDatos('El número del pedido no es válido.');
  return v;
}

export function lanzar(tid: string, usuario: string, hacer: (fin: (status: number, datos: unknown) => void) => Promise<unknown>) {
  if (existsSync(archivo(tid))) return; // el mismo pedido repetido no se hace dos veces
  const trabajo: Trabajo = { id: tid, usuario, creado: hoyISO(), estado: 'en_marcha' };
  escribir(archivo(tid), trabajo);
  vivos.add(tid);
  let acabado = false;
  const fin = (status: number, datos: unknown) => {
    escribir(archivo(tid), { ...trabajo, estado: 'listo', status, datos });
    acabado = true;
  };
  const fallo = () => fin(500, { error: textos.errores.servidor });
  hacer(fin)
    .then(() => { if (!acabado) fallo(); })
    .catch((e: unknown) => {
      if (e instanceof ErrorDatos) return fin(400, { error: e.message });
      console.error(`[error] pedido de IA: ${e instanceof Error ? e.message : 'desconocido'}`);
      fallo();
    })
    .catch((e: unknown) => console.error(`[error] no se pudo guardar el resultado de la IA: ${(e as Error).message}`))
    .finally(() => vivos.delete(tid));
}

/** Cómo va un pedido. `null` si no está o es de otra persona. Solo lee. */
export function consultar(tid: string, usuario: string): { estado: Trabajo['estado']; status?: number; datos?: unknown } | null {
  const t = leer<Trabajo | null>(archivo(tid), null);
  if (!t || t.usuario !== usuario) return null;
  if (t.estado === 'en_marcha' && !vivos.has(tid)) return { estado: 'listo', status: 503, datos: { error: 'Se cortó porque la app se reinició. Vuelve a intentarlo.' } };
  return { estado: t.estado, status: t.status, datos: t.datos };
}
