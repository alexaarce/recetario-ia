// Fase B: el importador. Datos inventados en una carpeta temporal, creados por la propia app (así tienen su forma real).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { cabecerasEscritura } from './ayuda.ts';
import { leerOrigen } from '../src/base/origen.ts';
import { comprobar } from '../src/base/comprobar.ts';
import { ES_UUID, uuidDe } from '../src/base/uuids.ts';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = mkdtempSync(path.join(tmpdir(), 'recetario-importar-'));
const DATOS = path.join(TMP, 'datos'), BASE = path.join(TMP, 'base', 'recetario.db');
const PUERTO = 4364;
const env = { ...process.env, RECETARIO_PUERTO: String(PUERTO), RECETARIO_DATOS: DATOS, LLM_PROVEEDOR: 'simulado' };
let servidor: ChildProcess;

const api = async (metodo: string, ruta: string, cuerpo?: unknown) => {
  const r = await fetch(`http://127.0.0.1:${PUERTO}${ruta}`, {
    method: metodo, headers: { 'content-type': 'application/json', ...(await cabecerasEscritura(PUERTO)) }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  assert.ok(r.ok, `${metodo} ${ruta}: ${r.status}`);
  return r.json();
};

/** Huella de todo lo que hay en una carpeta: nombres, tamaños, fechas y contenido. */
function foto(carpeta: string): string {
  const h = createHash('sha256');
  for (const f of (readdirSync(carpeta, { recursive: true }) as string[]).sort()) {
    const s = statSync(path.join(carpeta, f));
    h.update(`${f}|${s.size}|${s.mtimeMs}|`);
    if (s.isFile()) h.update(readFileSync(path.join(carpeta, f)));
  }
  return h.digest('hex');
}

const importar = (...extra: string[]) => spawnSync(process.execPath, ['scripts/importar-base.ts', '--origen', DATOS, '--destino', BASE, ...extra], { cwd: RAIZ, env, encoding: 'utf8' });

before(async () => {
  assert.equal(spawnSync(process.execPath, ['scripts/cargar-ejemplo.ts'], { cwd: RAIZ, env }).status, 0);
  servidor = spawn(process.execPath, ['src/servidor.ts'], { cwd: RAIZ, env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise<void>(ok => servidor.stdout!.on('data', d => { if (String(d).includes('escuchando')) ok(); }));
  await new Promise(r => setTimeout(r, 200));

  // Un poco de todo lo que la app sabe guardar.
  const receta = { nombre: 'Prueba de base', categoria: 'Platos', raciones: 2, ingredientes: [{ nombre: 'Sal' }, { nombre: 'Agua', medida: '1 taza' }], pasos: [{ texto: 'Mezcla.' }] };
  const r = await api('POST', '/api/recetas', receta);
  await api('PUT', `/api/recetas/${r.id}`, { ...receta, pasos: [{ texto: 'Mezcla bien.' }], nueva_version: true, cambio: 'Mejor' });
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 3)]);
  for (let i = 0; i < 2; i++) {
    const f = await fetch(`http://127.0.0.1:${PUERTO}/api/recetas/${r.id}/fotos`, { method: 'POST', headers: { ...(await cabecerasEscritura(PUERTO)), 'content-type': 'image/jpeg' }, body: jpeg });
    const datos = await f.json();
    if (i === 1) await api('DELETE', `/api/recetas/${r.id}/fotos/${datos.archivo}`);
  }
  await api('PUT', `/api/favoritas/${r.id}`, { favorita: true });
  await api('POST', '/api/hechas', { receta: r.id, estrellas: 4, chips: ['Salió bien'], salio: 'Bien', escala: 0.5 });
  await api('PUT', '/api/plan/2026-12-01/Cena', { receta: r.id });
  await api('POST', '/api/compra/items', { nombre: 'Sal', para: 'Prueba' });
  await api('PUT', '/api/etiquetas', { producto: 'Queso cottage', proteina: 12, azucar: 3, g_cda: 15 });
  await api('PUT', '/api/etiquetas', { producto: 'Algo sin producto', proteina: 1, azucar: 1 });
  await api('POST', `/api/chat/${r.id}`, { mensaje: 'Hola' });
  const otra = await api('POST', '/api/recetas', { ...receta, nombre: 'Para borrar' });
  await api('DELETE', `/api/recetas/${otra.id}`);
  await api('DELETE', '/api/despensa/productos/quinoa');
  servidor.kill();
  await new Promise(r => setTimeout(r, 300));
  mkdirSync(path.join(DATOS, 'credenciales'), { recursive: true });
  writeFileSync(path.join(DATOS, 'credenciales', 'falso.json'), 'esto no es JSON: si se abriera, fallaría');
});
after(() => { servidor?.kill(); rmSync(TMP, { recursive: true, force: true }); });

test('importa todo, coincide campo a campo y no toca la carpeta que lee', () => {
  const antes = foto(DATOS);
  const r = importar();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /coincide campo a campo/);
  assert.equal(foto(DATOS), antes);
  assert.deepEqual(readdirSync(path.dirname(BASE)), ['recetario.db']);

  const db = new DatabaseSync(BASE);
  const n = (sql: string) => Number(db.prepare(`SELECT count(*) n FROM ${sql}`).get()!.n);
  assert.equal(n('recetas WHERE borrado_en IS NULL'), 6);
  assert.equal(n('recetas WHERE borrado_en IS NOT NULL'), 1);
  assert.equal(n("recetas WHERE procedencia = 'importado_md'"), 0);
  assert.equal(n("recetas WHERE slug = 'prueba-de-base' AND procedencia = 'manual' AND version = 2 AND creado_por = 'importado'"), 1);
  assert.equal(n('receta_versiones'), 1);
  assert.equal(n('receta_fotos WHERE borrado_en IS NULL AND sha256 IS NOT NULL AND bytes = 2004'), 1);
  assert.equal(n('receta_fotos WHERE borrado_en IS NOT NULL'), 1);
  assert.equal(n('cocinadas'), 1);
  assert.equal(n('favoritas'), 1);
  assert.equal(n('plan_comidas'), 1);
  assert.equal(n('chat_mensajes'), 2);
  assert.equal(n('ejecuciones_ia'), 1);
  assert.equal(n("productos WHERE nombre = 'Queso cottage' AND proteina_100g = 12 AND g_cda = 15"), 1);
  assert.equal(n("productos WHERE nombre = 'Algo sin producto' AND estado = 'acabo'"), 1);
  assert.equal(n("ids_usados WHERE clase = 'productos' AND id = 'quinoa'"), 1); // borrado: no se reutiliza
  assert.ok(n('receta_ingredientes WHERE producto_id IS NOT NULL') >= 5);
  assert.equal(n('pragma_foreign_key_check'), 0);

  // Migración 002: ids UUID estables, referencias al UUID y fechas en UTC sin milisegundos.
  const DATOS_TABLAS = ['recetas', 'productos', 'receta_ingredientes', 'receta_pasos', 'receta_versiones', 'receta_fotos', 'plan_comidas', 'compras', 'cocinadas', 'favoritas', 'chat_mensajes', 'ejecuciones_ia'];
  for (const t of DATOS_TABLAS) for (const f of db.prepare(`SELECT id FROM ${t}`).all()) assert.match(String(f.id), ES_UUID, `${t}: ${f.id}`);
  const rid = uuidDe('recetas', 'prueba-de-base');
  assert.equal(n(`recetas WHERE id = '${rid}' AND slug = 'prueba-de-base'`), 1);
  assert.equal(n(`plan_comidas WHERE receta_id = '${rid}'`), 1);
  assert.equal(n(`favoritas WHERE receta_id = '${rid}'`), 1);
  assert.equal(n(`cocinadas WHERE receta_id = '${rid}'`), 1);
  assert.equal(n(`chat_mensajes WHERE receta_id = '${rid}'`), 2);
  for (const [t, c] of [['receta_versiones', 'fecha'], ['receta_fotos', 'fecha'], ['cocinadas', 'fecha'], ['chat_mensajes', 'fecha'], ['ejecuciones_ia', 'empezo_en']]) {
    assert.equal(n(`${t} WHERE ${c} IS NOT NULL AND ${c} NOT GLOB '????-??-??T??:??:??Z'`), 0, `${t}.${c}`);
  }
  db.close();
});

