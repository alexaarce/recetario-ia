// Pruebas de la fase 3: «Encaja» con las pautas de pautas y el archivo de raciones. Con datos temporales.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cabecerasEscritura } from './ayuda.ts';
import { contiene, evaluar, linea, peor } from '../public/js/pautas.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const textos = JSON.parse(readFileSync(path.join(RAIZ, 'config/textos.json'), 'utf8'));
const t = (clave: string, v: Record<string, unknown> = {}) => {
  const [g, k] = clave.split('.');
  return String(textos[g][k]).replace(/\{(\w+)\}/g, (_, n) => String(v[n] ?? ''));
};

const PAUTAS = {
  app: 'pautas', version: 1, actualizado: '2026-11-11T10:00:00Z',
  objetivos: [
    { texto: 'Unos 30 g de proteína en el desayuno', momento: 'Desayuno', nutriente: 'proteina', min_g: 30, max_g: null },
    { texto: 'Beber 2 litros de agua', momento: null, nutriente: null, min_g: null, max_g: null },
  ],
  por_comida: { Desayuno: ['Desayuno con proteína'], Comida: [], Cena: [], Snack: [] },
  priorizar: ['Legumbres'],
  limitar: [{ texto: 'Queso, poco', palabras: ['cottage', 'yogur', 'queso'] }],
  restricciones: [
    { texto: 'Harinas refinadas', palabras: ['harina', 'trigo'], excepto: ['harina de almendra', 'trigo sarraceno'] },
    { texto: 'Hidratos en la cena', palabras: ['patata', 'arroz'], momento: 'Cena' },
  ],
  notas: [],
};
const conDuras = { ...PAUTAS, duras: [{ texto: 'Vegetariano', palabras: ['pollo'], excepto: ['sin pollo'] }] };
const r = (ingredientes: { nombre: string; opcional?: boolean }[], momento: string | null = 'Snack') => ({ momento, ingredientes });

test('las palabras se buscan enteras, con plural y sin tildes', () => {
  assert.ok(contiene('Harina de trigo', 'harina'));
  assert.ok(contiene('2 gambas', 'gamba'));
  assert.ok(contiene('Requesón', 'requeson'));
  assert.ok(!contiene('Manzana', 'pan'));
  assert.ok(!contiene('Panela', 'pan'));
});

test('restricción, excepción, momento y reglas duras', () => {
  assert.equal(evaluar(r([{ nombre: 'Harina de trigo' }]), conDuras).estado, 'no');
  assert.equal(evaluar(r([{ nombre: 'Harina de almendra' }, { nombre: 'Trigo sarraceno' }]), conDuras).estado, 'encaja');
  assert.equal(evaluar(r([{ nombre: 'Patata' }], 'Comida'), conDuras).estado, 'encaja');
  assert.equal(evaluar(r([{ nombre: 'Patata' }], 'Cena'), conDuras).estado, 'no');
  assert.equal(evaluar(r([{ nombre: 'Patata' }], 'Comida'), conDuras, { momento: 'Cena' }).estado, 'no', 'manda el momento del plan');
  assert.equal(evaluar(r([{ nombre: 'Pollo' }]), conDuras).estado, 'no');
  const azucar = { ...PAUTAS, restricciones: [{ texto: 'Azúcares', palabras: ['azúcar'] }] };
  assert.equal(evaluar(r([{ nombre: 'Cacao puro' }, { nombre: 'Bebida vegetal sin azucares' }]), azucar).estado, 'encaja', '«sin X» no cuenta');
  assert.equal(evaluar(r([{ nombre: 'Azúcar moreno' }]), azucar).estado, 'no');
  assert.equal(evaluar(r([{ nombre: 'Caldo sin pollo' }]), conDuras).estado, 'encaja');
});

test('limitar y opcionales dan «En parte», con su sugerencia', () => {
  const ev = evaluar(r([{ nombre: 'Queso cottage' }]), conDuras);
  assert.equal(ev.estado, 'parte');
  assert.match(linea(ev, t), /Queso cottage: tus pautas lo limitan/);
  const op = evaluar(r([{ nombre: 'Avena' }, { nombre: 'Yogur griego', opcional: true }]), conDuras);
  assert.equal(op.estado, 'parte');
  assert.match(linea(op, t), /es opcional/);
});

test('objetivo de proteína: cuántas raciones, o qué sumar', () => {
  const des = r([{ nombre: 'Avena' }], 'Desayuno');
  const dos = evaluar(des, conDuras, { estimacion: { proteina: 14, azucar: 3, faltan: [] } });
  assert.equal(dos.estado, 'parte');
  assert.match(linea(dos, t), /2 raciones se acercan a 30 g de proteína/);
  const poco = evaluar(des, conDuras, { estimacion: { proteina: 5, azucar: 3, faltan: [] } });
  assert.match(linea(poco, t), /Súmale proteína/);
  const bien = evaluar(des, conDuras, { estimacion: { proteina: 28, azucar: 3, faltan: [] } });
  assert.equal(bien.estado, 'encaja');
  assert.match(linea(bien, t), /dentro de tu pauta/);
  const incompleta = evaluar(des, conDuras, { estimacion: { proteina: 5, azucar: 3, faltan: ['Proteína en polvo'] } });
  assert.equal(incompleta.estado, 'encaja', 'con estimación incompleta no se dice que falta proteína');
  assert.equal(peor(['encaja', 'parte', 'encaja']), 'parte');
  assert.equal(peor(['parte', 'no']), 'no');
});

