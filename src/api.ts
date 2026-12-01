// API JSON del Recetario. El CSRF de lo que escribe lo decide antes src/acceso.ts.
// Los GET nunca cambian nada.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { RAIZ, config, textos, version } from './config.ts';
import { enDatos, escribir, escribirArchivo, hoyISO, leer, listarJson, normalizar, slug } from './almacen.ts';
import { conBloqueo } from './bloqueo.ts';
import { copiaSinFallar } from './copias.ts';
import { apuntarId, idNuevo } from './ids.ts';
import { idTrabajo, lanzar } from './trabajos.ts';
import { reconocer } from './ingredientes.ts';
import { ErrorDatos, id, lista, numero, objeto, opcion, siNo, texto } from './validar.ts';
import { atenderPlan, diasDeSemana, fecha, leerPlan, lunesDe, refrescarSalida } from './plan.ts';
import { atenderIA, moverCapturas } from './api-ia.ts';
import { PREFIJO_AVISO, avisoReglas, revisar } from './reglas.ts';
import { leerPautas } from './pautas.ts';
import { diaLocal, escribirRaciones, refrescarRaciones } from './raciones.ts';

const ORIGENES = ['Mía', 'Creada con Claude', 'Desde capturas'] as const;

type Ingrediente = {
  grupo: string | null; nombre: string; gramos: number | null; gramos_aprox: boolean; ml: boolean;
  medida: string | null; opcional: boolean; producto: string | null; alimento: string | null;
};
type Foto = { archivo: string; fecha: string; portada: boolean };
type Version = { version: number; fecha: string; cambio: string; receta: Record<string, unknown> };
type Receta = {
  id: string; usuario: string; compartida_con: string[]; nombre: string; momento: string | null; categoria: string;
  estado: string; nota_estado: string | null; origen: string; version: number; raciones: number | null;
  prep_min: number | null; coccion_min: number | null; dificultad: number | null; equipo: string[];
  resumen?: string; avisos: string[]; ingredientes: Ingrediente[]; pasos: { texto: string }[]; por_que: string[];
  secciones: { titulo: string; texto: string }[]; notas: string[]; historial: unknown[]; versiones: Version[];
  fuente: Record<string, unknown>; fotos: Foto[]; editada: boolean; actualizado: string; [k: string]: unknown;
};
type Producto = { id: string; nombre: string; categoria: string; estado: 'siempre' | 'tengo' | 'acabo' };
type Despensa = { categorias: string[]; productos: Producto[] };
type ItemCompra = { id: string; nombre: string; categoria: string; para: string[]; tachado: boolean };
type Hecha = {
  id: string; receta: string; version: number; fecha: string; escala: number; estrellas: number;
  chips: string[]; cambie: string; salio: string; proxima: string; foto: string | null;
};
type Personal = { favoritas: string[]; hechas: Hecha[] };

const ESTADOS_DESPENSA = ['siempre', 'tengo', 'acabo'] as const;
const CHIPS_HECHA = ['Salió bien', 'Seco', 'Crudo en el centro', 'Poco dulce', 'Muy dulce', 'Se desarmó', 'Muy húmedo', 'Le faltó sabor'] as const;

// ---- Archivos ----
const archivoReceta = (rid: string) => enDatos('recetas', `${rid}.json`);
const leerReceta = (rid: string) => leer<Receta | null>(archivoReceta(id(rid, 'receta')), null);
const todasLasRecetas = () => listarJson(enDatos('recetas')).map(f => leer<Receta>(f, null as never)).filter(Boolean)
  .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
const leerDespensa = () => leer<Despensa>(enDatos('despensa.json'), { categorias: config.despensa.categorias, productos: [] });
const leerCompra = () => leer<{ items: ItemCompra[] }>(enDatos('compra.json'), { items: [] });
const usuarioDatos = (u: string) => u;
const archivoPersonal = (u: string) => enDatos('personal', `${slug(usuarioDatos(u))}.json`);
const leerPersonal = (u: string) => leer<Personal>(archivoPersonal(u), { favoritas: [], hechas: [] });
const nuevoId = () => randomBytes(6).toString('hex');
/** Fecha de un «Cómo me salió»: la del móvil si llega tarde desde la cola sin conexión (hasta 30 días atrás); si no, ahora. */
function fechaHecha(v: unknown): string {
  const ahora = Date.now();
  const f = typeof v === 'string' ? Date.parse(v) : NaN;
  if (Number.isNaN(f) || f > ahora + 5 * 60_000 || f < ahora - 30 * 86_400_000) return hoyISO();
  return new Date(f).toISOString();
}

