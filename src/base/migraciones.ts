// Abre la base y aplica los cambios de estructura de migraciones/ que falten, en orden. Antes de cambiar una base
// que ya tiene estructura, guarda una copia (modelo de datos común, 2.8).
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { RAIZ } from '../config.ts';
import { uuidDe } from './uuids.ts';

export const CARPETA_MIGRACIONES = path.join(RAIZ, 'migraciones');
export const ahoraUTC = (d = new Date()) => d.toISOString().replace(/\.\d+Z$/, 'Z');

export function abrirBase(archivo: string, carpeta = CARPETA_MIGRACIONES): DatabaseSync {
  mkdirSync(path.dirname(archivo), { recursive: true });
  const db = new DatabaseSync(archivo);
  try {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    // uuid_de(clase, id antiguo): la usa la migración 002 para pasar los ids antiguos a UUID (src/base/uuids.ts).
    db.function('uuid_de', { deterministic: true }, (clase, clave) => (clave === null ? null : uuidDe(String(clase), String(clave))));
    db.exec('CREATE TABLE IF NOT EXISTS migraciones (nombre TEXT PRIMARY KEY, aplicada_en TEXT NOT NULL) STRICT;');
    const hechas = new Set(db.prepare('SELECT nombre FROM migraciones').all().map(f => String(f.nombre)));
    const faltan = readdirSync(carpeta).filter(f => /^\d{3}_[a-z0-9_]+\.sql$/.test(f) && !hechas.has(f)).sort();
    if (faltan.length && hechas.size) {
      const copia = path.join(path.dirname(archivo), 'copias', `antes-${faltan[0].replace('.sql', '')}-${ahoraUTC().replaceAll(':', '')}.db`);
      mkdirSync(path.dirname(copia), { recursive: true });
      if (!existsSync(copia)) db.prepare('VACUUM INTO ?').run(copia);
    }
    for (const f of faltan) {
      db.exec('BEGIN');
      try {
        db.exec(readFileSync(path.join(carpeta, f), 'utf8'));
        db.prepare('INSERT INTO migraciones (nombre, aplicada_en) VALUES (?, ?)').run(f, ahoraUTC());
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw new Error(`La migración ${f} falló: ${(e as Error).message}`);
      }
    }
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}
