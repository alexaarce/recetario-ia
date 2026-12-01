import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore: módulo JavaScript del navegador
import { cocinaTexto, medidaEscalada, gramosTexto, avisosEscala } from '../public/js/escalar.js';
// @ts-ignore
import { estimar, gramosDe } from '../public/js/nutricion.js';

test('media de 1/3 de taza son 2 cdas + 2 cdtas (estrategia 5.8)', () => {
  assert.equal(medidaEscalada('1/3 taza', 0.5), '2 cdas + 2 cdtas');
});

test('medidas de cocina', () => {
  assert.equal(medidaEscalada('1 taza', 0.5), '1/2 taza');
  assert.equal(medidaEscalada('1/2 taza', 2), '1 taza');
  assert.equal(medidaEscalada('1/2 cdta', 0.5), '1/4 cdta');
  assert.equal(medidaEscalada('1,5 cdas', 2), '3 cdas');
  assert.equal(medidaEscalada('3 cdas', 0.5), '1 cda + 1 1/2 cdtas');
  assert.equal(medidaEscalada('1 cda', 1), '1 cda');
  assert.equal(cocinaTexto(60), '1 1/4 tazas');
});

test('unidades y lo que no escala', () => {
  assert.equal(medidaEscalada('unos 4', 0.5), 'unos 2');
  assert.equal(medidaEscalada('1', 0.5), '½');
  assert.equal(medidaEscalada('1 mediana', 0.5), '½ mediana');
  assert.equal(medidaEscalada('3', 0.5), '1 ½');
  assert.equal(medidaEscalada('1 pizca', 0.5), '1 pizca');
});

test('gramos redondeados', () => {
  assert.equal(gramosTexto(112.5), '115 g');
  assert.equal(gramosTexto(7), '7 g');
  assert.equal(gramosTexto(47.5, true), '~50 g');
  assert.equal(gramosTexto(30, false, true), '30 ml');
});

test('avisos al escalar los brownies a la mitad', () => {
  const receta = { coccion_min: 25, ingredientes: [{ nombre: 'Sal', medida: '1 pizca' }], pasos: [{ texto: 'Vierte en un molde plano' }] };
  const a = avisosEscala(receta, 0.5);
  assert.equal(a.length, 3);
  assert.match(a.join(' '), /uno más pequeño/);
  assert.match(a.join(' '), /desde el minuto 18/);
  assert.match(avisosEscala({ coccion_min: 1.5, ingredientes: [], pasos: [] }, 0.5).join(' '), /desde los 65 s/);
  assert.deepEqual(avisosEscala(receta, 1), []);
});

test('estimación: suma por ración y avisa de lo que falta', () => {
  const tabla = { alimentos: {
    a: { proteina: 10, azucar: 5, g_por: { cda: 10 } },
    b: { proteina: null, azucar: null, g_por: {} },
  } };
  const receta = { raciones: 2, ingredientes: [
    { nombre: 'Uno', gramos: 100, alimento: 'a' },
    { nombre: 'Dos', medida: '2 cdas', alimento: 'a' },
    { nombre: 'Tres', gramos: 50, alimento: 'b' },
    { nombre: 'Opcional', gramos: 999, alimento: 'a', opcional: true },
  ] };
  const r = estimar(receta, tabla);
  assert.equal(r.proteina, 6);
  assert.equal(r.azucar, 3);
  assert.deepEqual(r.faltan, ['Tres']);
  assert.ok(Math.abs(gramosDe({ medida: '1 cdta' }, tabla.alimentos.a) - 10 / 3) < 1e-9);
});

test('la etiqueta propia manda sobre la tabla', () => {
  const tabla = { alimentos: { c: { proteina: 10, azucar: 4, g_por: {} } } };
  const receta = { raciones: 1, ingredientes: [{ nombre: 'Queso cottage', producto: 'Queso cottage', gramos: 100, alimento: 'c' }] };
  const r = estimar(receta, tabla, { 'Queso cottage': { proteina: 12, azucar: 3 } });
  assert.equal(r.proteina, 12);
  assert.equal(r.usaEtiqueta, true);
});