test('la comprobación se entera si algo de la base no es igual', () => {
  const origen = leerOrigen(DATOS);
  const db = new DatabaseSync(BASE);
  assert.deepEqual(comprobar(db, origen), []);
  const cambios: [string, RegExp][] = [
    ["UPDATE receta_pasos SET texto = 'otro' WHERE receta_id = (SELECT id FROM recetas WHERE slug = 'prueba-de-base')", /prueba-de-base\.json: pasos/],
    ["UPDATE productos SET estado = 'acabo' WHERE slug = 'sal'", /despensa: sal/],
    ['UPDATE cocinadas SET estrellas = 1', /hechas/],
    ['DELETE FROM chat_mensajes WHERE orden = 2', /chats\//],
    ["UPDATE receta_fotos SET sha256 = 'x'", /foto /],
    ['UPDATE plan_comidas SET escala = 3', /plan/],
  ];
  for (const [sql, dice] of cambios) {
    db.exec('BEGIN');
    db.exec(sql);
    assert.ok(comprobar(db, origen).some(d => dice.test(d)), sql);
    db.exec('ROLLBACK');
  }
  db.close();
});

test('no pisa una base que ya está ni escribe dentro de la carpeta que lee', () => {
  const otra = importar();
  assert.equal(otra.status, 1);
  assert.match(otra.stderr, /--rehacer/);
  assert.equal(importar('--rehacer').status, 0);
  const dentro = spawnSync(process.execPath, ['scripts/importar-base.ts', '--origen', DATOS, '--destino', path.join(DATOS, 'recetario.db')], { cwd: RAIZ, env, encoding: 'utf8' });
  assert.equal(dentro.status, 1);
  assert.ok(!existsSync(path.join(DATOS, 'recetario.db')));
});

test('si algo no tiene dónde ir, no crea la base y dice qué, sin enseñar el contenido', () => {
  const archivo = path.join(DATOS, 'recetas', 'prueba-de-base.json');
  const bueno = readFileSync(archivo, 'utf8');
  writeFileSync(archivo, JSON.stringify({ ...JSON.parse(bueno), campo_nuevo: 'secreto' }));
  rmSync(BASE);
  const r = importar();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /campo sin columna · recetas\/prueba-de-base\.json: campo_nuevo/);
  assert.doesNotMatch(r.stdout + r.stderr, /secreto/);
  assert.ok(!existsSync(BASE));
  writeFileSync(archivo, bueno);
});
