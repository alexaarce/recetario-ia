// Fase B: la estructura de la base. Todo en una carpeta temporal.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { abrirBase, CARPETA_MIGRACIONES } from '../src/base/migraciones.ts';
import { ES_UUID, uuidDe } from '../src/base/uuids.ts';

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
  const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  db.exec(comida(u(1)));
  assert.throws(() => db.exec(comida(u(2))), /UNIQUE/);
  db.exec(comida(u(3), "'2026-11-28T11:00:00Z'")); // una borrada no ocupa el hueco
  assert.throws(() => db.exec(comida(u(4)).replace("'2026-11-28T10:00:00Z'", "'2026-11-28T10:00:00.123Z'")), /CHECK/);
  assert.throws(() => db.exec(comida('5', "'2026-11-28T11:00:00Z'")), /CHECK/, 'el id tiene que ser un UUID');
  assert.throws(() => db.exec(`INSERT INTO receta_pasos (id, receta_id, orden, texto, creado_en, creado_por, actualizado_en, actualizado_por, procedencia) VALUES ('${u(6)}', 'no-existe', 1, 'x', ${FIJA}, 'manual')`), /FOREIGN KEY/);
  assert.throws(() => db.exec(`INSERT INTO cocinadas (id, usuario, receta_id, fecha, creado_en, creado_por, actualizado_en, actualizado_por, procedencia) VALUES ('${u(7)}', 'local', '${u(8)}', '2026-11-28 10:00', ${FIJA}, 'manual')`), /CHECK/, 'fecha de evento en UTC');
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

test('la migración 002 pasa una base antigua a UUID y fechas UTC sin perder referencias', () => {
  const carpeta = path.join(TMP, 'solo-001'), base = path.join(TMP, 'd', 'recetario.db');
  mkdirSync(carpeta);
  copyFileSync(path.join(CARPETA_MIGRACIONES, '001_inicial.sql'), path.join(carpeta, '001_inicial.sql'));
  const vieja = abrirBase(base, carpeta);
  const fijos = "'2026-11-28T10:00:00Z', 'local', '2026-11-28T10:00:00Z', 'local', NULL, 'manual'";
  vieja.exec(`
    INSERT INTO recetas (id, usuario, nombre, version, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia) VALUES ('bowl', 'local', 'Bowl', 1, ${fijos});
    INSERT INTO productos (id, nombre, categoria, estado, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia) VALUES ('sal', 'Sal', 'Otros', 'tengo', ${fijos});
    INSERT INTO receta_ingredientes (id, receta_id, orden, nombre, producto_id, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia) VALUES ('i1', 'bowl', 1, 'Sal', 'sal', ${fijos});
    INSERT INTO receta_versiones (id, receta_id, version, fecha, receta, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia) VALUES ('v1', 'bowl', 1, '2026-11-20T08:15:30.456Z', '{}', ${fijos});
    INSERT INTO plan_comidas (id, fecha, momento, receta_id, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia) VALUES ('p1', '2026-11-28', 'Cena', 'bowl', ${fijos});
    INSERT INTO compras (id, orden, nombre, categoria, producto_id, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia) VALUES ('a1b2c3d4e5f6', 1, 'Sal', 'Otros', 'sal', ${fijos});
    INSERT INTO cocinadas (id, usuario, receta_id, fecha, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia) VALUES ('0f0f0f0f0f0f', 'local', 'bowl', '2026-11-21T19:00:00.000Z', ${fijos});
  `);
  vieja.close();
  // Los ids de las filas hijas no eran UUID en esta base de prueba: se fuerzan para ver solo lo que cambia la 002.
  const arreglar = new DatabaseSync(base);
  for (const [t, id, n] of [['receta_ingredientes', 'i1', 1], ['receta_versiones', 'v1', 2], ['plan_comidas', 'p1', 3]] as const) {
    arreglar.exec(`UPDATE ${t} SET id = '00000000-0000-4000-8000-00000000000${n}' WHERE id = '${id}'`);
  }
  arreglar.close();

  copyFileSync(path.join(CARPETA_MIGRACIONES, '002_uuid_y_fechas_utc.sql'), path.join(carpeta, '002_uuid_y_fechas_utc.sql'));
  const db = abrirBase(base, carpeta);
  const uno = (sql: string) => db.prepare(sql).get() as Record<string, unknown>;
  const rid = uuidDe('recetas', 'bowl'), pid = uuidDe('productos', 'sal');
  assert.deepEqual({ ...uno('SELECT id, slug FROM recetas') }, { id: rid, slug: 'bowl' });
  assert.deepEqual({ ...uno('SELECT id, slug FROM productos') }, { id: pid, slug: 'sal' });
  assert.deepEqual({ ...uno('SELECT receta_id, producto_id FROM receta_ingredientes') }, { receta_id: rid, producto_id: pid });
  assert.equal(uno('SELECT fecha FROM receta_versiones').fecha, '2026-11-20T08:15:30Z');
  assert.equal(uno('SELECT receta_id FROM plan_comidas').receta_id, rid);
  assert.deepEqual({ ...uno('SELECT id, producto_id FROM compras') }, { id: uuidDe('compras', 'a1b2c3d4e5f6'), producto_id: pid });
  assert.deepEqual({ ...uno('SELECT id, receta_id, fecha FROM cocinadas') }, { id: uuidDe('cocinadas', '0f0f0f0f0f0f'), receta_id: rid, fecha: '2026-11-21T19:00:00Z' });
  for (const f of db.prepare('SELECT id FROM recetas UNION ALL SELECT id FROM compras UNION ALL SELECT id FROM cocinadas').all()) assert.match(String(f.id), ES_UUID);
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  assert.equal(uno("SELECT count(*) n FROM sqlite_master WHERE name LIKE '%_nuevo'").n, 0, 'no quedan tablas a medias');
  assert.equal(readdirSync(path.join(path.dirname(base), 'copias')).length, 1, 'copia antes de migrar');
  db.close();
});
