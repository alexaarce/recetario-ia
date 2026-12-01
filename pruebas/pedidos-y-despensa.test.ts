// Pedidos de IA que se recogen después, categorías de la despensa y «Usar lo que tengo en casa».
// Con un proveedor de IA falso en este ordenador y datos temporales: no gasta nada y no toca datos/.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cabecerasEscritura } from './ayuda.ts';
import { reconocer } from '../src/ingredientes.ts';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATOS = mkdtempSync(path.join(tmpdir(), 'recetario-pedidos-'));
const PUERTO = 4362, PUERTO_IA = 4363;
const BORRADOR = readFileSync(path.join(RAIZ, 'pruebas/ia-simulada/crear.json'), 'utf8');
const en = (...p: string[]) => path.join(DATOS, ...p);
const json = (...p: string[]) => JSON.parse(readFileSync(en(...p), 'utf8'));
const pausa = (ms: number) => new Promise(r => setTimeout(r, ms));

let servidor: ChildProcess, ia: Server;
const pedidosIA: string[] = [];             // lo que recibió el modelo
let tarda = 0, estadoIA = 200;

const arrancar = async () => {
  servidor = spawn(process.execPath, ['src/servidor.ts'], {
    cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, RECETARIO_PUERTO: String(PUERTO), RECETARIO_DATOS: DATOS, LLM_PROVEEDOR: 'openai-compatible', LLM_BASE_URL: `http://127.0.0.1:${PUERTO_IA}`, LLM_API_KEY: 'prueba', LLM_MODELO: 'falso' },
  });
  await new Promise<void>(ok => servidor.stdout!.on('data', d => { if (String(d).includes('escuchando')) ok(); }));
  await pausa(200);
};

before(async () => {
  // Una despensa de antes de las categorías nuevas.
  mkdirSync(DATOS, { recursive: true });
  const p = (nombre: string, categoria: string, estado = 'acabo') => ({ id: nombre.toLowerCase().replace(/\W+/g, '-'), nombre, categoria, estado });
  writeFileSync(en('despensa.json'), JSON.stringify({
    categorias: ['Frescos', 'Nevera', 'Congelador', 'Despensa seca', 'Especias y condimentos', 'Otros'],
    productos: [p('Harina de arroz', 'Otros', 'tengo'), p('Chía', 'Despensa seca'), p('Chocolate negro', 'Despensa seca'), p('Crema de almendra', 'Despensa seca'), p('Aceite de oliva', 'Despensa seca', 'siempre'), p('Avena', 'Congelador')],
  }));
  writeFileSync(en('compra.json'), JSON.stringify({ items: [{ id: 'a1', nombre: 'Harina de almendra', categoria: 'Despensa seca', para: [], tachado: false }] }));
  ia = createServer((req, res) => {
    let cuerpo = '';
    req.on('data', d => { cuerpo += d; });
    req.on('end', () => {
      pedidosIA.push(JSON.parse(cuerpo).messages[1].content[0].text);
      setTimeout(() => { res.writeHead(estadoIA, { 'content-type': 'application/json' }); res.end(JSON.stringify({ model: 'falso', choices: [{ message: { content: BORRADOR } }] })); }, tarda);
    });
  }).listen(PUERTO_IA, '127.0.0.1');
  await arrancar();
});
after(() => { servidor.kill(); ia.close(); rmSync(DATOS, { recursive: true, force: true }); });

