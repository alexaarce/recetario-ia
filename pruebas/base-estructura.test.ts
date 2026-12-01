// Fase B: la estructura de la base. Todo en una carpeta temporal.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { abrirBase, CARPETA_MIGRACIONES } from '../src/base/migraciones.ts';

const TMP = mkdtempSync(path.join(tmpdir(), 'recetario-base-'));
after(() => rmSync(TMP, { recursive: true, force: true }));

const NEGOCIO = ['recetas', 'productos', 'receta_ingredientes', 'receta_pasos', 'receta_versiones', 'receta_fotos', 'plan_comidas', 'compras', 'cocinadas', 'favoritas', 'chat_mensajes', 'ejecuciones_ia'];
const FIJOS = ['id', 'creado_en', 'creado_por', 'actualizado_en', 'actualizado_por', 'borrado_en', 'procedencia', 'procedencia_ref'];
const FIJA = "'2026-11-28T10:00:00Z', 'local', '2026-11-28T10:00:00Z', 'local'";

test('están todas las tablas y las de negocio llevan los campos fijos', () => {
  const db = abrirBase(path.join(TMP, 'a.db'));
  const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(f => String(f.name)).sort();
  assert.deepEqual(tablas, [...NEGOCIO, 'cambios', 'ids_usados', 'migraciones'].sort());
  for (const t of NEGOCIO) {
    const columnas = db.prepare(`PRAGMA table_info(${t})`).all().map(f => String(f.name));
    for (const c of FIJOS) assert.ok(columnas.includes(c), `${t} sin ${c}`);
  }
  assert.deepEqual(db.prepare('PRAGMA table_info(cambios)').all().map(f => f.name), ['id', 'tabla', 'fila_id', 'campo', 'antes', 'despues', 'en', 'por']);
  db.close();
});

test('rechaza fechas sin el formato común, enlaces rotos y dos comidas en el mismo hueco', () => {
  const db = abrirBase(path.join(TMP, 'b.db'));
  const comida = (id: string, borrada = 'NULL') => `INSERT INTO plan_comidas (id, fecha, momento, receta_id, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia) VALUES ('${id}', '2026-11-28', 'Cena', 'x', ${FIJA}, ${borrada}, 'manual')`;
  db.exec(comida('1'));
  assert.throws(() => db.exec(comida('2')), /UNIQUE/);
  db.exec(comida('3', "'2026-11-28T11:00:00Z'")); // una borrada no ocupa el hueco
  assert.throws(() => db.exec(comida('4').replace("'2026-11-28T10:00:00Z'", "'2026-11-28T10:00:00.123Z'")), /CHECK/);
  assert.throws(() => db.exec(`INSERT INTO receta_pasos (id, receta_id, orden, texto, creado_en, creado_por, actualizado_en, actualizado_por, procedencia) VALUES ('p', 'no-existe', 1, 'x', ${FIJA}, 'manual')`), /FOREIGN KEY/);
  db.close();
});

test('abrir otra vez no repite nada; una migración nueva guarda copia antes y una mala no deja rastro', () => {
  const carpeta = path.join(TMP, 'migraciones'), base = path.join(TMP, 'c', 'recetario.db');
  mkdirSync(carpeta);
  copyFileSync(path.join(CARPETA_MIGRACIONES, '001_inicial.sql'), path.join(carpeta, '001_inicial.sql'));
  abrirBase(base, carpeta).close();
  abrirBase(base, carpeta).close();
  assert.ok(!readdirSync(path.dirname(base)).includes('copias'));
  writeFileSync(path.join(carpeta, '002_prueba.sql'), 'CREATE TABLE prueba (id TEXT) STRICT;');
  abrirBase(base, carpeta).close();
  assert.equal(readdirSync(path.join(path.dirname(base), 'copias')).length, 1);
  writeFileSync(path.join(carpeta, '003_mala.sql'), 'CREATE TABLE otra (id TEXT) STRICT; ESTO NO ES SQL;');
  assert.throws(() => abrirBase(base, carpeta), /003_mala/);
  rmSync(path.join(carpeta, '003_mala.sql'));
  const db = abrirBase(base, carpeta);
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name = 'otra'").get()!.n, 0);
  assert.equal(db.prepare('SELECT count(*) n FROM migraciones').get()!.n, 2);
  db.close();
});
