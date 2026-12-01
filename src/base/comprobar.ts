// Comprueba la importación: rehace desde la base lo que había en los JSON y lo compara campo a campo.
// Devuelve solo dónde hay diferencias, nunca el contenido.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { DatabaseSync } from 'node:sqlite';
import { normalizar } from '../almacen.ts';
import { CAMPOS_INGREDIENTE, CAMPOS_RECETA, idCocinada, idCompra, idReceta, momento, utcONull } from './importar.ts';
import type { Objeto, Origen } from './origen.ts';

const ORIGEN_DE: Record<string, string> = { recetario_ia: 'Creada con Claude', capturas: 'Desde capturas', importado_md: 'Mía', manual: 'Mía' };

/** Iguala «no está», `null` y lista vacía, que en los JSON quieren decir lo mismo. */
function limpiar(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(limpiar);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, limpiar(x)]).filter(([, x]) => x !== null && x !== undefined && !(Array.isArray(x) && !x.length)));
}

export function recetaDesdeBase(db: DatabaseSync, f: Objeto): Objeto {
  const hijos = (tabla: string, orden: string) => db.prepare(`SELECT * FROM ${tabla} WHERE receta_id = ? ${tabla === 'receta_fotos' ? "AND (borrado_en IS NULL OR ruta NOT LIKE 'papelera/%') " : ''}ORDER BY ${orden}`).all(f.id) as Objeto[];
  const json = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : null);
  const elegir = (x: Objeto, campos: string[]) => Object.fromEntries(campos.map(c => [c, x[c]]));
  return {
    id: f.slug, ...elegir(f, CAMPOS_RECETA), origen: ORIGEN_DE[f.procedencia], editada: !!f.editada,
    ...Object.fromEntries(['compartida_con', 'equipo', 'reglas', 'avisos', 'por_que', 'secciones', 'notas', 'historial', 'fuente'].map(c => [c, json(f[c])])),
    actualizado: f.actualizado_en,
    ingredientes: hijos('receta_ingredientes', 'orden').map(i => ({ ...elegir(i, CAMPOS_INGREDIENTE), gramos_aprox: !!i.gramos_aprox, ml: !!i.ml, opcional: !!i.opcional, producto: i.producto_nombre })),
    pasos: hijos('receta_pasos', 'orden').map(p => ({ texto: p.texto })),
    versiones: hijos('receta_versiones', 'rowid').map(v => ({ version: v.version, fecha: v.fecha, cambio: v.cambio, receta: json(v.receta) })),
    fotos: hijos('receta_fotos', 'orden').map(x => ({ archivo: x.archivo, fecha: x.fecha, portada: !!x.portada, ...(x.es_captura ? { fuente: true } : {}) })),
  };
}

