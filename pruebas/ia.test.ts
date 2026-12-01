// Pruebas de la fase 4 con el proveedor simulado: no gastan nada de tu plan de Claude.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cabecerasEscritura } from './ayuda.ts';
import { revisar, problemaReglas, avisoReglas } from '../src/reglas.ts';
// @ts-ignore: módulo JavaScript compartido con el navegador
import { recetaFinal } from '../public/js/sugerencias.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATOS = mkdtempSync(path.join(tmpdir(), 'recetario-ia-'));
const PUERTO = 4355;
let servidor: ChildProcess;

before(async () => {
  servidor = spawn(process.execPath, ['src/servidor.ts'], {
    cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, RECETARIO_PUERTO: String(PUERTO), RECETARIO_DATOS: DATOS, LLM_PROVEEDOR: 'simulado' },
  });
  await new Promise<void>(ok => servidor.stdout!.on('data', d => { if (String(d).includes('escuchando')) ok(); }));
  await new Promise(r => setTimeout(r, 200));
});
after(() => { servidor.kill(); rmSync(DATOS, { recursive: true, force: true }); });

const api = async (metodo: string, ruta: string, cuerpo?: unknown) => {
  const r = await fetch(`http://127.0.0.1:${PUERTO}${ruta}`, {
    method: metodo, headers: { 'content-type': 'application/json', ...(metodo === 'GET' ? {} : await cabecerasEscritura(PUERTO)) }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { status: r.status, datos: await r.json().catch(() => null) };
};

test('reglas de config/reglas.json: prohibidos y avisos', () => {
  const r = revisar([{ nombre: '200 g de pollo' }, { nombre: 'Harina de trigo' }, { nombre: 'Harina de trigo sarraceno' }, { nombre: 'Pan sin gluten' }, { nombre: 'Almendras' }, { nombre: 'Nuez moscada' }, { nombre: 'Caldo vegetal' }]);
  assert.deepEqual(r.prohibidos.map(x => x.regla), ['vegetariano', 'gluten']);
  assert.deepEqual(r.avisar.map(x => x.nombre), ['almendras']);
  assert.match(problemaReglas([{ nombre: 'Gambas' }])!, /gambas/);
  assert.equal(problemaReglas([{ nombre: 'Linaza molida' }]), null);
  assert.match(avisoReglas([{ nombre: 'Nueces' }])!, /^Ojo, lleva frutos secos/);
  assert.equal(avisoReglas([{ nombre: 'Nuez moscada' }]), null);
});

test('crear con Claude: borrador con producto de despensa y aviso de las reglas', async () => {
  const r = await api('POST', '/api/ia/crear', { categoria: 'Dulces y postres', momento: 'Snack', raciones: 6, tiempo_max: 30, ingredientes: ['Avena'] });
  assert.equal(r.status, 200);
  const b = r.datos.borrador;
  assert.equal(b.origen, 'Creada con Claude');
  assert.equal(b.estado, 'Por probar');
  assert.equal(b.ingredientes[0].producto, 'Avena');
  assert.match(b.avisos[0], /^Ojo, lleva frutos secos/);
  assert.equal(b.pasos[0].texto, 'Machaca la banana con la almendra.');
});

test('guardar el borrador; si rompe una regla no se deja', async () => {
  const c = await api('POST', '/api/ia/crear', { categoria: 'Dulces y postres', raciones: 6 });
  const g = await api('POST', '/api/recetas', { ...c.datos.borrador });
  assert.equal(g.status, 201);
  assert.equal(g.datos.origen, 'Creada con Claude');
  assert.equal(g.datos.estado, 'Por probar');
  const malo = { ...c.datos.borrador, nombre: 'Con pollo', ingredientes: [...c.datos.borrador.ingredientes, { nombre: 'Pollo', gramos: 50 }] };
  const h = await api('POST', '/api/recetas', malo);
  assert.equal(h.status, 400);
  assert.match(h.datos.error, /pollo/i);
});

test('hablar con la receta: guarda la conversación con la propuesta', async () => {
  const r = await api('POST', '/api/chat/bocados-de-avena-y-cacao', { mensaje: 'Llevo 90 s y no cuaja', escala: 0.5, paso: 3 });
  assert.equal(r.status, 200);
  assert.equal(r.datos.mensajes.length, 2);
  const chef = r.datos.mensajes[1];
  assert.equal(chef.rol, 'chef');
  assert.equal(chef.propuesta.cambios.length, 2);
  assert.equal(chef.propuesta.pasos[0].texto, 'Bate el yogur.');
  const g = await api('GET', '/api/chat/bocados-de-avena-y-cacao');
  assert.equal(g.datos.mensajes.length, 2);
  const b = await api('DELETE', '/api/chat/bocados-de-avena-y-cacao');
  assert.equal(b.datos.mensajes.length, 0);
});

test('sugerencias: piden antes «Cómo me salió»', async () => {
  const sin = await api('POST', '/api/ia/sugerencias/bocados-de-avena-y-cacao');
  assert.equal(sin.status, 400);
  await api('POST', '/api/hechas', { receta: 'bocados-de-avena-y-cacao', estrellas: 3, chips: ['Poco dulce'], salio: 'Le faltó dulzor' });
  const con = await api('POST', '/api/ia/sugerencias/bocados-de-avena-y-cacao');
  assert.equal(con.status, 200);
  assert.equal(con.datos.propuesta.titulo, 'Vuelven los 4 dátiles');
});

const subirCaptura = async () => {
  const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
  const s = await fetch(`http://127.0.0.1:${PUERTO}/api/capturas`, { method: 'POST', headers: { ...(await cabecerasEscritura(PUERTO)), 'content-type': 'image/jpeg' }, body: jpeg });
  assert.equal(s.status, 201);
  return (await s.json()).id as string;
};

test('desde capturas: la receta llega copiada tal cual, con sus cantidades, y las sugerencias aparte', async () => {
  const id = await subirCaptura();
  const r = await api('POST', '/api/ia/capturas', { ids: [id], origen: 'mi nutricionista' });
  assert.equal(r.status, 200);
  const { receta, sugerencias, no_visible } = r.datos;
  assert.equal(receta.origen, 'Desde capturas');
  assert.deepEqual(receta.ingredientes.map((i: any) => [i.nombre, i.gramos, i.ml, i.medida]), [
    ['Copos de avena', 23, false, null], ['Bebida de coco', 100, true, null], ['Pan rallado', null, false, '2 cdas'], ['Sal', null, false, null],
  ]);
  assert.deepEqual(receta.pasos.map((p: any) => p.texto), ['Mezcla todo.', 'Forma bolitas y enfría.']);
  assert.equal(receta.raciones, null);
  assert.deepEqual(no_visible, ['cantidad de sal']);
  assert.ok(receta.avisos.some((a: string) => /pan rallado/i.test(a)));
  // Fuera la que mete jamón y la que quita algo que no está.
  assert.deepEqual(sugerencias.map((x: any) => x.que), ['Crema', 'Linaza molida', 'Sal']);
});

test('desde capturas: con gluten no se guarda; al aceptar su cambio sí, y las capturas quedan como fuente', async () => {
  const id = await subirCaptura();
  const r = await api('POST', '/api/ia/capturas', { ids: [id], origen: '@alguien en TikTok' });
  const base = { capturas: r.datos.ids, fuente_origen: r.datos.origen };
  const mala = await api('POST', '/api/recetas', { ...recetaFinal(r.datos, []), ...base });
  assert.equal(mala.status, 400);
  const g = await api('POST', '/api/recetas', { ...recetaFinal(r.datos, [0]), ...base });
  assert.equal(g.status, 201);
  assert.deepEqual(g.datos.ingredientes.map((i: any) => i.nombre), ['Copos de avena', 'Bebida de coco', 'Harina de almendra', 'Sal']);
  assert.equal(g.datos.ingredientes[0].gramos, 23);
  assert.equal(g.datos.ingredientes[1].ml, true);
  assert.ok(!g.datos.avisos.some((a: string) => /pan rallado/i.test(a)));
  assert.equal(g.datos.fotos.length, 1);
  assert.equal(g.datos.fotos[0].fuente, true);
  assert.equal(g.datos.fotos[0].portada, false);
  assert.equal(g.datos.fuente.origen, '@alguien en TikTok');
  const falta = await api('POST', '/api/ia/capturas', { ids: ['000000000000.jpg'] });
  assert.equal(falta.status, 400);
});

test('cada llamada se apunta en consumo-ia.jsonl, sin contenido', async () => {
  const lineas = readFileSync(path.join(DATOS, 'consumo-ia.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.ok(lineas.length >= 5);
  assert.deepEqual(Object.keys(lineas[0]).sort(), ['app', 'dia', 'fecha', 'modelo', 'ms', 'ok', 'proveedor', 'tarea', 'tokens_entrada', 'tokens_salida']);
  const e = await api('GET', '/api/ia/estado');
  assert.equal(e.datos.usadas, lineas.length);
  assert.equal(e.datos.limite, 60);
});

test('crear con Claude: solo el texto libre, sin categoría ni raciones, y sin adaptar', async () => {
  const r = await api('POST', '/api/ia/crear', { idea: 'Quiero unos bocados de avena con leche, 6 raciones. Ingredientes: 1 taza de avena, 1 banana.', adaptar: false, categoria: null, raciones: null, momento: null, tiempo_max: null });
  assert.equal(r.status, 200);
  assert.equal(r.datos.borrador.origen, 'Creada con Claude');
  const mala = await api('POST', '/api/ia/crear', { idea: 'x'.repeat(4001) });
  assert.equal(mala.status, 400);
});