// ---- Respuesta ----
type Cuerpo = { cuerpoJson: () => Record<string, unknown>; cuerpoBinario: () => Buffer };
function json(res: ServerResponse, estado: number, datos: unknown) {
  res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(datos));
}

/** Recibe entero lo que manda el aparato, antes de leer o cambiar nada. */
async function recibir(req: IncomingMessage): Promise<Buffer> {
  const foto = String(req.headers['content-type'] ?? '').startsWith('image/');
  const max = foto ? config.fotos.max_mb * 1024 * 1024 : 400_000;
  const partes: Buffer[] = [];
  let total = 0;
  for await (const trozo of req) {
    total += trozo.length;
    if (total > max) throw new ErrorDatos(foto ? `La foto pesa más de ${config.fotos.max_mb} MB.` : 'Los datos son demasiado grandes.');
    partes.push(trozo);
  }
  return Buffer.concat(partes);
}

function interpretarJson(b: Buffer): Record<string, unknown> {
  try { return objeto(b.length ? JSON.parse(b.toString('utf8')) : {}, 'El cuerpo'); } catch (e) { throw e instanceof ErrorDatos ? e : new ErrorDatos('Los datos no son JSON válido.'); }
}

// ---- Recetas ----
function validarIngrediente(x: unknown): Ingrediente {
  const o = objeto(x, 'Un ingrediente');
  const nombre = texto(o.nombre, 'el nombre del ingrediente', 120, true);
  const r = reconocer(nombre);
  return {
    grupo: texto(o.grupo, 'el grupo', 80) || null,
    nombre,
    gramos: numero(o.gramos, 'Los gramos', 0, 10000),
    gramos_aprox: siNo(o.gramos_aprox),
    ml: siNo(o.ml),
    medida: texto(o.medida, 'la medida', 80) || null,
    opcional: siNo(o.opcional),
    producto: r.producto,
    alimento: r.alimento,
  };
}

function validarReceta(o: Record<string, unknown>) {
  return {
    nombre: texto(o.nombre, 'el nombre', 120, true),
    momento: opcion(o.momento, 'El momento', config.recetas.momentos, true),
    categoria: opcion(o.categoria, 'La categoría', config.recetas.categorias),
    estado: opcion(o.estado ?? 'Por probar', 'El estado', config.recetas.estados),
    raciones: numero(o.raciones, 'Las raciones', 1, 100),
    prep_min: numero(o.prep_min, 'La preparación', 0, 1440),
    coccion_min: numero(o.coccion_min, 'La cocción', 0, 1440),
    dificultad: numero(o.dificultad, 'La dificultad', 1, 5),
    equipo: lista(o.equipo, 'El equipo', 10, x => texto(x, 'el equipo', 40, true)),
    ingredientes: lista(o.ingredientes, 'Los ingredientes', 80, validarIngrediente),
    pasos: lista(o.pasos, 'Los pasos', 60, x => ({ texto: texto(objeto(x, 'Un paso').texto, 'el texto del paso', 1500, true) })),
    notas: lista(o.notas, 'Las notas', 30, x => texto(x, 'una nota', 500)).filter(Boolean),
  };
}

/** Lo que se guarda de una versión para poder compararla o volver a ella. */
const instantanea = (r: Receta) => ({
  nombre: r.nombre, raciones: r.raciones, prep_min: r.prep_min, coccion_min: r.coccion_min,
  equipo: r.equipo, ingredientes: r.ingredientes, pasos: r.pasos, notas: r.notas,
});

function guardarReceta(r: Receta) {
  r.actualizado = hoyISO();
  escribir(archivoReceta(r.id), r);
  refrescarRaciones(); // la estimación de la ración puede cambiar
  refrescarSalida(); // y el nombre o los minutos del plan exportado
}