// ---- Con el servidor ----
const DATOS = mkdtempSync(path.join(tmpdir(), 'recetario-pautas-'));
const ARCHIVO_PAUTAS = path.join(DATOS, 'pautas-pautas.json');
const PUERTO = 4356;
let servidor: ChildProcess;

before(async () => {
  writeFileSync(ARCHIVO_PAUTAS, JSON.stringify(PAUTAS));
  servidor = spawn(process.execPath, ['src/servidor.ts'], {
    cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, RECETARIO_PUERTO: String(PUERTO), RECETARIO_DATOS: DATOS, RECETARIO_PAUTAS: ARCHIVO_PAUTAS, LLM_PROVEEDOR: 'simulado' },
  });
  await new Promise<void>(ok => servidor.stdout!.on('data', d => { if (String(d).includes('escuchando')) ok(); }));
  await new Promise(res => setTimeout(res, 200));
});
after(() => { servidor.kill(); rmSync(DATOS, { recursive: true, force: true }); });

const api = async (metodo: string, ruta: string, cuerpo?: unknown) => {
  const res = await fetch(`http://127.0.0.1:${PUERTO}${ruta}`, {
    method: metodo, headers: { 'content-type': 'application/json', ...(metodo === 'GET' ? {} : await cabecerasEscritura(PUERTO)) }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { status: res.status, datos: await res.json().catch(() => null) };
};

test('las pautas se leen, se validan y avisan si el archivo está mal', async () => {
  const ok = await api('GET', '/api/pautas');
  assert.equal(ok.datos.estado, 'ok');
  assert.equal(ok.datos.pautas.restricciones.length, 2);
  assert.ok(ok.datos.pautas.duras.length >= 2, 'lleva las reglas duras del recetario');
  const inicio = await api('GET', '/api/inicio');
  assert.equal(inicio.datos.pautas.estado, 'ok');

  writeFileSync(ARCHIVO_PAUTAS, JSON.stringify({ ...PAUTAS, objetivos: [{ texto: 'x', min_g: 'mucho' }] }));
  const mal = await api('GET', '/api/pautas');
  assert.equal(mal.datos.estado, 'no_valido');
  assert.match(mal.datos.motivo, /objetivos/);
  writeFileSync(ARCHIVO_PAUTAS, '{ roto');
  assert.equal((await api('GET', '/api/pautas')).datos.estado, 'no_valido');
  rmSync(ARCHIVO_PAUTAS);
  assert.equal((await api('GET', '/api/pautas')).datos.estado, 'sin_archivo');
  writeFileSync(ARCHIVO_PAUTAS, JSON.stringify(PAUTAS));
});

test('raciones para pautas: planeada, cocinada y cancelada sin borrar', async () => {
  const c = await api('POST', '/api/recetas', {
    nombre: 'Gachas de prueba', momento: 'Desayuno', categoria: 'Desayunos', raciones: 2,
    ingredientes: [{ nombre: 'Copos de avena', gramos: 80 }, { nombre: 'Agua', gramos: 300 }],
    pasos: [{ texto: 'Cuece 5 min.' }],
  });
  assert.equal(c.status, 201);
  const hoy = new Date();
  const dia = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
  const archivo = path.join(DATOS, 'salida', 'raciones', `${dia}.json`);
  const leerSalida = () => JSON.parse(readFileSync(archivo, 'utf8'));

  await api('PUT', `/api/plan/${dia}/Desayuno`, { receta: 'gachas-de-prueba', escala: 1 });
  assert.ok(existsSync(archivo));
  let s = leerSalida();
  assert.equal(s.app, 'recetario');
  assert.equal(s.version, 1);
  assert.equal(s.fecha, dia);
  const rac = s.raciones[0];
  assert.equal(rac.id, `${dia}-desayuno-gachas-de-prueba`);
  assert.equal(rac.estado, 'planeada');
  assert.equal(rac.momento, 'Desayuno');
  assert.equal(rac.racion, '1 ración (1/2 de la receta)');
  assert.ok(rac.proteina_g > 4 && rac.proteina_g < 8, `proteína de una ración: ${rac.proteina_g}`);
  assert.equal(rac.ingredientes_sin_dato, 0);
  assert.match(rac.fuente, /tabla USDA/);

  await api('POST', '/api/hechas', { receta: 'gachas-de-prueba', estrellas: 4 });
  assert.equal(leerSalida().raciones[0].estado, 'cocinada');

  await api('DELETE', `/api/plan/${dia}/Desayuno`);
  s = leerSalida();
  assert.equal(s.raciones.length, 1);
  assert.equal(s.raciones[0].estado, 'cancelada');
  assert.equal(s.raciones[0].id, rac.id, 'el id no cambia');
});

test('«Cómo me salió» enviado más tarde desde la cola guarda el día en que cocinó', async () => {
  const ayer = new Date(Date.now() - 86_400_000).toISOString();
  const h = await api('POST', '/api/hechas', { receta: 'gachas-de-prueba', estrellas: 5, fecha: ayer });
  assert.equal(h.status, 201);
  assert.equal(h.datos.fecha, ayer);
  const futuro = new Date(Date.now() + 86_400_000).toISOString();
  const h2 = await api('POST', '/api/hechas', { receta: 'gachas-de-prueba', estrellas: 5, fecha: futuro });
  assert.ok(Date.parse(h2.datos.fecha) <= Date.now(), 'una fecha futura no vale: se usa ahora');
  const vieja = await api('POST', '/api/hechas', { receta: 'gachas-de-prueba', estrellas: 5, fecha: '2020-01-01T10:00:00Z' });
  assert.ok(vieja.datos.fecha > '2026', 'más de 30 días atrás no vale');
});
