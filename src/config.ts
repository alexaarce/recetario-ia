// Carga la configuración, los textos y el .env. El resto del código pide aquí lo que necesita.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// El .env lo lee la app al arrancar. Si no existe, se sigue con los valores de config/app.json.
try { process.loadEnvFile(path.join(RAIZ, '.env')); } catch { /* sin .env */ }

type Config = {
  nombre: string;
  puerto: number;
  direcciones: string[];
  rutas: Record<string, string>;
  fotos: { lado_largo_px: number; max_mb: number; tipos: string[] };
  ia: { peticiones_dia: number };
  copias: { guardar: number; borrar_antiguas: boolean };
  despensa: { categorias: string[]; por_palabra: [string, string][] };
  recetas: { momentos: string[]; categorias: string[]; estados: string[] };
};

const leerJson = (rel: string) => JSON.parse(readFileSync(path.join(RAIZ, rel), 'utf8'));

export const config: Config = leerJson('config/app.json');
export const textos: Record<string, Record<string, string>> = leerJson('config/textos.json');

// Las pruebas apuntan a un package.json propio para cambiar la versión sin tocar el de verdad.
const PAQUETE = process.env.RECETARIO_PAQUETE || 'package.json';
/** La versión que hay ahora mismo en disco. */
export const versionEnDisco = (): string => JSON.parse(readFileSync(path.resolve(RAIZ, PAQUETE), 'utf8')).version;
/** La versión en marcha: se lee una vez, al arrancar. */
export const version: string = versionEnDisco();

const puertoEnv = Number(process.env.RECETARIO_PUERTO);
if (Number.isInteger(puertoEnv) && puertoEnv > 0) config.puerto = puertoEnv;

// Las pruebas usan una carpeta de datos aparte, para no tocar los datos de verdad.
if (process.env.RECETARIO_DATOS) {
  config.rutas.datos = process.env.RECETARIO_DATOS;
  config.rutas.salida = path.join(process.env.RECETARIO_DATOS, 'salida');
}

/** Ruta absoluta de una carpeta de config.rutas (relativas a la raíz de la app). */
export const ruta = (clave: string) => path.resolve(RAIZ, config.rutas[clave]);