const api = async (metodo: string, ruta: string, cuerpo?: unknown, cabeceras: Record<string, string> = {}) => {
  const r = await fetch(`http://127.0.0.1:${PUERTO}${ruta}`, {
    method: metodo, headers: { 'content-type': 'application/json', ...(metodo === 'GET' ? {} : await cabecerasEscritura(PUERTO)), ...cabeceras }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { status: r.status, datos: await r.json().catch(() => null) };
};
const numero = (n: number) => n.toString(16).padStart(24, '0');
const recoger = async (tid: string) => {
  for (let i = 0; i < 100; i++) {
    const r = await api('GET', `/api/ia/trabajo/${tid}`);
    if (r.datos?.estado === 'listo') return r.datos;
    await pausa(50);
  }
  throw new Error('no terminó');
};

test('al arrancar reparte la despensa en las categorías nuevas y guarda cómo estaba', () => {
  const d = json('despensa.json');
  const cat = (n: string) => d.productos.find((p: { nombre: string }) => p.nombre === n).categoria;
  assert.equal(cat('Harina de arroz'), 'Harinas y almidones');
  assert.equal(cat('Chía'), 'Cereales y semillas');
  assert.equal(cat('Chocolate negro'), 'Endulzantes y chocolate');
  assert.equal(cat('Crema de almendra'), 'Despensa seca');
  assert.equal(cat('Aceite de oliva'), 'Despensa seca');
  assert.equal(cat('Avena'), 'Congelador'); // la puso ahí: no se toca
  assert.equal(d.productos.find((p: { nombre: string }) => p.nombre === 'Aceite de oliva').estado, 'siempre');
  assert.equal(json('compra.json').items[0].categoria, 'Harinas y almidones');
  const antes = readdirSync(en('copias')).find(f => f.startsWith('antes-categorias-'))!;
  assert.equal(json('copias', antes, 'despensa.json').productos[0].categoria, 'Otros');
});

test('un producto nuevo cae en su categoría, o en la que se elija', async () => {
  const cat = async (nombre: string, categoria?: string) => (await api('POST', '/api/despensa/productos', { nombre, categoria })).datos.productos.find((p: { nombre: string }) => p.nombre === nombre).categoria;
  assert.equal(await cat('Fécula de patata'), 'Harinas y almidones');
  assert.equal(await cat('Quinoa'), 'Cereales y semillas');
  assert.equal(await cat('Stevia'), 'Endulzantes y chocolate');
  assert.equal(await cat('Yogur sin azúcar'), 'Otros');
  assert.equal(await cat('Arroz inflado', 'Despensa seca'), 'Despensa seca');
});

test('el aguacate y el agua de coco no se toman por agua', () => {
  for (const nombre of ['Agua', 'Agua tibia', '1 taza de agua']) assert.deepEqual([reconocer(nombre).producto, reconocer(nombre).alimento], [null, 'cero'], nombre);
  for (const nombre of ['Aguacate', 'Aceite de aguacate', 'Agua de coco']) assert.deepEqual([reconocer(nombre).producto, reconocer(nombre).alimento], [nombre, null], nombre);
});

test('un pedido con número se contesta al momento y se recoge después, una sola vez hecho', async () => {
  tarda = 400; pedidosIA.length = 0;
  const cuerpo = { idea: 'algo salado para hoy', usar_casa: true };
  const t0 = Date.now();
  const r = await api('POST', '/api/ia/crear', cuerpo, { 'X-Trabajo': numero(1) });
  assert.equal(r.status, 202);
  assert.ok(Date.now() - t0 < 350);
  assert.equal((await api('GET', `/api/ia/trabajo/${numero(1)}`)).datos.estado, 'en_marcha');
  assert.equal((await api('POST', '/api/ia/crear', cuerpo, { 'X-Trabajo': numero(1) })).status, 202);
  const fin = await recoger(numero(1));
  assert.equal(fin.status, 200);
  assert.ok(fin.datos.borrador.nombre);
  assert.equal((await recoger(numero(1))).datos.borrador.nombre, fin.datos.borrador.nombre); // sigue ahí
  assert.equal(pedidosIA.length, 1);
  tarda = 0;
});

test('«Usar lo que tengo en casa» manda la despensa; apagado, no', () => {
  const con = pedidosIA[0];
  assert.match(con, /lo que hay en mi despensa/);
  assert.match(con, /Harina de arroz \(tengo\)/);
  assert.match(con, /Aceite de oliva \(siempre\)/);
  assert.doesNotMatch(con, /Chocolate negro \(/); // se acabó
  assert.match(con, /Necesitas comprar/);
});

test('sin ese interruptor no va la despensa, y sin número contesta como antes', async () => {
  pedidosIA.length = 0;
  const r = await api('POST', '/api/ia/crear', { idea: 'algo dulce', usar_casa: false });
  assert.equal(r.status, 200);
  assert.ok(r.datos.borrador);
  assert.doesNotMatch(pedidosIA[0], /lo que hay en mi despensa/);
});

test('los fallos también se recogen: la IA, los datos mal puestos y un número que no está', async () => {
  estadoIA = 500;
  await api('POST', '/api/ia/crear', { idea: 'x' }, { 'X-Trabajo': numero(2) });
  const caida = await recoger(numero(2));
  assert.equal(caida.status, 503);
  assert.match(caida.datos.error, /500/);
  estadoIA = 200;
  await api('POST', '/api/ia/capturas', { ids: [] }, { 'X-Trabajo': numero(3) });
  const mal = await recoger(numero(3));
  assert.equal(mal.status, 400);
  assert.match(mal.datos.error, /captura/);
  assert.equal((await api('GET', `/api/ia/trabajo/${numero(99)}`)).status, 404);
  assert.equal((await api('POST', '/api/ia/crear', {}, { 'X-Trabajo': '../fuera' })).status, 400);
});

test('el chat también sigue aunque no se espere la respuesta', async () => {
  const rec = await api('POST', '/api/recetas', { nombre: 'Prueba de pedidos', categoria: 'Platos' });
  await api('POST', `/api/chat/${rec.datos.id}`, { mensaje: 'Hola' }, { 'X-Trabajo': numero(4) });
  const fin = await recoger(numero(4)); // el proveedor falso contesta otra forma: falla, pero queda recogido
  assert.equal(fin.estado, 'listo');
});

test('si la app se reinicia a medias, el pedido lo dice; y al reiniciar no repite las categorías', async () => {
  tarda = 3000;
  await api('POST', '/api/ia/crear', { idea: 'lento' }, { 'X-Trabajo': numero(5) });
  await pausa(200);
  servidor.kill(); await pausa(300);
  tarda = 0;
  const antes = readdirSync(en('copias'));
  await arrancar();
  const r = await api('GET', `/api/ia/trabajo/${numero(5)}`);
  assert.equal(r.datos.status, 503);
  assert.match(r.datos.datos.error, /reinició/);
  assert.deepEqual(readdirSync(en('copias')), antes);
  assert.ok(!existsSync(en('.bloqueo')));
});
