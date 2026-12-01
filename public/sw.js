// Service worker: la app se abre sin conexión con lo último que se vio.
// - Archivos de la app: primero la red (para ver los cambios), si no hay, lo guardado.
// - Lecturas de la API (GET): igual; la respuesta guardada lleva la cabecera X-Desde-Cache para avisar.
// - Lo que escribe (POST, PUT, DELETE) no pasa por aquí: sin conexión, la app lo guarda en su cola (nucleo.js) o lo dice.
const CACHE = 'recetario-v0.12.0';
const FIJOS = [
  '/', '/tokens.css', '/base.css', '/app.css', '/icono.svg', '/favicon.svg', '/favicon-32.png', '/apple-touch-icon.png', '/icono-192.png', '/icono-512-recortable.png', '/manifest.webmanifest',
  '/js/main.js', '/js/nucleo.js', '/js/ia.js', '/js/escalar.js', '/js/nutricion.js', '/js/pautas.js', '/js/sin-conexion.js', '/js/sugerencias.js',
  '/js/vistas/recetas.js', '/js/vistas/ficha.js', '/js/vistas/cocinar.js', '/js/vistas/hecha.js',
  '/js/vistas/historial.js', '/js/vistas/editar.js', '/js/vistas/despensa.js', '/js/vistas/compra.js',
  '/js/vistas/hoy.js', '/js/vistas/plan.js', '/js/vistas/fotos.js',
  '/js/vistas/crear-ia.js', '/js/vistas/capturas.js', '/js/vistas/borrador.js', '/js/vistas/chat.js', '/js/vistas/propuesta.js', '/js/vistas/mis-pautas.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FIJOS)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function redPrimero(req) {
  try {
    // cache: 'no-cache' obliga a preguntar al ordenador si el archivo cambió (con su ETag).
    // (Una navegación no admite opciones: el HTML ya sale con no-store.)
    const r = req.mode === 'navigate' ? await fetch(req) : await fetch(req, { cache: 'no-cache' });
    if (r.ok && !r.redirected) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(req, copia)); }
    return r;
  } catch {
    const guardada = await caches.match(req);
    if (!guardada) throw new Error('sin conexión');
    const h = new Headers(guardada.headers);
    h.set('X-Desde-Cache', '1');
    return new Response(await guardada.blob(), { status: guardada.status, headers: h });
  }
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // El token CSRF, /salud y lo de la IA (cómo va un pedido) nunca se guardan.
  if (url.pathname === '/api/csrf' || url.pathname === '/salud' || url.pathname.startsWith('/api/ia/')) return;
  e.respondWith(redPrimero(e.request));
});
