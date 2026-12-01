// Lee los JSON de una carpeta de datos del Recetario. Solo lee: no escribe, no bloquea ni crea nada en ella.
// Mira únicamente lo que está en esta lista; credenciales, copias, capturas temporales y pedidos de IA no se abren.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

export type Objeto = Record<string, any>;
export type Suelto<T> = { ruta: string; datos: T; fecha: Date };
export type Archivo = { ruta: string; bytes: number; contenido: Buffer; fecha: Date };

export type Origen = {
  recetas: Suelto<Objeto>[];
  borradas: (Suelto<Objeto> & { borradaEn: Date })[];
  fotos: Map<string, Archivo>;                       // «fotos/<receta>/<archivo>» y «papelera/fotos/<…>»
  despensa: Suelto<{ productos: Objeto[] }> | null;
  compra: Suelto<{ items: Objeto[] }> | null;
  plan: Suelto<{ dias: Record<string, Record<string, Objeto>> }> | null;
  etiquetas: Suelto<Record<string, Objeto>> | null;
  idsUsados: Suelto<{ recetas?: string[]; productos?: string[] }> | null;
  personal: (Suelto<{ favoritas?: string[]; hechas?: Objeto[] }> & { usuario: string })[];
  chats: (Suelto<Objeto[]> & { usuario: string; receta: string })[];
  consumo: Suelto<Objeto[]> | null;
};

export function leerOrigen(carpeta: string): Origen {
  if (!existsSync(carpeta)) throw new Error(`No existe la carpeta de datos: ${carpeta}`);
  const vistos = new Map<string, string>(); // ruta → huella, para saber si algo cambió mientras se leía
  const dentro = (r: string) => path.join(carpeta, ...r.split('/'));
  const huella = (r: string) => { const s = statSync(dentro(r)); return `${s.size}:${s.mtimeMs}`; };
  const abrir = (r: string): Archivo => {
    vistos.set(r, huella(r));
    const contenido = readFileSync(dentro(r));
    return { ruta: r, bytes: contenido.length, contenido, fecha: statSync(dentro(r)).mtime };
  };
  const listar = (r: string, filtro: (n: string, esCarpeta: boolean) => boolean) => (existsSync(dentro(r))
    ? readdirSync(dentro(r), { withFileTypes: true }).filter(e => filtro(e.name, e.isDirectory())).map(e => e.name).sort()
    : []);
  const jsons = (r: string) => listar(r, (n, c) => !c && n.endsWith('.json')).map(n => `${r}/${n}`);
  const carpetas = (r: string) => listar(r, (_n, c) => c);
  const interpretar = <T>(r: string, texto: string): T => {
    try { return JSON.parse(texto) as T; } catch { throw new Error(`${r} no es un JSON válido.`); }
  };
  const json = <T>(r: string): Suelto<T> => { const a = abrir(r); return { ruta: r, datos: interpretar<T>(r, a.contenido.toString('utf8')), fecha: a.fecha }; };
  const siEsta = <T>(r: string) => (existsSync(dentro(r)) ? json<T>(r) : null);

  const fotos = new Map<string, Archivo>();
  for (const rid of carpetas('fotos')) for (const n of listar(`fotos/${rid}`, (_n, c) => !c)) fotos.set(`fotos/${rid}/${n}`, abrir(`fotos/${rid}/${n}`));
  for (const n of listar('papelera/fotos', (_n, c) => !c)) fotos.set(`papelera/fotos/${n}`, abrir(`papelera/fotos/${n}`));

  const borradas = jsons('papelera').map(r => {
    const m = /\.(\d{10,})\.json$/.exec(r);
    const s = json<Objeto>(r);
    return { ...s, borradaEn: m ? new Date(Number(m[1])) : s.fecha };
  });

  let consumo: Origen['consumo'] = null;
  if (existsSync(dentro('consumo-ia.jsonl'))) {
    const a = abrir('consumo-ia.jsonl');
    const lineas = a.contenido.toString('utf8').split('\n').filter(l => l.trim());
    consumo = { ruta: a.ruta, fecha: a.fecha, datos: lineas.map((l, i) => interpretar<Objeto>(`consumo-ia.jsonl línea ${i + 1}`, l)) };
  }

  const origen: Origen = {
    recetas: jsons('recetas').map(r => json<Objeto>(r)),
    borradas,
    fotos,
    despensa: siEsta('despensa.json'),
    compra: siEsta('compra.json'),
    plan: siEsta('plan.json'),
    etiquetas: siEsta('nutricion/etiquetas.json'),
    idsUsados: siEsta('ids-usados.json'),
    personal: jsons('personal').map(r => ({ ...json<{ favoritas?: string[]; hechas?: Objeto[] }>(r), usuario: path.basename(r, '.json') })),
    chats: carpetas('chats').flatMap(u => jsons(`chats/${u}`).map(r => ({ ...json<Objeto[]>(r), usuario: u, receta: path.basename(r, '.json') }))),
    consumo,
  };

  for (const [r, antes] of vistos) {
    if (!existsSync(dentro(r)) || huella(r) !== antes) throw new Error(`Los datos cambiaron mientras se leían (${r}). Vuelve a lanzar la orden.`);
  }
  return origen;
}
