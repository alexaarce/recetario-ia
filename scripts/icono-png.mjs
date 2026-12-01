// Dibuja el icono de la app (el mismo que public/icono.svg) en PNG, para el iPhone y Android.
// Sin dependencias: pinta píxel a píxel con suavizado y escribe el PNG con zlib.
// Uso: node scripts/icono-png.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const FONDO = [0x9e, 0x4f, 0x46], TRAZO = [0xff, 0xfd, 0xfb];

// Puntos de las curvas del vapor (Bézier cúbica), en el sistema de 512.
function bezier(p0, p1, p2, p3, n = 60) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0],
      u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1]]);
  }
  return out;
}
const vapor = [
  ...bezier([200, 196], [200, 162], [234, 162], [234, 128]),
  ...bezier([282, 196], [282, 162], [316, 162], [316, 128]),
];
const distSeg = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};

function dentroFondo(x, y) {
  const r = 112, c = (a, b) => Math.hypot(x - a, y - b) <= r;
  if (x < 0 || y < 0 || x > 512 || y > 512) return false;
  if (x < r && y < r) return c(r, r);
  if (x > 512 - r && y < r) return c(512 - r, r);
  if (x < r && y > 512 - r) return c(r, 512 - r);
  if (x > 512 - r && y > 512 - r) return c(512 - r, 512 - r);
  return true;
}

function enTrazo(x, y) {
  // Borde del cuenco: línea de arriba y media circunferencia de abajo.
  if (distSeg(x, y, 104, 262, 408, 262) <= 13) return true;
  if (y >= 262 && Math.abs(Math.hypot(x - 256, y - 262) - 152) <= 13) return true;
  for (let i = 1; i < vapor.length; i++) {
    if (i === 61) continue; // salto entre las dos curvas
    if (distSeg(x, y, ...vapor[i - 1], ...vapor[i]) <= 11) return true;
  }
  return false;
}

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
function trozo(tipo, datos) {
  const t = Buffer.from(tipo), l = Buffer.alloc(4), c = Buffer.alloc(4);
  l.writeUInt32BE(datos.length); c.writeUInt32BE(crc32(Buffer.concat([t, datos])));
  return Buffer.concat([l, t, datos, c]);
}

function png(lado, fondoCompleto) {
  const S = 4, k = 512 / lado;
  const filas = [];
  for (let y = 0; y < lado; y++) {
    const fila = Buffer.alloc(1 + lado * 4);
    for (let x = 0; x < lado; x++) {
      let f = 0, tr = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const px = (x + (sx + 0.5) / S) * k, py = (y + (sy + 0.5) / S) * k;
        if (fondoCompleto || dentroFondo(px, py)) { f++; if (enTrazo(px, py)) tr++; }
      }
      const a = f / (S * S), m = f ? tr / f : 0;
      const o = 1 + x * 4;
      for (let i = 0; i < 3; i++) fila[o + i] = Math.round(FONDO[i] * (1 - m) + TRAZO[i] * m);
      fila[o + 3] = Math.round(a * 255);
    }
    filas.push(fila);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(lado, 0); ihdr.writeUInt32BE(lado, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), trozo('IHDR', ihdr), trozo('IDAT', deflateSync(Buffer.concat(filas))), trozo('IEND', Buffer.alloc(0))]);
}

// El iPhone redondea él solo las esquinas: el de 180 va con fondo completo.
writeFileSync(new URL('../public/icono-180.png', import.meta.url), png(180, true));
writeFileSync(new URL('../public/icono-192.png', import.meta.url), png(192, false));
writeFileSync(new URL('../public/icono-512.png', import.meta.url), png(512, false));
console.log('Iconos creados en public/: 180, 192 y 512 px.');
