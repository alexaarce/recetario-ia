// Writes salida/esquema.json: the database schema built from migraciones/*.sql in an in-memory SQLite,
// plus a check against the data convention (snake_case, plural tables, common fields).
// It never opens a real database. Usage: npm run esquema
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { RAIZ } from '../src/config.ts';

const COMUNES = ['id', 'creado_en', 'creado_por', 'actualizado_en', 'actualizado_por', 'borrado_en'];
// Technical tables: they track the database itself, not app data, so the common fields do not apply.
const TECNICAS = new Set(['migraciones', 'cambios', 'ids_usados']);
// How each table's id is generated today (the schema alone cannot tell). See docs/DATA-MODEL.md.
const IDS: Record<string, string> = {
  recetas: 'slug', productos: 'slug', compras: 'hex12', cocinadas: 'hex12', cambios: 'integer',
  ids_usados: 'composite (clase, id)', migraciones: 'file name',
};

const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE migraciones (nombre TEXT PRIMARY KEY, aplicada_en TEXT NOT NULL) STRICT;');
const carpeta = path.join(RAIZ, 'migraciones');
const archivos = readdirSync(carpeta).filter(f => /^\d{3}_[a-z0-9_]+\.sql$/.test(f)).sort();
for (const f of archivos) db.exec(readFileSync(path.join(carpeta, f), 'utf8'));

const snake = (s: string) => /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(s);
const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
  .map(t => String(t.name))
  .map(nombre => {
    const columnas = db.prepare(`PRAGMA table_info(${nombre})`).all().map(c => ({
      nombre: String(c.name), tipo: String(c.type), obligatorio: c.notnull === 1, clave: Number(c.pk) > 0, por_defecto: c.dflt_value ?? null,
    }));
    const enlaces = db.prepare(`PRAGMA foreign_key_list(${nombre})`).all().map(k => ({ columna: String(k.from), tabla: String(k.table), a: String(k.to) }));
    const indices = db.prepare(`PRAGMA index_list(${nombre})`).all()
      .filter(i => !String(i.name).startsWith('sqlite_autoindex'))
      .map(i => ({ nombre: String(i.name), unico: i.unique === 1, columnas: db.prepare(`PRAGMA index_info(${String(i.name)})`).all().map(x => String(x.name)) }));
    const nombres = columnas.map(c => c.nombre);
    const faltan = TECNICAS.has(nombre) ? [] : COMUNES.filter(c => !nombres.includes(c));
    const problemas = [
      ...(!snake(nombre) ? ['table name is not snake_case'] : []),
      ...nombres.filter(n => !snake(n)).map(n => `column ${n} is not snake_case`),
      ...(!nombre.split('_').some(w => /s$/.test(w)) ? ['table name is not plural'] : []),
      ...faltan.map(c => `missing common field ${c}`),
      ...(IDS[nombre] && !TECNICAS.has(nombre) ? [`id is ${IDS[nombre]}, not UUID`] : []),
    ];
    return { nombre, tecnica: TECNICAS.has(nombre), id: IDS[nombre] ?? 'uuid', columnas, enlaces, indices, convencion: { cumple: problemas.length === 0, problemas } };
  });
db.close();

const salida = {
  generado_con: 'npm run esquema',
  motor: 'sqlite (node:sqlite), STRICT tables',
  archivo_base: 'data/recetario.db',
  migraciones: archivos,
  convencion: {
    nombres: 'lowercase snake_case, plural table names',
    ids: 'UUID',
    fechas: 'UTC, ISO 8601: 2026-01-31T10:30:00Z',
    campos_comunes: COMUNES,
  },
  tablas,
};
const destino = path.join(RAIZ, 'salida', 'esquema.json');
mkdirSync(path.dirname(destino), { recursive: true });
writeFileSync(destino, JSON.stringify(salida, null, 2) + '\n');
const malas = tablas.filter(t => !t.convencion.cumple);
console.log(`salida/esquema.json: ${tablas.length} tables, ${malas.length} not following the convention${malas.length ? `: ${malas.map(t => t.nombre).join(', ')}` : ''}.`);
