// Fase B: crea una base de PRUEBA a partir de los JSON. Solo lee la carpeta de datos; la app sigue usando los JSON.
// Uso: node scripts/importar-base.ts [--origen <carpeta de datos>] [--destino <archivo.db>] [--rehacer]
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { RAIZ, ruta } from '../src/config.ts';
import { renombrar } from '../src/almacen.ts';
import { abrirBase } from '../src/base/migraciones.ts';
import { leerOrigen } from '../src/base/origen.ts';
import { importar } from '../src/base/importar.ts';
import { comprobar } from '../src/base/comprobar.ts';

const { values } = parseArgs({ options: { origen: { type: 'string' }, destino: { type: 'string' }, rehacer: { type: 'boolean' } } });
const origen = path.resolve(values.origen ?? ruta('datos'));
const destino = path.resolve(values.destino ?? path.join(RAIZ, 'base-prueba', 'recetario.db'));
const salir = (mensaje: string): never => { console.error(mensaje); process.exit(1); };

const relativo = path.relative(origen, destino);
if (!relativo.startsWith('..') && !path.isAbsolute(relativo)) salir('La base no puede crearse dentro de la carpeta que se lee. Elige otro --destino.');
if (!destino.endsWith('.db')) salir('El destino tiene que acabar en .db.');
if (existsSync(destino) && !values.rehacer) salir(`Ya existe ${destino}. Usa --rehacer para crearla de nuevo.`);

// Se construye aparte y solo toma su nombre si la comprobación sale bien.
const nueva = destino.replace(/\.db$/, '.nueva.db');
rmSync(nueva, { force: true });
const datos = leerOrigen(origen);
const db = abrirBase(nueva);
let informe, diferencias: string[], recuento: string[];
try {
  informe = importar(db, datos);
  diferencias = comprobar(db, datos);
  recuento = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all()
    .map(t => { const f = db.prepare(`SELECT count(*) n FROM ${t.name}`).get()!; return `  ${t.name}: ${f.n}`; });
} catch (e) {
  db.close();
  rmSync(nueva, { force: true }); // una base a medias no se queda
  throw e;
}
db.close();

console.log(`Leído (solo lectura): ${origen}`);
console.log(`Filas en la base:\n${recuento.join('\n')}`);
if (informe.avisos.length) console.log(`Avisos (${informe.avisos.length}):\n${informe.avisos.map(a => `  - ${a}`).join('\n')}`);
const fallos = [...informe.sinColumna.map(c => `campo sin columna · ${c}`), ...diferencias.map(d => `no coincide · ${d}`)];
if (fallos.length) {
  rmSync(nueva, { force: true });
  salir(`La comprobación NO sale (${fallos.length}). No se ha creado la base.\n${fallos.map(f => `  - ${f}`).join('\n')}`);
}
rmSync(destino, { force: true });
renombrar(nueva, destino);
console.log(`Comprobado: lo de la base coincide campo a campo con los JSON.\nBase de prueba: ${destino}`);