// ---- Fotos ----
const carpetaFotos = (rid: string) => enDatos('fotos', rid);
function tipoImagen(b: Buffer): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}

/** Sirve una foto (pide sesión, como todo). */
export function servirFoto(res: ServerResponse, rid: string, archivo: string): boolean {
  try { id(rid); } catch { return false; }
  if (!/^[a-f0-9]{12}\.(jpg|png|webp)$/.test(archivo)) return false;
  const f = path.join(carpetaFotos(rid), archivo);
  if (!existsSync(f)) return false;
  const tipo = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[archivo.split('.').pop()!]!;
  res.writeHead(200, { 'Content-Type': tipo, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
  res.end(readFileSync(f));
  return true;
}

// ---- Compra ----
function anadirACompra(compra: { items: ItemCompra[] }, nombre: string, categoria: string, para: string | null) {
  const ya = compra.items.find(i => normalizar(i.nombre) === normalizar(nombre) && !i.tachado);
  if (ya) { if (para && !ya.para.includes(para)) ya.para.push(para); return false; }
  compra.items.push({ id: nuevoId(), nombre, categoria, para: para ? [para] : [], tachado: false });
  return true;
}

// ---- Rutas ----
export async function atenderApi(req: IncomingMessage, res: ServerResponse, usuario: string, ruta: string): Promise<void> {
  const metodo = req.method ?? 'GET';
  const partes = ruta.split('/').filter(Boolean); // ['api', ...]
  const [, a] = partes;

  try {
    const escribe = metodo !== 'GET' && metodo !== 'HEAD';
    // Primero se recibe todo; después se lee, cambia y guarda sin esperas: así dos guardados no se pisan.
    const recibido = escribe ? await recibir(req) : Buffer.alloc(0);
    const cuerpo: Cuerpo = { cuerpoJson: () => interpretarJson(recibido), cuerpoBinario: () => recibido };
    if (escribe) copiaSinFallar(); // antes del primer guardado del día

    // La IA espera al modelo: guarda con su propio turno al terminar (api-ia.ts).
    if (a === 'ia' || a === 'chat' || a === 'capturas') {
      const ayudas = { json, tipoImagen, ...cuerpo };
      const pedido = req.headers['x-trabajo'];
      if (metodo === 'POST' && pedido && esLarga(partes)) {
        // Se contesta ya y se sigue trabajando: el aparato pregunta luego por el resultado (trabajos.ts).
        const tid = idTrabajo(pedido);
        lanzar(tid, usuario, fin => atenderIA(req, res, usuario, partes, { ...ayudas, json: (_res, estado, datos) => fin(estado, datos) }));
        return json(res, 202, { trabajo: tid });
      }
      return await atenderIA(req, res, usuario, partes, ayudas);
    }
    if (!escribe) return atenderRutas(req, res, usuario, partes, cuerpo);
    return conBloqueo(() => atenderRutas(req, res, usuario, partes, cuerpo));
  } catch (e) {
    if (e instanceof ErrorDatos) return json(res, 400, { error: e.message });
    throw e;
  }
}

/** Las que esperan al modelo. */
const esLarga = ([, a, b]: string[]) => a === 'chat' || (a === 'ia' && ['crear', 'capturas', 'sugerencias'].includes(b));

/** Todas las rutas menos las de IA. Sin esperas: lo que escribe corre entero dentro del turno de escritura. */
function atenderRutas(req: IncomingMessage, res: ServerResponse, usuario: string, partes: string[], cuerpoPedido: Cuerpo): void {
  const metodo = req.method ?? 'GET';
  const [, a, b, c, d] = partes;
  const { cuerpoJson, cuerpoBinario } = cuerpoPedido;

  // Lo que necesita la app al abrirse.
  if (a === 'inicio' && metodo === 'GET') {
    const tabla = JSON.parse(readFileSync(path.join(RAIZ, 'config/nutricion-usda.json'), 'utf8'));
    const etiquetas = leer(enDatos('nutricion', 'etiquetas.json'), {});
    return json(res, 200, {
      usuario: usuarioDatos(usuario), version, textos,
      config: { recetas: config.recetas, despensa: config.despensa, fotos: config.fotos, chips_hecha: CHIPS_HECHA },
      nutricion: { tabla, etiquetas },
      pautas: leerPautas(),
    });
  }

  // Pautas, leídas de nuevo (pantalla Mis pautas).
  if (a === 'pautas' && !b && metodo === 'GET') return json(res, 200, leerPautas());

  if (a === 'recetas') {
    if (!b && metodo === 'GET') return json(res, 200, todasLasRecetas());
    if (!b && metodo === 'POST') {
      const cuerpo = cuerpoJson();
      const datos = validarReceta(cuerpo);
      const origen = opcion(cuerpo.origen ?? 'Mía', 'El origen', ORIGENES)!;
      // Reglas prohibidas (config/reglas.json): lo que propone la IA nunca entra si las rompe.
      if (origen !== 'Mía') {
        const rotas = [...new Set(revisar(datos.ingredientes).prohibidos.map(x => x.nombre))];
        if (rotas.length) throw new ErrorDatos(`No se puede guardar: ${rotas.join(', ')} rompe las reglas del recetario. Quítalo o cámbialo antes.`);
      }
      const avisos = lista(cuerpo.avisos, 'Los avisos', 12, x => texto(x, 'un aviso', 500, true));
      const aviso = avisoReglas(datos.ingredientes);
      if (aviso && !avisos.some(x => x.startsWith(PREFIJO_AVISO))) avisos.unshift(aviso);
      const rid = idNuevo('recetas', slug(datos.nombre));
      const capturas = lista(cuerpo.capturas, 'Las capturas', 10, x => texto(x, 'una captura', 40, true));
      const r: Receta = {
        id: rid, usuario: usuarioDatos(usuario), compartida_con: [], ...datos, estado: 'Por probar', nota_estado: null, origen, version: 1,
        avisos, por_que: lista(cuerpo.por_que, 'Los porqués', 15, x => texto(x, 'un porqué', 600, true)),
        secciones: [], historial: [], versiones: [],
        fuente: { tipo: origen === 'Mía' ? 'mia' : origen === 'Creada con Claude' ? 'claude' : 'capturas', origen: texto(cuerpo.fuente_origen, 'de dónde es', 300) || null },
        fotos: [], editada: true, actualizado: hoyISO(),
      };
      if (origen === 'Mía') r.estado = datos.estado ?? 'Por probar';
      if (capturas.length) r.fotos = moverCapturas(rid, capturas);
      guardarReceta(r);
      return json(res, 201, r);
    }
    const r = b ? leerReceta(b) : null;
    if (!r) return json(res, 404, { error: 'Esa receta no existe.' });

    if (!c && metodo === 'GET') return json(res, 200, r);
    if (!c && metodo === 'PUT') {
      const cuerpo = cuerpoJson();
      const datos = validarReceta(cuerpo);
      if (siNo(cuerpo.nueva_version)) {
        r.versiones.push({ version: r.version, fecha: hoyISO(), cambio: '', receta: instantanea(r) });
        r.version += 1;
        r.versiones[r.versiones.length - 1].cambio = texto(cuerpo.cambio, 'qué cambia', 500) || 'Cambios a mano';
        datos.estado = 'Por probar';
      }
      Object.assign(r, datos, { editada: true });
      // El aviso de config/reglas.json («avisar») se recalcula con los ingredientes nuevos: ni falta ni sobra.
      const aviso = avisoReglas(r.ingredientes);
      r.avisos = [...(aviso ? [aviso] : []), ...(r.avisos ?? []).filter(a => !a.startsWith(PREFIJO_AVISO))];
      guardarReceta(r);
      return json(res, 200, r);
    }
    if (!c && metodo === 'DELETE') {
      // No se borra: va a la papelera, de donde se puede recuperar a mano.
      apuntarId('recetas', r.id); // ese id no se vuelve a usar
      mkdirSync(enDatos('papelera'), { recursive: true });
      renameSync(archivoReceta(r.id), enDatos('papelera', `${r.id}.${Date.now()}.json`));
      refrescarRaciones();
      refrescarSalida();
      return json(res, 200, { ok: true });
    }
    if (c === 'estado' && metodo === 'PUT') {
      const o = cuerpoJson();
      r.estado = opcion(o.estado, 'El estado', config.recetas.estados)!;
      if (r.estado === 'Probada') r.nota_estado = null;
      guardarReceta(r);
      return json(res, 200, r);
    }
    if (c === 'volver' && metodo === 'POST') {
      const o = cuerpoJson();
      const v = numero(o.version, 'La versión', 1, 10000);
      const vieja = r.versiones.find(x => x.version === v);
      if (!vieja) return json(res, 404, { error: 'Esa versión no está guardada en la app.' });
      r.versiones.push({ version: r.version, fecha: hoyISO(), cambio: `Vuelta a la versión ${v}`, receta: instantanea(r) });
      Object.assign(r, vieja.receta, { version: r.version + 1, estado: 'Por probar', editada: true });
      guardarReceta(r);
      return json(res, 200, r);
    }
    if (c === 'fotos' && !d && metodo === 'POST') {
      const tipo = String(req.headers['content-type'] ?? '');
      if (!config.fotos.tipos.includes(tipo)) throw new ErrorDatos('Solo se aceptan fotos JPEG, PNG o WebP.');
      const datos = cuerpoBinario();
      const ext = tipoImagen(datos);
      if (!ext) throw new ErrorDatos('El archivo no es una foto válida.');
      mkdirSync(carpetaFotos(r.id), { recursive: true });
      const archivo = `${nuevoId()}.${ext}`;
      escribirArchivo(path.join(carpetaFotos(r.id), archivo), datos);
      const foto = { archivo, fecha: hoyISO(), portada: !r.fotos.some(f => f.portada) };
      r.fotos.push(foto);
      guardarReceta(r);
      return json(res, 201, foto);
    }
    if (c === 'fotos' && d && metodo === 'PUT') {
      if (!r.fotos.some(f => f.archivo === d)) return json(res, 404, { error: 'Esa foto no existe.' });
      for (const f of r.fotos) f.portada = f.archivo === d;
      guardarReceta(r);
      return json(res, 200, r);
    }
    if (c === 'fotos' && d && metodo === 'DELETE') {
      const f = r.fotos.find(x => x.archivo === d);
      if (!f) return json(res, 404, { error: 'Esa foto no existe.' });
      r.fotos = r.fotos.filter(x => x !== f);
      if (f.portada && r.fotos[0]) r.fotos[0].portada = true;
      // La foto va a la papelera, no se borra.
      mkdirSync(enDatos('papelera', 'fotos'), { recursive: true });
      const origen = path.join(carpetaFotos(r.id), f.archivo);
      if (existsSync(origen)) renameSync(origen, enDatos('papelera', 'fotos', `${r.id}-${f.archivo}`));
      guardarReceta(r);
      return json(res, 200, r);
    }
    if (c === 'compra' && metodo === 'POST') {
      // Añade a la lista lo que falta en la despensa (estrategia 5.4 bis, punto 1).
      const despensa = leerDespensa();
      const compra = leerCompra();
      let n = 0;
      for (const i of r.ingredientes) {
        if (i.opcional || !i.producto) continue;
        const p = despensa.productos.find(x => normalizar(x.nombre) === normalizar(i.producto!));
        if (p && p.estado !== 'acabo') continue;
        if (anadirACompra(compra, i.producto, p?.categoria ?? reconocer(i.nombre).categoria, r.nombre)) n++;
      }
      escribir(enDatos('compra.json'), compra);
      return json(res, 200, { anadidos: n, compra });
    }
  }

  if (a === 'plan') {
    const url = new URL(req.url ?? '/', 'http://recetario');
    return atenderPlan(req, res, partes, url, cuerpoJson, () => new Map(todasLasRecetas().map(r => [r.id, r])));
  }

  if (a === 'personal' && metodo === 'GET') return json(res, 200, leerPersonal(usuario));

  // Datos de etiqueta de sus productos, por 100 g (estrategia 5.7). Mandan sobre la tabla USDA.
  if (a === 'etiquetas' && (metodo === 'PUT' || metodo === 'DELETE')) {
    const archivo = enDatos('nutricion', 'etiquetas.json');
    const etiquetas = leer<Record<string, { proteina: number; azucar: number; g_por?: Record<string, number> }>>(archivo, {});
    const o = cuerpoJson();
    const producto = texto(o.producto, 'el producto', 80, true);
    if (metodo === 'DELETE') delete etiquetas[producto];
    else {
      const proteina = numero(o.proteina, 'La proteína por 100 g', 0, 100);
      const azucar = numero(o.azucar, 'El azúcar por 100 g', 0, 100);
      if (proteina == null || azucar == null) throw new ErrorDatos('Pon la proteína y el azúcar por 100 g de la etiqueta.');
      const gCda = numero(o.g_cda, 'Los gramos por cucharada', 1, 100);
      etiquetas[producto] = { proteina, azucar, ...(gCda ? { g_por: { cda: gCda } } : {}) };
    }
    escribir(archivo, etiquetas);
    refrescarRaciones();
    return json(res, 200, etiquetas);
  }

  if (a === 'favoritas' && b && metodo === 'PUT') {
    const p = leerPersonal(usuario);
    const rid = id(b, 'receta');
    const o = cuerpoJson();
    p.favoritas = p.favoritas.filter(x => x !== rid);
    if (siNo(o.favorita)) p.favoritas.push(rid);
    escribir(archivoPersonal(usuario), p);
    return json(res, 200, p);
  }

  if (a === 'hechas' && !b && metodo === 'POST') {
    const o = cuerpoJson();
    const r = leerReceta(id(o.receta, 'receta'));
    if (!r) return json(res, 404, { error: 'Esa receta no existe.' });
    const foto = o.foto == null ? null : texto(o.foto, 'la foto', 40);
    if (foto && !r.fotos.some(f => f.archivo === foto)) throw new ErrorDatos('Esa foto no es de la receta.');
    const hecha: Hecha = {
      id: nuevoId(), receta: r.id, version: r.version, fecha: fechaHecha(o.fecha),
      escala: numero(o.escala, 'La escala', 0.25, 10) ?? 1,
      estrellas: numero(o.estrellas, 'Las estrellas', 1, 5) ?? (() => { throw new ErrorDatos('Faltan las estrellas.'); })(),
      chips: lista(o.chips, 'Las etiquetas', 8, x => opcion(x, 'Una etiqueta', CHIPS_HECHA)!),
      cambie: texto(o.cambie, 'qué cambiaste', 1000),
      salio: texto(o.salio, 'cómo salió', 1000),
      proxima: texto(o.proxima, 'para la próxima', 1000),
      foto,
    };
    const p = leerPersonal(usuario);
    p.hechas.push(hecha);
    escribir(archivoPersonal(usuario), p);
    escribirRaciones(diaLocal(hecha.fecha));
    if (siNo(o.marcar_probada) && r.estado !== 'Probada') { r.estado = 'Probada'; r.nota_estado = null; guardarReceta(r); }
    return json(res, 201, hecha);
  }

  if (a === 'despensa') {
    const despensa = leerDespensa();
    if (!b && metodo === 'GET') return json(res, 200, despensa);
    if (b === 'productos' && !c && metodo === 'POST') {
      const o = cuerpoJson();
      const nombre = texto(o.nombre, 'el nombre del producto', 80, true);
      if (despensa.productos.some(p => normalizar(p.nombre) === normalizar(nombre))) throw new ErrorDatos('Ese producto ya está en la despensa.');
      const sugerida = reconocer(nombre).categoria;
      const categoria = opcion(o.categoria ?? (despensa.categorias.includes(sugerida) ? sugerida : 'Otros'), 'La categoría', despensa.categorias)!;
      const estado = opcion(o.estado ?? 'tengo', 'El estado', ESTADOS_DESPENSA)!;
      const p: Producto = { id: idNuevo('productos', slug(nombre), despensa.productos.map(x => x.id)), nombre, categoria, estado };
      despensa.productos.push(p);
      escribir(enDatos('despensa.json'), despensa);
      return json(res, 201, despensa);
    }
    const p = despensa.productos.find(x => x.id === c);
    if (b === 'productos' && c && !p) return json(res, 404, { error: 'Ese producto no está en la despensa.' });
    if (b === 'productos' && p && metodo === 'PUT') {
      const o = cuerpoJson();
      if (o.estado != null) p.estado = opcion(o.estado, 'El estado', ESTADOS_DESPENSA)!;
      if (o.categoria != null) p.categoria = opcion(o.categoria, 'La categoría', despensa.categorias)!;
      if (o.nombre != null) p.nombre = texto(o.nombre, 'el nombre', 80, true);
      escribir(enDatos('despensa.json'), despensa);
      return json(res, 200, despensa);
    }
    if (b === 'productos' && p && metodo === 'DELETE') {
      apuntarId('productos', p.id);
      despensa.productos = despensa.productos.filter(x => x !== p);
      escribir(enDatos('despensa.json'), despensa);
      return json(res, 200, despensa);
    }
  }

  if (a === 'compra') {
    const compra = leerCompra();
    if (!b && metodo === 'GET') return json(res, 200, compra);
    if (b === 'items' && !c && metodo === 'POST') {
      const o = cuerpoJson();
      const nombre = texto(o.nombre, 'el producto', 80, true);
      const desp = leerDespensa().productos.find(x => normalizar(x.nombre) === normalizar(nombre));
      anadirACompra(compra, desp?.nombre ?? nombre, desp?.categoria ?? reconocer(nombre).categoria, texto(o.para, 'para qué', 120) || null);
      escribir(enDatos('compra.json'), compra);
      return json(res, 201, compra);
    }
    if (b === 'items' && c && metodo === 'PUT') {
      const item = compra.items.find(i => i.id === c);
      if (!item) return json(res, 404, { error: 'Eso ya no está en la lista.' });
      const o = cuerpoJson();
      item.tachado = siNo(o.tachado);
      if (item.tachado) {
        // Al tachar, pasa a «Tengo» en la despensa (brief 7.6).
        const despensa = leerDespensa();
        const p = despensa.productos.find(x => normalizar(x.nombre) === normalizar(item.nombre));
        if (p) { if (p.estado === 'acabo') p.estado = 'tengo'; }
        else despensa.productos.push({ id: idNuevo('productos', slug(item.nombre), despensa.productos.map(x => x.id)), nombre: item.nombre, categoria: despensa.categorias.includes(item.categoria) ? item.categoria : 'Otros', estado: 'tengo' });
        escribir(enDatos('despensa.json'), despensa);
      }
      escribir(enDatos('compra.json'), compra);
      return json(res, 200, compra);
    }
    if (b === 'desde-plan' && metodo === 'POST') {
      // Lo que piden las recetas de la semana menos lo que está en Siempre o Tengo (estrategia 5.4 bis, punto 2).
      const lunes = lunesDe(fecha(cuerpoJson().desde));
      const plan = leerPlan();
      const despensa = leerDespensa();
      let anadidos = 0, recetasSemana = 0;
      const vistas = new Set<string>();
      for (const f of diasDeSemana(lunes)) for (const comida of Object.values(plan.dias[f] ?? {})) {
        if (vistas.has(comida.receta)) continue;
        vistas.add(comida.receta);
        const r = leerReceta(comida.receta);
        if (!r) continue;
        recetasSemana++;
        for (const i of r.ingredientes) {
          if (i.opcional || !i.producto) continue;
          const p = despensa.productos.find(x => normalizar(x.nombre) === normalizar(i.producto!));
          if (p && p.estado !== 'acabo') continue;
          if (anadirACompra(compra, i.producto, p?.categoria ?? reconocer(i.nombre).categoria, r.nombre)) anadidos++;
        }
      }
      escribir(enDatos('compra.json'), compra);
      return json(res, 200, { anadidos, recetas: recetasSemana, compra });
    }
    if (b === 'quitar-tachado' && metodo === 'POST') {
      compra.items = compra.items.filter(i => !i.tachado);
      escribir(enDatos('compra.json'), compra);
      return json(res, 200, compra);
    }
  }

  return json(res, 404, { error: 'No existe.' });
}