export function comprobar(db: DatabaseSync, o: Origen): string[] {
  const mal: string[] = [];
  const filas = (sql: string, ...v: string[]) => db.prepare(sql).all(...v) as Objeto[];
  const igual = (donde: string, esperado: unknown, real: unknown) => {
    const suelto = (v: unknown) => (v === undefined || (Array.isArray(v) && !v.length) ? null : limpiar(v));
    if (!isDeepStrictEqual(suelto(real), suelto(esperado))) mal.push(donde);
  };

  const vistas = new Set<string>();
  const todas = [...o.recetas, ...[...o.borradas].sort((a, b) => b.borradaEn.getTime() - a.borradaEn.getTime())];
  for (const s of todas) {
    const r = s.datos;
    if (vistas.has(r.id)) continue;
    vistas.add(r.id);
    const [f] = filas('SELECT * FROM recetas WHERE slug = ?', r.id);
    if (!f) { mal.push(`${s.ruta}: no está en la base`); continue; }
    const real = recetaDesdeBase(db, f);
    const esperado = {
      ...r, editada: !!r.editada, actualizado: momento(r.actualizado, s.fecha), importada: utcONull(r.importada),
      versiones: (r.versiones ?? []).map((v: Objeto) => ({ ...v, fecha: utcONull(v.fecha) })),
      ingredientes: (r.ingredientes ?? []).map((i: Objeto) => ({ ...i, gramos_aprox: !!i.gramos_aprox, ml: !!i.ml, opcional: !!i.opcional })),
      fotos: (r.fotos ?? []).map((x: Objeto) => { const { fuente, ...resto } = x; return { ...resto, fecha: utcONull(x.fecha), portada: !!x.portada, ...(fuente ? { fuente: true } : {}) }; }),
    };
    for (const campo of new Set([...Object.keys(esperado), ...Object.keys(real)])) igual(`${s.ruta}: ${campo}`, (esperado as Objeto)[campo], real[campo]);
  }
  igual('recetas: sobran o faltan filas', vistas.size, filas('SELECT id FROM recetas').length);

  const productos = new Map(filas('SELECT * FROM productos').map(p => [p.slug, p]));
  for (const p of o.despensa?.datos.productos ?? []) {
    const f = productos.get(p.id);
    igual(`despensa: ${p.id}`, [p.nombre, p.categoria, p.estado], f ? [f.nombre, f.categoria, f.estado] : null);
  }
  for (const [nombre, e] of Object.entries(o.etiquetas?.datos ?? {})) {
    const f = [...productos.values()].find(x => normalizar(x.nombre) === normalizar(nombre));
    igual(`etiqueta: ${nombre}`, [e.proteina, e.azucar, e.g_por?.cda ?? null], f ? [f.proteina_100g, f.azucar_100g, f.g_cda] : null);
  }

  for (const f of filas('SELECT * FROM receta_fotos')) {
    const a = o.fotos.get(f.ruta);
    igual(`foto ${f.ruta}`, a ? [a.bytes, createHash('sha256').update(a.contenido).digest('hex')] : [null, null], [f.bytes, f.sha256]);
  }
  const usados = new Set(filas('SELECT clase, id FROM ids_usados').map(f => `${f.clase}/${f.id}`));
  for (const clase of ['recetas', 'productos'] as const) for (const id of o.idsUsados?.datos[clase] ?? []) if (!usados.has(`${clase}/${id}`)) mal.push(`ids usados: ${clase}/${id}`);

  igual('compra', (o.compra?.datos.items ?? []).map(i => ({ ...i, id: idCompra(i.id), tachado: !!i.tachado })),
    filas('SELECT * FROM compras ORDER BY orden').map(i => ({ id: i.id, nombre: i.nombre, categoria: i.categoria, para: JSON.parse(i.para), tachado: !!i.tachado })));

  const dias: Objeto = {};
  for (const c of filas('SELECT * FROM plan_comidas')) (dias[c.fecha] ??= {})[c.momento] = { receta: c.receta_id, escala: c.escala };
  const planJson = Object.entries(o.plan?.datos.dias ?? {}).filter(([, m]) => Object.keys(m).length)
    .map(([f, m]) => [f, Object.fromEntries(Object.entries(m as Objeto).map(([k, c]) => [k, { ...c, receta: idReceta(c.receta) }]))]);
  igual('plan', Object.fromEntries(planJson), dias);

  for (const p of o.personal) {
    igual(`${p.ruta}: favoritas`, (p.datos.favoritas ?? []).map(idReceta), filas('SELECT receta_id FROM favoritas WHERE usuario = ? ORDER BY orden', p.usuario).map(f => f.receta_id));
    igual(`${p.ruta}: hechas`, (p.datos.hechas ?? []).map(h => ({ ...h, id: idCocinada(h.id), receta: idReceta(h.receta), fecha: momento(h.fecha, p.fecha) })), filas('SELECT * FROM cocinadas WHERE usuario = ? ORDER BY rowid', p.usuario)
      .map(h => ({ id: h.id, receta: h.receta_id, version: h.version, fecha: h.fecha, escala: h.escala, estrellas: h.estrellas, chips: JSON.parse(h.chips), cambie: h.cambie, salio: h.salio, proxima: h.proxima, foto: h.foto })));
  }
  for (const c of o.chats) {
    igual(c.ruta, c.datos.map(m => ({ ...m, fecha: utcONull(m.fecha) })), filas('SELECT * FROM chat_mensajes WHERE usuario = ? AND receta_id = ? ORDER BY orden', c.usuario, idReceta(c.receta))
      .map(m => ({ rol: m.rol, texto: m.texto, hipotesis: m.hipotesis, propuesta: m.propuesta ? JSON.parse(m.propuesta) : null, paso: m.paso, version: m.version, fecha: m.fecha })));
  }
  igual('consumo de IA', (o.consumo?.datos ?? []).map(l => [l.tarea, l.modelo, l.tokens_entrada, l.tokens_salida, !!l.ok, l.ms, l.motivo ?? null]),
    filas('SELECT * FROM ejecuciones_ia ORDER BY rowid').map(l => [l.para_que, l.modelo, l.tokens_entrada, l.tokens_salida, !!l.ok, l.ms, l.motivo]));
  return mal;
}
