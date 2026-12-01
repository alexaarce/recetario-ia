// Un solo escritor a la vez sobre datos/ (modelo de datos común, 2.7): la app y las órdenes (importar, copia)
// se turnan con el archivo datos/.bloqueo. Lo que va dentro tiene que ser sin esperas (nada de async).
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { carpetaDatos, enDatos, esperar } from './almacen.ts';

const ESPERA_MS = 5000;
const CADUCA_MS = 60_000;
let dentro = 0;

/** ¿El bloqueo se quedó de un programa que ya no está? */
function abandonado(archivo: string): boolean {
  try {
    if (Date.now() - statSync(archivo).mtimeMs > CADUCA_MS) return true;
    const pid = Number(readFileSync(archivo, 'utf8'));
    if (!pid) return false; // recién creado
    if (pid === process.pid) return true; // quedó de antes con el mismo número
    process.kill(pid, 0); // solo comprueba que existe
    return false;
  } catch (e) { return (e as NodeJS.ErrnoException).code === 'ESRCH'; }
}

export function conBloqueo<T>(hacer: () => T): T {
  if (dentro) return hacer();
  mkdirSync(carpetaDatos(), { recursive: true });
  const archivo = enDatos('.bloqueo');
  const limite = Date.now() + ESPERA_MS;
  for (;;) {
    try { writeFileSync(archivo, String(process.pid), { flag: 'wx' }); break; } catch (e) {
      // EPERM: en Windows, otro programa está soltando el bloqueo en ese momento.
      if (!['EEXIST', 'EPERM'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e;
      if (abandonado(archivo)) { rmSync(archivo, { force: true }); continue; }
      if (Date.now() > limite) throw new Error('Los datos están ocupados por otro programa.');
      esperar(50);
    }
  }
  dentro++;
  try { return hacer(); } finally { dentro--; rmSync(archivo, { force: true }); }
}
