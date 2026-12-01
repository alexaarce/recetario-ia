// La receta que viene de fotos es la suya: nada cambia sin su «Sí». Y la barra de botones no flota en el móvil.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-ignore: módulo JavaScript compartido con el navegador
import { recetaFinal, sugerenciaValida } from '../public/js/sugerencias.js';
// @ts-ignore: módulo JavaScript compartido con el navegador
import { escalarIngrediente } from '../public/js/escalar.js';

const ing = (nombre: string, gramos: number | null = null) => ({ nombre, gramos, medida: null, opcional: false, grupo: null });
const borrador = () => ({
  receta: { nombre: 'R', ingredientes: [ing('Avena', 23), ing('Plátano')], pasos: [{ texto: 'Mezcla.' }], avisos: ['Ojo, lleva frutos secos (almendra).', 'Otro aviso.'], por_que: [], notas: [] },
  sugerencias: [
    { tipo: 'cambia', que: 'Fruta', porque: 'x', ingrediente: 'platano', nuevo: ing('Fresas', 80), nota: null },
    { tipo: 'pone', que: 'Canela', porque: 'y', ingrediente: null, nuevo: ing('Canela', 2), nota: 'Añádela al final.' },
    { tipo: 'quita', que: 'Avena', porque: 'z', ingrediente: 'Avena', nuevo: null, nota: null },
  ],
});

test('sin ningún «Sí», la receta queda como estaba', () => {
  const b = borrador();
  const r = recetaFinal(b, []);
  assert.deepEqual(r.ingredientes, b.receta.ingredientes);
  assert.deepEqual(r.pasos, b.receta.pasos);
  assert.deepEqual(r.notas, []);
  assert.deepEqual(r.por_que, []);
});

test('solo cambia lo aceptado, sin tocar el original ni los pasos', () => {
  const b = borrador();
  const r = recetaFinal(b, [0, 1]);
  assert.deepEqual(r.ingredientes.map((i: any) => i.nombre), ['Avena', 'Fresas', 'Canela']);
  assert.deepEqual(r.pasos, b.receta.pasos);
  assert.deepEqual(r.notas, ['Añádela al final.']);
  assert.equal(r.por_que.length, 2);
  assert.equal(b.receta.ingredientes[1].nombre, 'Plátano');
  assert.deepEqual(r.avisos, ['Otro aviso.']); // el de las reglas lo vuelve a calcular el ordenador al guardar
  assert.deepEqual(recetaFinal(b, [2]).ingredientes.map((i: any) => i.nombre), ['Plátano']);
});

test('una sugerencia que no se puede aplicar no vale', () => {
  const ings = borrador().receta.ingredientes;
  assert.equal(sugerenciaValida({ tipo: 'quita', ingrediente: 'Miel', nuevo: null, nota: null }, ings), false);
  assert.equal(sugerenciaValida({ tipo: 'pone', ingrediente: null, nuevo: null, nota: null }, ings), false);
  assert.equal(sugerenciaValida({ tipo: 'cambia', ingrediente: null, nuevo: null, nota: 'Al horno.' }, ings), true);
});

test('a su tamaño los gramos salen tal cual; al escalar se redondean', () => {
  assert.equal(escalarIngrediente({ gramos: 23 }, 1).gramos, '23 g');
  assert.equal(escalarIngrediente({ gramos: 23 }, 2).gramos, '45 g');
});

test('en el móvil, las pantallas sin barra inferior llevan los botones al final, no flotando', () => {
  const css = readFileSync(new URL('../public/app.css', import.meta.url), 'utf8');
  const corte = css.lastIndexOf('@media (min-width: 900px)');
  assert.match(css.slice(0, corte), /\.sin-barra \.fija \{[^}]*position: static/);
  assert.match(css.slice(corte), /\.sin-barra \.fija \{[^}]*position: sticky/);
});
