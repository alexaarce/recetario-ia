// Fase A del modelo de datos: guardado seguro, un solo escritor, ids sin reutilizar y copia diaria.
// Todo con una carpeta de datos temporal (no toca datos/).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { request } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cabecerasEscritura } from './ayuda.ts';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATOS = mkdtempSync(path.join(tmpdir(), 'recetario-seguros-'));
const PUERTO = 4361;
process.env.RECETARIO_DATOS = DATOS; // antes de cargar los módulos de la app
const { escribir, escribirArchivo } = await import('../src/almacen.ts');
const { conBloqueo } = await import('../src/bloqueo.ts');
const { copiarDelDia, quitarAntiguas } = await import('../src/copias.ts');
const { diaLocal } = await import('../src/raciones.ts');

const en = (...p: string[]) => path.join(DATOS, ...p);
const json = (...p: string[]) => JSON.parse(readFileSync(en(...p), 'utf8'));
const hoy = diaLocal(new Date().toISOString());
const COPIA = `recetario-${hoy}`;
let servidor: ChildProcess;

before(async () => {
  // Datos de antes de arrancar, y cosas que nunca deben copiarse.
  escribir(en('despensa.json'), { categorias: ['Frescos', 'Nevera', 'Congelador', 'Harinas y almidones', 'Cereales y semillas', 'Endulzantes y chocolate', 'Despensa seca', 'Especias y condimentos', 'Otros'], productos: [{ id: 'sal', nombre: 'Sal', categoria: 'Otros', estado: 'tengo' }] });
  for (const [carpeta, archivo] of [['credenciales', 'falso.json'], ['capturas-tmp', 'a.jpg'], ['fotos/x', 'b.jpg']]) {
    mkdirSync(en(carpeta), { recursive: true });
    writeFileSync(en(carpeta, archivo), '{}');
  }
  servidor = spawn(process.execPath, ['src/servidor.ts'], {
    cwd: RAIZ, env: { ...process.env, RECETARIO_PUERTO: String(PUERTO) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise<void>(ok => servidor.stdout!.on('data', d => { if (String(d).includes('escuchando')) ok(); }));
  await new Promise(r => setTimeout(r, 200));
});
after(() => { servidor.kill(); rmSync(DATOS, { recursive: true, force: true }); });

const api = async (metodo: string, ruta: string, cuerpo?: unknown) => {
  const cabeceras = metodo === 'GET' ? {} : await cabecerasEscritura(PUERTO);
  const r = await fetch(`http://127.0.0.1:${PUERTO}${ruta}`, {
    method: metodo, headers: { 'content-type': 'application/json', ...cabeceras }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { status: r.status, datos: await r.json().catch(() => null) };
};

test('al arrancar hace la copia del día, sin credenciales, capturas ni fotos', () => {
  assert.deepEqual(readdirSync(en('copias')), [COPIA]);
  assert.deepEqual(readdirSync(en('copias', COPIA)), ['despensa.json']);
  assert.equal(json('copias', COPIA, 'despensa.json').productos.length, 1);
});

test('si falta la copia de hoy, la hace antes del primer guardado y no la repite', async () => {
  rmSync(en('copias'), { recursive: true });
  assert.equal((await api('POST', '/api/despensa/productos', { nombre: 'Fresas' })).status, 201);
  // Guarda cómo estaba antes del cambio.
  assert.equal(json('copias', COPIA, 'despensa.json').productos.length, 1);
  await api('POST', '/api/despensa/productos', { nombre: 'Kiwi' });
  assert.equal(json('copias', COPIA, 'despensa.json').productos.length, 1);
  assert.equal(json('despensa.json').productos.length, 3);
});

test('muchos guardados a la vez no se pisan', async () => {
  const nombres = Array.from({ length: 15 }, (_, i) => `Cosa ${i}`);
  const respuestas = await Promise.all(nombres.map(nombre => api('POST', '/api/compra/items', { nombre })));
  assert.ok(respuestas.every(r => r.status === 201));
  assert.equal(json('compra.json').items.length, 15);
  assert.ok(!existsSync(en('.bloqueo')));
});

test('un guardado que llega despacio no pisa a otro hecho mientras tanto', async () => {
  const cabeceras = { ...(await cabecerasEscritura(PUERTO)), 'content-type': 'application/json', 'transfer-encoding': 'chunked' };
  const lento = request({ host: '127.0.0.1', port: PUERTO, path: '/api/compra/items', method: 'POST', headers: cabeceras });
  const fin = new Promise<number>((ok, mal) => { lento.on('response', r => { r.resume(); ok(r.statusCode!); }); lento.on('error', mal); });
  lento.write('{"nombre":');
  await new Promise(r => setTimeout(r, 200)); // el primero ya está atendiéndose, sin terminar de llegar
  assert.equal((await api('POST', '/api/compra/items', { nombre: 'Rápido' })).status, 201);
  lento.end('"Lento"}');
  assert.equal(await fin, 201);
  const nombres = json('compra.json').items.map((i: { nombre: string }) => i.nombre);
  assert.ok(nombres.includes('Rápido') && nombres.includes('Lento'));
});

test('una receta borrada no presta su id ni su historial a otra nueva', async () => {
  const receta = { nombre: 'Prueba segura', categoria: 'Platos', ingredientes: [{ nombre: 'Sal' }], pasos: [{ texto: 'Mezcla.' }] };
  const una = await api('POST', '/api/recetas', receta);
  assert.equal(una.datos.id, 'prueba-segura');
  await api('PUT', '/api/favoritas/prueba-segura', { favorita: true });
  await api('DELETE', '/api/recetas/prueba-segura');
  const otra = await api('POST', '/api/recetas', receta);
  assert.notEqual(otra.datos.id, 'prueba-segura');
  assert.match(otra.datos.id, /^prueba-segura-[a-f0-9]{4}$/);
  assert.ok(json('ids-usados.json').recetas.includes('prueba-segura'));
});

test('un producto borrado no presta su id a otro con el mismo nombre', async () => {
  const a = await api('POST', '/api/despensa/productos', { nombre: 'Mango' });
  const id = a.datos.productos.find((p: { nombre: string }) => p.nombre === 'Mango').id;
  await api('DELETE', `/api/despensa/productos/${id}`);
  const b = await api('POST', '/api/despensa/productos', { nombre: 'Mango' });
  assert.notEqual(b.datos.productos.find((p: { nombre: string }) => p.nombre === 'Mango').id, id);
});

test('una foto se guarda entera y no deja temporales', async () => {
  const rid = (await api('GET', '/api/recetas')).datos[0].id;
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300_000, 7)]);
  const r = await fetch(`http://127.0.0.1:${PUERTO}/api/recetas/${rid}/fotos`, {
    method: 'POST', headers: { ...(await cabecerasEscritura(PUERTO)), 'content-type': 'image/jpeg' }, body: jpeg,
  });
  assert.equal(r.status, 201);
  const { archivo } = await r.json();
  assert.deepEqual(readdirSync(en('fotos', rid)), [archivo]);
  assert.ok(readFileSync(en('fotos', rid, archivo)).equals(jpeg));
});

test('si una escritura falla, el archivo anterior queda como estaba', () => {
  escribir(en('prueba.json'), { v: 1 });
  assert.throws(() => escribirArchivo(en('prueba.json'), 5 as unknown as string));
  assert.deepEqual(json('prueba.json'), { v: 1 });
  assert.ok(!readdirSync(DATOS).some(f => f.endsWith('.tmp')));
});

test('el turno de escritura se suelta aunque falle, y se recupera si quedó abandonado', () => {
  assert.throws(() => conBloqueo(() => { throw new Error('fallo'); }), /fallo/);
  assert.ok(!existsSync(en('.bloqueo')));
  const muerto = spawnSync(process.execPath, ['-e', '']).pid!;
  writeFileSync(en('.bloqueo'), String(muerto));
  assert.equal(conBloqueo(() => 1), 1);
  writeFileSync(en('.bloqueo'), String(process.ppid)); // vivo, pero de hace dos minutos
  const antes = new Date(Date.now() - 120_000);
  utimesSync(en('.bloqueo'), antes, antes);
  assert.equal(conBloqueo(() => 2), 2);
});

test('la orden de copia dice qué hizo y no borra copias viejas mientras no se active', () => {
  for (let d = 1; d <= 31; d++) mkdirSync(en('copias', `recetario-2026-01-${String(d).padStart(2, '0')}`), { recursive: true });
  const r = spawnSync(process.execPath, ['scripts/copia.ts'], { cwd: RAIZ, env: process.env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ya estaba/);
  assert.equal(copiarDelDia('2026-02-01').estado, 'hecha');
  assert.equal(readdirSync(en('copias')).length, 33);
});

test('con el borrado activado quedan las 30 más nuevas y no toca otras carpetas', () => {
  mkdirSync(en('copias', 'mia'), { recursive: true });
  assert.equal(copiarDelDia('2026-02-02', { guardar: 30, borrar_antiguas: true }).estado, 'hecha');
  const quedan = readdirSync(en('copias'));
  assert.equal(quedan.length, 31);
  assert.ok(quedan.includes('mia') && quedan.includes(COPIA));
  assert.ok(!quedan.includes('recetario-2026-01-01'));
  assert.deepEqual(quitarAntiguas(en('copias'), 30), []);
});
