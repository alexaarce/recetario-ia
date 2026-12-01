// Acceso al Recetario (versión local, sin login).
// - Solo se entra desde este ordenador: la conexión tiene que ser loopback y el Host, local (evita DNS rebinding).
// - Si la petición trae Origin o Referer, tienen que ser de la propia app.
// - Todo POST, PUT, PATCH o DELETE exige Origin o Referer de la propia app y el token en X-CSRF-Token.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { config } from './config.ts';

export const METODOS_QUE_CAMBIAN = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const LOCALES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

const hostsLocales = () => new Set([`127.0.0.1:${config.puerto}`, `localhost:${config.puerto}`, `[::1]:${config.puerto}`]);
/** Orígenes de la propia app. */
export const origenesValidos = () => new Set([
  `http://127.0.0.1:${config.puerto}`, `http://localhost:${config.puerto}`, `http://[::1]:${config.puerto}`,
]);
const hostDe = (req: IncomingMessage) => String(req.headers.host ?? '').toLowerCase();
export const hostValido = (req: IncomingMessage) => hostsLocales().has(hostDe(req));

/** Origen (sin ruta) de un Origin o Referer. Si no se entiende («null», basura), es como si faltara. */
function origenDe(crudo: string | string[] | undefined): string | null {
  if (typeof crudo !== 'string' || crudo === '' || crudo === 'null') return null;
  try { return new URL(crudo).origin.toLowerCase(); } catch { return null; }
}

// ---- Token CSRF ----
// Clave al azar al arrancar: un token viejo deja de valer al reiniciar y la app pide otro.
const CLAVE = randomBytes(32);
export const crearToken = (_req: IncomingMessage) => createHmac('sha256', CLAVE).update('csrf:local').digest('base64url');

function tokenValido(req: IncomingMessage): boolean {
  const recibido = Buffer.from(String(req.headers['x-csrf-token'] ?? ''));
  const esperado = Buffer.from(crearToken(req));
  return recibido.length === esperado.length && timingSafeEqual(recibido, esperado);
}

// ---- Decisión ----
export type Decision =
  | { pasa: true; usuario: string }
  | { pasa: false; estado: number; motivo: string; login?: string; csrf?: boolean };

const no = (estado: number, motivo: string, extra: { csrf?: boolean } = {}): Decision => ({ pasa: false, estado, motivo, ...extra });

/** Usuario de los datos. La versión local tiene uno solo. */
export const USUARIO = 'local';

/** Decide si la petición sigue. No responde: lo hace el servidor con lo que devuelve. */
export async function decidir(req: IncomingMessage, _ruta: string): Promise<Decision> {
  const cambia = METODOS_QUE_CAMBIAN.has(req.method ?? 'GET');
  if (!LOCALES.has(req.socket.remoteAddress ?? '')) return no(403, 'Solo se entra desde este ordenador.');
  if (!hostValido(req)) return no(403, 'Dirección no reconocida.');

  // Origin ajeno: 403 siempre. Referer ajeno (sin Origin): 403 solo si la petición cambia datos.
  const origen = origenDe(req.headers.origin);
  const referer = origen === null ? origenDe(req.headers.referer) : null;
  if (origen !== null && !origenesValidos().has(origen)) return no(403, 'Petición desde otra página.');
  if (cambia && referer !== null && !origenesValidos().has(referer)) return no(403, 'Petición desde otra página.');

  if (cambia) {
    if (origen === null && referer === null) return no(403, 'Petición desde otra página.');
    if (!tokenValido(req)) return no(403, 'Falta el token de seguridad. Recarga la página.', { csrf: true });
  }
  return { pasa: true, usuario: USUARIO };
}
