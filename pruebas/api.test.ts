// Pruebas de la API de la fase 1, con una carpeta de datos temporal (no toca datos/).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cabecerasEscritura } from './ayuda.ts';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATOS = mkdtempSync(path.join(tmpdir(), 'recetario-pruebas-'));
const PUERTO = 4357;
let servidor: ChildProcess;

before(async () => {
  servidor = spawn(process.execPath, ['src/servidor.ts'], {
    cwd: RAIZ, env: { ...process.env, RECETARIO_PUERTO: String(PUERTO), RECETARIO_DATOS: DATOS }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise<void>(ok => servidor.stdout!.on('data', d => { if (String(d).includes('escuchando')) ok(); }));
  await new Promise(r => setTimeout(r, 200));
});
after(() => { servidor.kill(); rmSync(DATOS, { recursive: true, force: true }); });

const api = async (metodo: string, ruta: string, cuerpo?: unknown, cabeceras?: Record<string, string>) => {
  cabeceras ??= metodo === 'GET' ? {} : await cabecerasEscritura(PUERTO);
  const r = await fetch(`http://127.0.0.1:${PUERTO}${ruta}`, {
    method: metodo, headers: { 'content-type': 'application/json', ...cabeceras }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { status: r.status, datos: await r.json().catch(() => null) };
};

const receta = {
  nombre: 'Prueba de bizcocho', momento: 'Desayuno', categoria: 'Dulces y postres', raciones: 4, coccion_min: 20,
  ingredientes: [{ nombre: 'Harina de almendra', gramos: 100 }, { nombre: 'Queso cottage', gramos: 90 }, { nombre: 'Agua', medida: '3 cdas' }],
  pasos: [{ texto: 'Mezcla todo.' }, { texto: 'Horno a 180 °C, 12 min.' }],
};

const salidaPlan = (semana: string) => JSON.parse(readFileSync(path.join(DATOS, 'salida', 'plan', `semana-${semana}.json`), 'utf8'));

test('al arrancar deja el plan de esta semana y la siguiente, aunque estén vacías', () => {
  const archivos = readdirSync(path.join(DATOS, 'salida', 'plan')).sort();
  assert.equal(archivos.length, 2);
  for (const a of archivos) {
    const s = JSON.parse(readFileSync(path.join(DATOS, 'salida', 'plan', a), 'utf8'));
    assert.equal(s.dias.length, 7);
    assert.match(s.actualizado, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
    assert.ok(s.dias.every((d: { comidas: unknown[] }) => d.comidas.length === 0));
  }
});

test('escribir sin token CSRF se rechaza', async () => {
  const r = await api('POST', '/api/recetas', receta, { Origin: `http://127.0.0.1:${PUERTO}` });
  assert.equal(r.status, 403);
});

test('crear, leer, editar con versión nueva y volver atrás', async () => {
  const c = await api('POST', '/api/recetas', receta);
  assert.equal(c.status, 201);
  assert.equal(c.datos.id, 'prueba-de-bizcocho');
  assert.equal(c.datos.ingredientes[1].producto, 'Queso cottage');
  assert.equal(c.datos.ingredientes[1].alimento, 'cottage_2');

  const e = await api('PUT', '/api/recetas/prueba-de-bizcocho', { ...receta, estado: 'Probada', ingredientes: [...receta.ingredientes, { nombre: 'Canela', medida: '1 cdta' }], nueva_version: true, cambio: 'Con canela' });
  assert.equal(e.status, 200);
  assert.equal(e.datos.version, 2);
  assert.equal(e.datos.estado, 'Por probar');
  assert.equal(e.datos.versiones[0].cambio, 'Con canela');
  assert.equal(e.datos.versiones[0].receta.ingredientes.length, 3);

  const v = await api('POST', '/api/recetas/prueba-de-bizcocho/volver', { version: 1 });
  assert.equal(v.datos.version, 3);
  assert.equal(v.datos.ingredientes.length, 3);
});

test('los datos malos se rechazan con un mensaje claro', async () => {
  const r = await api('POST', '/api/recetas', { ...receta, nombre: '' });
  assert.equal(r.status, 400);
  assert.match(r.datos.error, /nombre/);
  const r2 = await api('POST', '/api/recetas', { ...receta, momento: 'Merienda' });
  assert.equal(r2.status, 400);
  const r3 = await api('GET', '/api/recetas/..%2Fcredenciales');
  assert.notEqual(r3.status, 200);
});

test('lo que falta va a la compra, y al tacharlo pasa a «Tengo»', async () => {
  const c = await api('POST', '/api/recetas/prueba-de-bizcocho/compra', {});
  assert.equal(c.datos.anadidos, 2); // almendra y queso cottage; el agua no
  const item = c.datos.compra.items.find((i: { nombre: string }) => i.nombre === 'Queso cottage');
  assert.deepEqual(item.para, ['Prueba de bizcocho']);
  const t = await api('PUT', `/api/compra/items/${item.id}`, { tachado: true });
  assert.equal(t.status, 200);
  const d = await api('GET', '/api/despensa');
  assert.equal(d.datos.productos.find((p: { nombre: string }) => p.nombre === 'Queso cottage').estado, 'tengo');
  const q = await api('POST', '/api/compra/quitar-tachado', {});
  assert.equal(q.datos.items.length, 1);
});

test('despensa: añadir, cambiar estado y no repetir', async () => {
  const a = await api('POST', '/api/despensa/productos', { nombre: 'Fresas' });
  assert.equal(a.status, 201);
  const p = a.datos.productos.find((x: { nombre: string }) => x.nombre === 'Fresas');
  assert.equal(p.categoria, 'Frescos');
  const e = await api('PUT', `/api/despensa/productos/${p.id}`, { estado: 'acabo' });
  assert.equal(e.datos.productos.find((x: { id: string }) => x.id === p.id).estado, 'acabo');
  const otra = await api('POST', '/api/despensa/productos', { nombre: 'fresas' });
  assert.equal(otra.status, 400);
});

test('«Cómo me salió» se guarda y puede marcar la receta como Probada', async () => {
  const sin = await api('POST', '/api/hechas', { receta: 'prueba-de-bizcocho', chips: [] });
  assert.equal(sin.status, 400);
  const h = await api('POST', '/api/hechas', { receta: 'prueba-de-bizcocho', estrellas: 4, chips: ['Salió bien'], salio: 'Rico', escala: 0.5, marcar_probada: true });
  assert.equal(h.status, 201);
  assert.equal(h.datos.escala, 0.5);
  const p = await api('GET', '/api/personal');
  assert.equal(p.datos.hechas.length, 1);
  const r = await api('GET', '/api/recetas/prueba-de-bizcocho');
  assert.equal(r.datos.estado, 'Probada');
});

test('fotos: solo imágenes de verdad', async () => {
  const falsa = await fetch(`http://127.0.0.1:${PUERTO}/api/recetas/prueba-de-bizcocho/fotos`, {
    method: 'POST', headers: { ...(await cabecerasEscritura(PUERTO)), 'content-type': 'image/jpeg' }, body: 'esto no es una foto',
  });
  assert.equal(falsa.status, 400);
  // JPEG mínimo de 1×1 píxel.
  const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
  const r = await fetch(`http://127.0.0.1:${PUERTO}/api/recetas/prueba-de-bizcocho/fotos`, {
    method: 'POST', headers: { ...(await cabecerasEscritura(PUERTO)), 'content-type': 'image/jpeg' }, body: jpeg,
  });
  assert.equal(r.status, 201);
  const foto = await r.json();
  assert.equal(foto.portada, true);
  const g = await fetch(`http://127.0.0.1:${PUERTO}/fotos/prueba-de-bizcocho/${foto.archivo}`);
  assert.equal(g.status, 200);
  assert.equal(g.headers.get('content-type'), 'image/jpeg');
});

test('etiqueta propia: se guarda y se valida', async () => {
  const mal = await api('PUT', '/api/etiquetas', { producto: 'Queso cottage', proteina: 500, azucar: 3 });
  assert.equal(mal.status, 400);
  const bien = await api('PUT', '/api/etiquetas', { producto: 'Queso cottage', proteina: '12,5', azucar: 3 });
  assert.equal(bien.datos['Queso cottage'].proteina, 12.5);
});

test('plan: poner, copiar la semana anterior, lista desde el plan y archivo para el agenda', async () => {
  // Martes 10/11/2026 está en la semana 46 (lunes 9).
  const p = await api('PUT', '/api/plan/2026-11-10/Desayuno', { receta: 'prueba-de-bizcocho', escala: 0.5 });
  assert.equal(p.status, 200);
  assert.equal(p.datos.desde, '2026-11-09');
  assert.equal(p.datos.semana, '2026-46');
  assert.equal(p.datos.dias['2026-11-10'].Desayuno.escala, 0.5);

  const mal = await api('PUT', '/api/plan/2026-11-10/Merienda', { receta: 'prueba-de-bizcocho' });
  assert.equal(mal.status, 400);
  const noexiste = await api('PUT', '/api/plan/2026-11-10/Cena', { receta: 'no-existe' });
  assert.equal(noexiste.status, 404);
  const fechaMala = await api('PUT', '/api/plan/2026-13-40/Cena', { receta: 'prueba-de-bizcocho' });
  assert.equal(fechaMala.status, 400);

  const g = await api('GET', '/api/plan?desde=2026-11-12');
  assert.equal(g.datos.desde, '2026-11-09');
  assert.equal(Object.keys(g.datos.dias).length, 7);

  const c = await api('POST', '/api/plan/copiar', { desde: '2026-11-16' });
  assert.equal(c.datos.copiadas, 1);
  assert.equal(c.datos.dias['2026-11-17'].Desayuno.receta, 'prueba-de-bizcocho');

  const salida = JSON.parse(readFileSync(path.join(DATOS, 'salida', 'plan', 'semana-2026-46.json'), 'utf8'));
  assert.equal(salida.app, 'recetario');
  assert.equal(salida.desde, '2026-11-09');
  assert.equal(salida.dias.length, 7);
  assert.deepEqual(salida.dias[1].comidas[0], { momento: 'Desayuno', receta: 'Prueba de bizcocho', receta_id: 'prueba-de-bizcocho', escala: 0.5, minutos: 20 });

  const lista = await api('POST', '/api/compra/desde-plan', { desde: '2026-11-09' });
  assert.equal(lista.status, 200);
  assert.equal(lista.datos.recetas, 1);

  const q = await api('DELETE', '/api/plan/2026-11-10/Desayuno');
  assert.equal(q.datos.dias['2026-11-10'].Desayuno, undefined);
});

test('editar o borrar una receta actualiza el plan y las raciones de salida; borrada va a la papelera', async () => {
  const dia = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);
  const p = await api('PUT', `/api/plan/${dia}/Cena`, { receta: 'prueba-de-bizcocho' });
  const comida = () => salidaPlan(p.datos.semana).dias.find((d: { fecha: string }) => d.fecha === dia).comidas[0];
  const racion = () => JSON.parse(readFileSync(path.join(DATOS, 'salida', 'raciones', `${dia}.json`), 'utf8')).raciones[0];

  await api('PUT', '/api/recetas/prueba-de-bizcocho', { ...receta, nombre: 'Bizcocho nuevo', coccion_min: 35 });
  assert.equal(comida().receta, 'Bizcocho nuevo');
  assert.equal(comida().minutos, 35);
  assert.equal(racion().receta, 'Bizcocho nuevo');

  const b = await api('DELETE', '/api/recetas/prueba-de-bizcocho');
  assert.equal(b.status, 200);
  assert.equal(comida().receta, '(receta borrada)');
  assert.equal(racion().receta, '(receta borrada)');
  const r = await api('GET', '/api/recetas/prueba-de-bizcocho');
  assert.equal(r.status, 404);
});
