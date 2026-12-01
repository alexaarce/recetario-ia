// Servidor del Recetario. Escucha solo en 127.0.0.1 y ::1 (solo este ordenador).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { RAIZ, config, textos, version, versionEnDisco } from './config.ts';
import { crearToken, decidir } from './acceso.ts';
import { atenderApi, servirFoto } from './api.ts';
import { refrescarRaciones } from './raciones.ts';
import { refrescarSalida } from './plan.ts';
import { cargarEjemploSiHaceFalta } from './ejemplo.ts';
import { copiaSinFallar } from './copias.ts';
import { ponerCategoriasNuevas } from './categorias.ts';

const PUBLICO = path.join(RAIZ, 'public');

const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

const CABECERAS_SEGURIDAD = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; script-src 'self'; form-action 'self'; frame-ancestors 'none'",
};

const escapar = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Rellena {{grupo.clave}} con config/textos.json y {{version}}. Todo escapado. */
function rellenar(html: string, extra: Record<string, string> = {}): string {
  return html.replace(/\{\{([\w.]+)\}\}/g, (_, k: string) => {
    if (k in extra) return escapar(extra[k]);
    if (k === 'version') return escapar(version);
    const [g, c] = k.split('.');
    return escapar(textos[g]?.[c] ?? '');
  });
}

function enviar(res: ServerResponse, estado: number, cuerpo: string | Buffer, tipo: string, cabeceras: Record<string, string> = {}) {
  res.writeHead(estado, { 'Content-Type': tipo, ...CABECERAS_SEGURIDAD, ...cabeceras });
  res.end(cuerpo);
}

async function pagina(res: ServerResponse, archivo: string, extra: Record<string, string> = {}, estado = 200, cabeceras: Record<string, string> = {}) {
  const html = await readFile(path.join(PUBLICO, archivo), 'utf8');
  enviar(res, estado, rellenar(html, extra), TIPOS['.html'], { 'Cache-Control': 'no-store', ...cabeceras });
}

async function estatico(req: IncomingMessage, res: ServerResponse, rutaPedida: string): Promise<boolean> {
  // tokens.css vive en config/ para cambiarlo sin tocar código.
  const archivo = rutaPedida === '/tokens.css'
    ? path.join(RAIZ, 'config', 'tokens.css')
    : path.join(PUBLICO, path.normalize(rutaPedida).replace(/^([/\\])+/, ''));
  if (rutaPedida !== '/tokens.css' && !archivo.startsWith(PUBLICO + path.sep)) return false;
  const ext = path.extname(archivo);
  if (!TIPOS[ext] || ext === '.html') return false;
  try {
    // Huella del archivo (tamaño y fecha): el navegador pregunta si cambió y solo lo descarga si es así.
    // Así, tras una actualización, el móvil nunca se queda con pantallas viejas.
    const info = await stat(archivo);
    const huella = `"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
    if (req.headers['if-none-match'] === huella) {
      res.writeHead(304, { ETag: huella, 'Cache-Control': 'no-cache', ...CABECERAS_SEGURIDAD });
      res.end();
      return true;
    }
    const datos = await readFile(archivo);
    enviar(res, 200, datos, TIPOS[ext], { 'Cache-Control': 'no-cache', ETag: huella });
    return true;
  } catch { return false; }
}

async function atender(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://recetario');
  const p = url.pathname;

  // Quién entra y si puede cambiar algo (src/acceso.ts). Antes de servir nada, también los archivos.
  const d = await decidir(req, p);
  if (!d.pasa) {
      return enviar(res, d.estado, JSON.stringify({ mensaje: d.motivo, ...(d.csrf ? { csrf: true } : {}) }), TIPOS['.json'], { 'Cache-Control': 'no-store' });
  }
  const usuario = d.usuario;

  // Para saber si está encendida. No da ningún dato.
  if (p === '/salud' && req.method === 'GET') return enviar(res, 200, JSON.stringify({ ok: true, app: 'recetario', version }), TIPOS['.json']);

  // Para el aviso de «Versión nueva». Solo las dos versiones.
  if (p === '/api/version' && req.method === 'GET') return enviar(res, 200, JSON.stringify({ enMarcha: version, enDisco: versionEnDisco() }), TIPOS['.json'], { 'Cache-Control': 'no-store' });

  // Token CSRF para las acciones. Solo lo puede leer la propia página (otra web no lee respuestas de aquí).
  if (p === '/api/csrf' && req.method === 'GET') return enviar(res, 200, JSON.stringify({ token: crearToken(req) }), TIPOS['.json'], { 'Cache-Control': 'no-store' });

  if (req.method === 'GET' && (await estatico(req, res, p))) return;

  if (p.startsWith('/api/')) return atenderApi(req, res, usuario, p);

  const foto = p.match(/^\/fotos\/([^/]+)\/([^/]+)$/);
  if (foto && req.method === 'GET' && servirFoto(res, foto[1], foto[2])) return;

  if (p === '/' && req.method === 'GET') return pagina(res, 'app.html');

  return pagina(res, 'error.html', { mensaje: textos.errores.no_encontrado }, 404);
}

function arrancar() {
  for (const direccion of config.direcciones) {
    const servidor = createServer((req, res) => {
      atender(req, res).catch(err => {
        // El registro no guarda datos personales: solo el tipo de error y la ruta.
        console.error(`[error] ${req.method} ${req.url?.split('?')[0]}: ${err instanceof Error ? err.message : 'desconocido'}`);
        if (!res.headersSent) enviar(res, 500, textos.errores.servidor, 'text/plain; charset=utf-8');
        else res.end();
      });
    });
    servidor.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRNOTAVAIL' || err.code === 'EAFNOSUPPORT') {
        console.log(`[aviso] ${direccion} no está disponible en este ordenador; sigo con las demás.`);
      } else if (err.code === 'EADDRINUSE') {
        console.error(`[error] El puerto ${config.puerto} ya está en uso en ${direccion}. ¿Está ya encendida?`);
        process.exitCode = 1;
      } else throw err;
    });
    servidor.listen(config.puerto, direccion, () => {
      const host = direccion.includes(':') ? `[${direccion}]` : direccion;
      console.log(`Recetario v${version} escuchando en http://${host}:${config.puerto}`);
    });
  }
}

// La copia del día, antes de tocar nada.
copiaSinFallar();
// Primer arranque: si no hay recetas, se cargan las de ejemplo (data/ejemplo/).
try { const n = cargarEjemploSiHaceFalta(); if (n) console.log(`Primer arranque: ${n} recetas de ejemplo cargadas.`); } catch (e) { console.error(`[aviso] No se pudieron cargar las recetas de ejemplo: ${(e as Error).message}`); }
// Categorías nuevas de la despensa (una sola vez, guardando antes cómo estaba).
try { const n = ponerCategoriasNuevas(); if (n !== null) console.log(`Despensa: ${n} productos pasan a las categorías nuevas.`); } catch (e) { console.error(`[aviso] No se pudieron poner las categorías nuevas: ${(e as Error).message}`); }
// El archivo de raciones (salida/raciones/) se pone al día al arrancar (por si cambió una receta con la app apagada).
try { refrescarRaciones(); } catch (e) { console.error(`[aviso] No se pudieron escribir las raciones: ${(e as Error).message}`); }
// Y el plan exportado (salida/plan/): así siempre están esta semana y la siguiente, aunque estén vacías.
try { refrescarSalida(); } catch (e) { console.error(`[aviso] No se pudo escribir el plan: ${(e as Error).message}`); }
arrancar();
