// Pasa lo leído de los JSON (origen.ts) a una base recién creada. Nada se inventa: lo que no tiene dónde ir se
// apunta como aviso o como campo sin columna.
import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { normalizar, slug } from '../almacen.ts';
import { ahoraUTC } from './migraciones.ts';
import { uuidDe } from './uuids.ts';
import type { Objeto, Origen } from './origen.ts';

export type Informe = { avisos: string[]; sinColumna: string[] };

const JSON_RECETA = ['equipo', 'reglas', 'avisos', 'por_que', 'secciones', 'notas', 'historial', 'fuente'];
export const CAMPOS_RECETA = ['usuario', 'nombre', 'momento', 'momento_original', 'categoria', 'estado', 'estado_original', 'nota_estado', 'version', 'raciones', 'prep_min', 'coccion_min', 'dificultad', 'resumen', 'importada'];
export const CAMPOS_INGREDIENTE = ['grupo', 'nombre', 'gramos', 'medida', 'alimento'];
const PROCEDENCIA_DE: Record<string, string> = { 'Creada con Claude': 'recetario_ia', 'Desde capturas': 'capturas' };

/** Un momento en el formato común. Un día suelto vale como las 00:00; si no se entiende, la fecha de reserva. */
export function momento(v: unknown, reserva: Date): string {
  if (typeof v === 'string' && v) {
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00Z` : v);
    if (!Number.isNaN(d.getTime())) return ahoraUTC(d);
  }
  return ahoraUTC(reserva);
}

/** Un momento opcional: en UTC sin milisegundos si se entiende; si falta o no se entiende, null. */
export const utcONull = (v: unknown): string | null =>
  (typeof v === 'string' && v && !Number.isNaN(Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00Z` : v)) ? momento(v, new Date(0)) : null);

/** Ids de la base (migración 002): UUID estable a partir del id de los JSON. */
export const idReceta = (slug: unknown) => uuidDe('recetas', String(slug));
export const idProducto = (slug: unknown) => uuidDe('productos', String(slug));
export const idCompra = (id: unknown) => uuidDe('compras', String(id));
export const idCocinada = (id: unknown) => uuidDe('cocinadas', String(id));

const fijos = (creado: string, actualizado: string, procedencia: string, ref: string | null, borrado: string | null = null) => ({
  creado_en: creado < actualizado ? creado : actualizado, creado_por: 'importado',
  actualizado_en: actualizado, actualizado_por: 'importado',
  borrado_en: borrado, procedencia, procedencia_ref: ref,
});

export function importar(db: DatabaseSync, o: Origen): Informe {
  const informe: Informe = { avisos: [], sinColumna: [] };
  const insertar = (tabla: string, fila: Objeto) => {
    const columnas = Object.keys(fila);
    const valores = columnas.map(c => { const v = fila[c]; return (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v) as SQLInputValue; });
    db.prepare(`INSERT INTO ${tabla} (${columnas.join(', ')}) VALUES (${columnas.map(() => '?').join(', ')})`).run(...valores);
  };
  const texto = (v: unknown) => (v === undefined || v === null ? null : JSON.stringify(v));
  const elegir = (x: Objeto, campos: string[]) => Object.fromEntries(campos.map(c => [c, x[c]]));
  const revisar = (donde: string, x: Objeto, conocidos: string[]) => {
    for (const k of Object.keys(x)) if (!conocidos.includes(k)) informe.sinColumna.push(`${donde}: ${k}`);
  };
  const apuntarId = db.prepare('INSERT OR IGNORE INTO ids_usados (clase, id) VALUES (?, ?)');

  db.exec('BEGIN');
  try {
    // ---- Productos (con su etiqueta) ----
    const productos = new Map<string, string>(); // nombre normalizado → id
    const idsProducto = new Set<string>();
    const etiquetas = new Map(Object.entries(o.etiquetas?.datos ?? {}).map(([n, e]) => [normalizar(n), { nombre: n, e }]));
    const nuevoProducto = (p: Objeto, ref: string, fecha: Date) => {
      let pid = String(p.id);
      if (idsProducto.has(pid)) { informe.avisos.push(`Producto con id repetido «${pid}»: el segundo recibe uno nuevo.`); pid = `${pid}-${randomUUID().slice(0, 4)}`; }
      idsProducto.add(pid);
      const clave = normalizar(String(p.nombre));
      const et = etiquetas.get(clave);
      etiquetas.delete(clave);
      if (et) revisar(`etiqueta ${et.nombre}`, et.e, ['proteina', 'azucar', 'g_por']);
      if (et?.e.g_por) revisar(`etiqueta ${et.nombre} g_por`, et.e.g_por, ['cda']);
      const cuando = momento(null, fecha);
      insertar('productos', {
        id: idProducto(pid), slug: pid, ...elegir(p, ['nombre', 'categoria', 'estado']),
        proteina_100g: et?.e.proteina, azucar_100g: et?.e.azucar, g_cda: et?.e.g_por?.cda,
        ...fijos(cuando, cuando, 'importado_json', ref),
      });
      if (!productos.has(clave)) productos.set(clave, pid);
      apuntarId.run('productos', pid);
    };
    for (const p of o.despensa?.datos.productos ?? []) {
      revisar(`despensa ${p.id}`, p, ['id', 'nombre', 'categoria', 'estado']);
      nuevoProducto(p, o.despensa!.ruta, o.despensa!.fecha);
    }
    for (const { nombre } of [...etiquetas.values()]) {
      informe.avisos.push(`La etiqueta «${nombre}» no tenía producto en la despensa: se crea como «Se acabó» en «Otros».`);
      nuevoProducto({ id: slug(nombre) || randomUUID(), nombre, categoria: 'Otros', estado: 'acabo' }, o.etiquetas!.ruta, o.etiquetas!.fecha);
    }
    const productoDe = (nombre: unknown) => { const pid = typeof nombre === 'string' ? productos.get(normalizar(nombre)) : undefined; return pid ? idProducto(pid) : null; };

    // ---- Recetas, activas y de la papelera ----
    const nombres = new Map<string, string>(); // id → nombre
    const fotosVistas = new Set<string>();
    const ponerFoto = (fila: Objeto, ruta: string) => {
      const a = o.fotos.get(ruta);
      fotosVistas.add(ruta);
      insertar('receta_fotos', { id: randomUUID(), ...fila, ruta, bytes: a?.bytes, sha256: a ? createHash('sha256').update(a.contenido).digest('hex') : null });
    };
    const todas = [
      ...o.recetas.map(s => ({ ...s, borradaEn: null as Date | null })),
      ...[...o.borradas].sort((a, b) => b.borradaEn.getTime() - a.borradaEn.getTime()), // de la papelera, la más reciente primero
    ];
    for (const s of todas) {
      const r = s.datos;
      const rid = String(r.id);
      if (nombres.has(rid)) { informe.avisos.push(`Hay otra copia de la receta «${rid}» en ${s.ruta}: no entra (el id ya está).`); continue; }
      nombres.set(rid, String(r.nombre));
      revisar(s.ruta, r, ['id', 'compartida_con', 'origen', 'editada', 'ingredientes', 'pasos', 'versiones', 'fotos', 'actualizado', ...CAMPOS_RECETA, ...JSON_RECETA]);
      const actualizado = momento(r.actualizado, s.fecha);
      const creado = momento(r.importada ?? r.versiones?.[0]?.fecha ?? r.fotos?.[0]?.fecha, new Date(actualizado));
      const procedencia = PROCEDENCIA_DE[r.origen] ?? (r.fuente?.archivo ? 'importado_md' : 'manual');
      if (!PROCEDENCIA_DE[r.origen] && r.origen !== 'Mía') informe.avisos.push(`Origen desconocido en «${rid}»: entra como «manual».`);
      const ref = r.fuente?.archivo ?? r.fuente?.origen ?? null;
      const borrado = s.borradaEn ? ahoraUTC(s.borradaEn) : null;
      const comun = fijos(creado, actualizado, procedencia, ref, borrado);
      insertar('recetas', {
        id: idReceta(rid), slug: rid, ...elegir(r, CAMPOS_RECETA), importada: utcONull(r.importada), compartida_con: JSON.stringify(r.compartida_con ?? []), editada: !!r.editada,
        ...Object.fromEntries(JSON_RECETA.map(c => [c, texto(r[c])])), ...comun,
      });
      apuntarId.run('recetas', rid);
      const uid = idReceta(rid);
      if (r.importada && !utcONull(r.importada)) informe.avisos.push(`«${rid}»: la fecha de importación no se entiende y queda vacía.`);

      (r.ingredientes ?? []).forEach((i: Objeto, n: number) => {
        revisar(`${s.ruta} ingrediente ${n + 1}`, i, [...CAMPOS_INGREDIENTE, 'gramos_aprox', 'ml', 'opcional', 'producto']);
        insertar('receta_ingredientes', {
          id: randomUUID(), receta_id: uid, orden: n + 1, ...elegir(i, CAMPOS_INGREDIENTE),
          gramos_aprox: !!i.gramos_aprox, ml: !!i.ml, opcional: !!i.opcional,
          producto_id: productoDe(i.producto), producto_nombre: i.producto, ...comun,
        });
      });
      (r.pasos ?? []).forEach((p: Objeto, n: number) => {
        revisar(`${s.ruta} paso ${n + 1}`, p, ['texto']);
        insertar('receta_pasos', { id: randomUUID(), receta_id: uid, orden: n + 1, texto: p.texto, ...comun });
      });
      for (const v of r.versiones ?? []) {
        revisar(`${s.ruta} versión`, v, ['version', 'fecha', 'cambio', 'receta']);
        const cuando = momento(v.fecha, s.fecha);
        insertar('receta_versiones', { id: randomUUID(), receta_id: uid, ...elegir(v, ['version', 'cambio']), fecha: utcONull(v.fecha), receta: JSON.stringify(v.receta), ...fijos(cuando, cuando, procedencia, ref, borrado) });
      }
      (r.fotos ?? []).forEach((f: Objeto, n: number) => {
        revisar(`${s.ruta} foto`, f, ['archivo', 'fecha', 'portada', 'fuente']);
        const cuando = momento(f.fecha, s.fecha);
        const ruta = `fotos/${rid}/${f.archivo}`;
        if (!o.fotos.has(ruta)) informe.avisos.push(`Falta el archivo ${ruta}: la foto entra sin tamaño ni huella.`);
        ponerFoto({ receta_id: uid, orden: n + 1, archivo: f.archivo, fecha: utcONull(f.fecha), portada: !!f.portada, es_captura: !!f.fuente, ...fijos(cuando, cuando, procedencia, ref, borrado) }, ruta);
      });
    }

    // Fotos quitadas (papelera/fotos/<receta>-<archivo>): entran como borradas.
    for (const [ruta, a] of o.fotos) {
      if (fotosVistas.has(ruta)) continue;
      const m = /^papelera\/fotos\/(.+)-([a-f0-9]{12}\.(?:jpg|png|webp))$/.exec(ruta);
      if (!m || !nombres.has(m[1])) { informe.avisos.push(`Foto sin receta que la cite, no entra en la base: ${ruta}`); continue; }
      const cuando = ahoraUTC(a.fecha);
      ponerFoto({ receta_id: idReceta(m[1]), orden: 0, archivo: m[2], fecha: null, portada: false, es_captura: false, ...fijos(cuando, cuando, 'importado_json', ruta, cuando) }, ruta);
    }

    // ---- Plan ----
    for (const [fecha, comidas] of Object.entries(o.plan?.datos.dias ?? {})) {
      for (const [m, c] of Object.entries(comidas)) {
        revisar(`plan ${fecha} ${m}`, c, ['receta', 'escala']);
        const cuando = ahoraUTC(o.plan!.fecha);
        if (!nombres.has(c.receta)) informe.avisos.push(`El plan del ${fecha} cita una receta que no está: «${c.receta}».`);
        insertar('plan_comidas', { id: randomUUID(), fecha, momento: m, receta_id: idReceta(c.receta), receta_nombre: nombres.get(c.receta), escala: c.escala, ...fijos(cuando, cuando, 'importado_json', o.plan!.ruta) });
      }
    }

    // ---- Compra ----
    (o.compra?.datos.items ?? []).forEach((i, n) => {
      revisar(`compra ${i.id}`, i, ['id', 'nombre', 'categoria', 'para', 'tachado']);
      const cuando = ahoraUTC(o.compra!.fecha);
      insertar('compras', { id: idCompra(i.id), orden: n + 1, nombre: i.nombre, categoria: i.categoria, producto_id: productoDe(i.nombre), para: JSON.stringify(i.para ?? []), tachado: !!i.tachado, ...fijos(cuando, cuando, 'importado_json', o.compra!.ruta) });
    });

    // ---- «Cómo me salió» y favoritas ----
    for (const p of o.personal) {
      revisar(p.ruta, p.datos as Objeto, ['favoritas', 'hechas']);
      (p.datos.favoritas ?? []).forEach((rid, n) => {
        const cuando = ahoraUTC(p.fecha);
        insertar('favoritas', { id: randomUUID(), usuario: p.usuario, receta_id: idReceta(rid), orden: n + 1, ...fijos(cuando, cuando, 'importado_json', p.ruta) });
      });
      for (const h of p.datos.hechas ?? []) {
        const campos = ['version', 'fecha', 'escala', 'estrellas', 'cambie', 'salio', 'proxima', 'foto'];
        revisar(`${p.ruta} hecha ${h.id}`, h, ['id', 'receta', 'chips', ...campos]);
        const cuando = momento(h.fecha, p.fecha);
        insertar('cocinadas', { id: idCocinada(h.id), usuario: p.usuario, receta_id: idReceta(h.receta), ...elegir(h, campos), fecha: cuando, chips: JSON.stringify(h.chips ?? []), ...fijos(cuando, cuando, 'importado_json', p.ruta) });
      }
    }

    // ---- Chat ----
    for (const c of o.chats) {
      c.datos.forEach((m, n) => {
        const campos = ['rol', 'texto', 'hipotesis', 'paso', 'version', 'fecha'];
        revisar(`${c.ruta} mensaje ${n + 1}`, m, ['propuesta', ...campos]);
        const cuando = momento(m.fecha, c.fecha);
        insertar('chat_mensajes', { id: randomUUID(), usuario: c.usuario, receta_id: idReceta(c.receta), orden: n + 1, ...elegir(m, campos), fecha: utcONull(m.fecha), propuesta: texto(m.propuesta), ...fijos(cuando, cuando, 'importado_json', c.ruta) });
      });
    }

    // ---- Uso de IA ----
    (o.consumo?.datos ?? []).forEach((l, n) => {
      revisar(`consumo línea ${n + 1}`, l, ['fecha', 'dia', 'app', 'tarea', 'proveedor', 'modelo', 'tokens_entrada', 'tokens_salida', 'ok', 'ms', 'motivo']);
      const fin = momento(l.fecha, o.consumo!.fecha);
      const inicio = ahoraUTC(new Date(Date.parse(l.fecha) - (l.ms ?? 0)));
      insertar('ejecuciones_ia', {
        id: randomUUID(), para_que: l.tarea, proveedor: l.proveedor, modelo: l.modelo, tokens_entrada: l.tokens_entrada, tokens_salida: l.tokens_salida,
        coste_usd: null, empezo_en: inicio, termino_en: fin, ms: l.ms, ok: !!l.ok, motivo: l.motivo, ...fijos(fin, fin, 'importado_json', `${o.consumo!.ruta}#${n + 1}`),
      });
    });

    for (const clase of ['recetas', 'productos'] as const) for (const usado of o.idsUsados?.datos[clase] ?? []) apuntarId.run(clase, usado);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return informe;
}
