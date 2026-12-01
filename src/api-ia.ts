// Rutas de IA. La IA propone; nada se guarda en las recetas sin un toque tuyo.
//   GET    /api/ia/estado                       uso de hoy
//   POST   /api/ia/crear                        borrador de receta nueva
//   GET    /api/chat/<receta>                   conversación guardada
//   POST   /api/chat/<receta>  {mensaje, escala, paso}
//   DELETE /api/chat/<receta>
//   POST   /api/ia/sugerencias/<receta>         propuesta desde «Cómo me salió»
//   POST   /api/capturas                        sube una captura (imagen) y devuelve su id
//   POST   /api/ia/capturas  {ids}              la receta de las capturas, tal cual, y sugerencias aparte
//   GET    /api/ia/trabajo/<número>             cómo va un pedido hecho con la cabecera X-Trabajo
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { z } from 'zod';
import { config, ruta } from './config.ts';
import { enDatos, escribir, escribirArchivo, hoyISO, leer, listarJson, normalizar, slug } from './almacen.ts';
import { conBloqueo } from './bloqueo.ts';
import { consultar, idTrabajo } from './trabajos.ts';
import { reconocer } from './ingredientes.ts';
import { ErrorDatos, id, lista, numero, opcion, siNo, texto } from './validar.ts';
import { ErrorIA, estadoIA, pedir } from './ia/index.ts';
import { CapturasIA, ChatIA, RecetaIA, SugerenciasIA, type TIngredienteIA, type TPropuesta, type TRecetaIA } from './ia/esquemas.ts';
import { PREFIJO_AVISO, avisoReglas, problemaReglas, revisar } from './reglas.ts';
import { pautasTexto } from './pautas.ts';
// @ts-ignore: módulo JavaScript compartido con el navegador
import { escalarIngrediente } from '../public/js/escalar.js';
// @ts-ignore: módulo JavaScript compartido con el navegador
import { sugerenciaValida } from '../public/js/sugerencias.js';

type Ayudas = {
  json: (res: ServerResponse, estado: number, datos: unknown) => void;
  cuerpoJson: () => Record<string, unknown>;
  cuerpoBinario: () => Buffer;
  tipoImagen: (b: Buffer) => string | null;
};

const usuarioDatos = (u: string) => u;
const leerReceta = (rid: string) => leer<any>(enDatos('recetas', `${id(rid, 'receta')}.json`), null);
const archivoChat = (u: string, rid: string) => enDatos('chats', slug(usuarioDatos(u)), `${rid}.json`);
const carpetaCapturas = () => enDatos('capturas-tmp');
const leerTexto = (clave: string) => { try { return readFileSync(ruta(clave), 'utf8'); } catch { return ''; } };

// ---- Contexto que recibe el modelo (todo marcado como «Datos») ----

const bloque = (titulo: string, contenido: string) => (contenido.trim() ? `## Datos: ${titulo}\n${contenido.trim()}\n\n` : '');

function recetaCompacta(r: any, escala = 1) {
  return JSON.stringify({
    nombre: r.nombre, version: r.version, raciones: r.raciones ? Math.round(r.raciones * escala * 10) / 10 : null, escala,
    equipo: r.equipo, prep_min: r.prep_min, coccion_min: r.coccion_min,
    ingredientes: (r.ingredientes ?? []).map((i: any) => {
      const e = escalarIngrediente(i, escala);
      return { nombre: i.nombre, cantidad: [e.gramos, e.medida].filter(Boolean).join(' · ') || null, opcional: i.opcional || undefined, grupo: i.grupo || undefined };
    }),
    pasos: (r.pasos ?? []).map((p: any, n: number) => `${n + 1}. ${p.texto}`),
    avisos: r.avisos, por_que: (r.por_que ?? []).slice(0, 8), notas: r.notas,
    secciones: (r.secciones ?? []).filter((s: any) => /problema|riesgo|pendiente/i.test(s.titulo)).map((s: any) => `${s.titulo}: ${s.texto}`),
  }, null, 1);
}

function despensaTexto(soloEnCasa = true) {
  const d = leer<any>(enDatos('despensa.json'), { productos: [] });
  return d.productos.filter((p: any) => !soloEnCasa || p.estado !== 'acabo').map((p: any) => `- ${p.nombre} (${p.estado === 'siempre' ? 'siempre' : 'tengo'})`).join('\n');
}

const reglasYAprendizajes = () => bloque('mis reglas', leerTexto('reglas')) + bloque('aprendizajes', leerTexto('aprendizajes'));

// ---- Lo que devuelve la IA, listo para la app ----

/** Ingredientes de la IA con producto de despensa y alimento de la tabla. */
const conProducto = (ings: TIngredienteIA[]) => ings.map(i => {
  const r = reconocer(i.nombre);
  return { ...i, gramos_aprox: false, ml: false, producto: r.producto, alimento: r.alimento };
});

function borradorDe(b: TRecetaIA, origen: string) {
  const avisos = [...b.avisos];
  const aviso = avisoReglas(b.ingredientes);
  if (aviso && !avisos.some(a => a.startsWith(PREFIJO_AVISO))) avisos.unshift(aviso);
  return { ...b, ingredientes: conProducto(b.ingredientes), pasos: b.pasos.map(texto => ({ texto })), avisos, origen, estado: 'Por probar' };
}

const propuestaLista = (p: TPropuesta | null) => (p ? { ...p, ingredientes: conProducto(p.ingredientes), pasos: p.pasos.map(texto => ({ texto })) } : null);

/** La receta copiada de las fotos: no se cambia nada; solo se avisa. Las sugerencias que no valen se descartan. */
function copiaDe(r: z.infer<typeof CapturasIA>, origen: string) {
  const { ingredientes, ...resto } = r.receta;
  const avisos = r.no_visible.length ? [`No se leía en las fotos: ${r.no_visible.join(', ')}.`.slice(0, 500)] : [];
  const prohibidos = [...new Set(revisar(ingredientes).prohibidos.map(x => x.nombre))];
  if (prohibidos.length) avisos.unshift(`Así no se puede guardar: lleva ${prohibidos.join(', ')} (tu regla). Acepta una sugerencia o cámbialo con «Editar».`);
  const borrador = borradorDe({ ...resto, ingredientes, por_que: [], avisos } as unknown as TRecetaIA, origen);
  return {
    receta: { ...borrador, ingredientes: borrador.ingredientes.map((i, n) => ({ ...i, ml: ingredientes[n].ml })) },
    no_visible: r.no_visible,
    sugerencias: r.sugerencias
      .filter(s => sugerenciaValida(s, ingredientes) && !(s.nuevo && problemaReglas([s.nuevo])))
      .map(s => ({ ...s, nuevo: s.nuevo ? conProducto([s.nuevo])[0] : null })),
  };
}

const comprobarReceta = (r: TRecetaIA) => problemaReglas(r.ingredientes);
const comprobarPropuesta = (r: { propuesta: TPropuesta | null }) => (r.propuesta ? problemaReglas(r.propuesta.ingredientes) : null);

// ---- Rutas ----

export async function atenderIA(req: IncomingMessage, res: ServerResponse, usuario: string, partes: string[], ay: Ayudas): Promise<void> {
  const metodo = req.method ?? 'GET';
  const [, a, b, c] = partes;
  try {
    if (a === 'ia' && b === 'estado' && metodo === 'GET') return ay.json(res, 200, estadoIA());

    if (a === 'ia' && b === 'trabajo' && c && metodo === 'GET') {
      const t = consultar(idTrabajo(c), usuario);
      return t ? ay.json(res, 200, t) : ay.json(res, 404, { error: 'Ese pedido no está.' });
    }

    if (a === 'ia' && b === 'crear' && metodo === 'POST') {
      const o = ay.cuerpoJson();
      const momento = opcion(o.momento, 'El momento', config.recetas.momentos, true);
      const categoria = opcion(o.categoria, 'La categoría', config.recetas.categorias, true); // sin categoría: Claude la elige del texto
      const ingredientes = lista(o.ingredientes, 'Los ingredientes', 30, x => texto(x, 'un ingrediente', 80, true));
      const tiempo = numero(o.tiempo_max, 'El tiempo máximo', 5, 240);
      const raciones = numero(o.raciones, 'Las raciones', 1, 50); // sin raciones: las del texto o, si no dice, 2
      const idea = texto(o.idea, 'la idea', 4000);
      const adaptar = o.adaptar === undefined ? true : siNo(o.adaptar); // false: la receta tal cual, sin cambiar ingredientes por mis reglas
      const seguir = siNo(o.seguir_pautas) && pautasTexto() !== '';
      const ejemplos = listarJson(enDatos('recetas')).map(f => leer<any>(f, null)).filter(r => r && (!categoria || r.categoria === categoria) && r.ingredientes?.length).slice(0, 3);
      const casa = siNo(o.usar_casa) ? despensaTexto() : '';
      const pide = [
        idea ? `Lo que pido, con mis palabras (manda sobre los ajustes de abajo si dicen algo distinto):
${idea}` : '',
        categoria ? `Categoría: ${categoria}.` : 'Categoría: la que mejor encaje con lo que pido.', momento ? `Momento: ${momento}.` : 'Momento: el que mejor encaje.',
        raciones ? `Raciones: ${raciones}.` : 'Raciones: las que diga lo que pido; si no dice, 2.', tiempo ? `Tiempo máximo (preparación + cocción): ${tiempo} min.` : '',
        ingredientes.length ? `Usar lo que tengo en casa, sobre todo: ${ingredientes.join(', ')}.` : '',
        casa && adaptar ? 'Ten en cuenta lo que hay en mi despensa. Lo que pido con mis palabras manda; dentro de eso, prioriza lo que tengo y avisa en «avisos» de lo que haya que comprar: «Necesitas comprar: …».' : '',
        casa && !adaptar ? 'No cambies la receta por lo que haya en casa; solo di en «avisos» qué tengo que comprar: «Necesitas comprar: …».' : '',
        adaptar ? '' : 'NO adaptes la receta a mis reglas: respeta los ingredientes y pasos que pido tal cual. Si algo choca con mis reglas, no lo cambies: avísalo en «avisos».',
        seguir ? 'Que siga mis pautas.' : '',
      ].filter(Boolean).join('\n');
      const textoIA = reglasYAprendizajes()
        + bloque('mis recetas de esta categoría (ejemplo de estilo)', ejemplos.map(r => recetaCompacta(r)).join('\n\n'))
        + (ingredientes.length || casa ? bloque('lo que hay en mi despensa', casa || despensaTexto()) : '')
        + (seguir ? bloque('mis pautas', pautasTexto()) : '')
        + `## Lo que pido\n${pide}\n`;
      const r = await pedir({ tarea: 'crear', texto: textoIA, esquema: RecetaIA, comprobar: adaptar ? comprobarReceta : undefined });
      return ay.json(res, 200, { borrador: borradorDe(r, 'Creada con Claude') });
    }

    if (a === 'chat' && b) {
      const r = leerReceta(b);
      if (!r) return ay.json(res, 404, { error: 'Esa receta no existe.' });
      const archivo = archivoChat(usuario, r.id);
      const mensajes = leer<any[]>(archivo, []);
      if (metodo === 'GET') return ay.json(res, 200, { mensajes });
      if (metodo === 'DELETE') { conBloqueo(() => escribir(archivo, [])); return ay.json(res, 200, { mensajes: [] }); }
      if (metodo === 'POST') {
        const o = ay.cuerpoJson();
        const mensaje = texto(o.mensaje, 'el mensaje', 1500, true);
        const escala = numero(o.escala, 'La escala', 0.25, 10) ?? 1;
        const paso = numero(o.paso, 'El paso', 1, 100);
        const hechas = leer<any>(enDatos('personal', `${slug(usuarioDatos(usuario))}.json`), { hechas: [] }).hechas
          .filter((h: any) => h.receta === r.id).slice(-3)
          .map((h: any) => `- ${h.fecha.slice(0, 10)} · v${h.version} · ${h.estrellas}/5 · ${[h.chips?.join(', '), h.cambie && `cambió: ${h.cambie}`, h.salio && `salió: ${h.salio}`, h.proxima && `próxima: ${h.proxima}`].filter(Boolean).join(' · ')}`).join('\n');
        const historia = mensajes.slice(-10).map(m => `${m.rol === 'yo' ? 'Yo' : 'Chef'}: ${m.texto}`).join('\n');
        const textoIA = reglasYAprendizajes()
          + bloque(`la receta${escala !== 1 ? ` (la está haciendo a ${escala}×)` : ''}`, recetaCompacta(r, escala))
          + bloque('lo que hay en mi despensa', despensaTexto())
          + bloque('mis pautas', pautasTexto())
          + bloque('cómo me salió otras veces', hechas)
          + bloque('conversación anterior', historia)
          + `## Lo que pido\n${paso ? `(Va por el paso ${paso}.) ` : ''}${mensaje}\n`;
        const respuesta = await pedir({ tarea: 'chat', texto: textoIA, esquema: ChatIA, comprobar: comprobarPropuesta });
        // Mientras contestaba el modelo pudo guardarse otra cosa: se lee de nuevo y se añade al final.
        const guardados = conBloqueo(() => {
          const todos = leer<any[]>(archivo, []);
          todos.push({ rol: 'yo', texto: mensaje, fecha: hoyISO(), paso });
          todos.push({ rol: 'chef', texto: respuesta.respuesta, hipotesis: respuesta.hipotesis, propuesta: propuestaLista(respuesta.propuesta), fecha: hoyISO(), version: r.version });
          escribir(archivo, todos.slice(-60));
          return todos.slice(-60);
        });
        return ay.json(res, 200, { mensajes: guardados });
      }
    }

    if (a === 'ia' && b === 'sugerencias' && c && metodo === 'POST') {
      const r = leerReceta(c);
      if (!r) return ay.json(res, 404, { error: 'Esa receta no existe.' });
      const hechas = leer<any>(enDatos('personal', `${slug(usuarioDatos(usuario))}.json`), { hechas: [] }).hechas.filter((h: any) => h.receta === r.id);
      if (!hechas.length) throw new ErrorDatos('Primero apunta cómo te salió.');
      const notas = hechas.slice(-5).reverse().map((h: any, i: number) => `${i === 0 ? 'ÚLTIMA VEZ' : 'Antes'} (${h.fecha.slice(0, 10)}, v${h.version}, a ${h.escala}×): ${h.estrellas}/5 · ${h.chips.join(', ') || 'sin etiquetas'}\n  Qué cambió: ${h.cambie || '—'}\n  Cómo salió: ${h.salio || '—'}\n  Para la próxima: ${h.proxima || '—'}`).join('\n');
      const textoIA = reglasYAprendizajes() + bloque('la receta', recetaCompacta(r)) + bloque('cómo me salió', notas)
        + '## Lo que pido\nPropón cambios para la próxima vez.\n';
      const s = await pedir({ tarea: 'sugerencias', texto: textoIA, esquema: SugerenciasIA, comprobar: comprobarPropuesta });
      return ay.json(res, 200, { resumen: s.resumen, propuesta: propuestaLista(s.propuesta), version: r.version });
    }

    if (a === 'capturas' && !b && metodo === 'POST') {
      const tipo = String(req.headers['content-type'] ?? '');
      if (!config.fotos.tipos.includes(tipo)) throw new ErrorDatos('Solo se aceptan imágenes JPEG, PNG o WebP.');
      const datos = ay.cuerpoBinario();
      const ext = ay.tipoImagen(datos);
      if (!ext) throw new ErrorDatos('El archivo no es una imagen válida.');
      const cid = randomBytes(6).toString('hex');
      escribirArchivo(path.join(carpetaCapturas(), `${cid}.${ext}`), datos);
      return ay.json(res, 201, { id: `${cid}.${ext}` });
    }

    if (a === 'ia' && b === 'capturas' && metodo === 'POST') {
      const o = ay.cuerpoJson();
      const ids = lista(o.ids, 'Las capturas', 10, x => {
        const v = texto(x, 'una captura', 40, true);
        if (!/^[a-f0-9]{12}\.(jpg|png|webp)$/.test(v) || !existsSync(path.join(carpetaCapturas(), v))) throw new ErrorDatos('Falta una de las capturas. Vuelve a subirlas.');
        return v;
      });
      if (!ids.length) throw new ErrorDatos('Elige al menos una captura.');
      const deDonde = texto(o.origen, 'de dónde es', 300);
      const textoIA = reglasYAprendizajes()
        + `## Lo que pido\nCopia tal cual la receta de estas ${ids.length} capturas. Aparte, si hace falta, sugiéreme cambios.${deDonde ? ` Son de: ${deDonde}.` : ''}\n`;
      const r = await pedir({
        tarea: 'capturas', texto: textoIA, esquema: CapturasIA,
        imagenes: ids.map(f => path.join(carpetaCapturas(), f)), carpetaImagenes: carpetaCapturas(),
      });
      return ay.json(res, 200, { ...copiaDe(r, 'Desde capturas'), ids, origen: deDonde });
    }

    return ay.json(res, 404, { error: 'No existe.' });
  } catch (e) {
    if (e instanceof ErrorIA) return ay.json(res, 503, { error: e.message });
    throw e;
  }
}

/** Al guardar una receta desde capturas, las capturas pasan a sus fotos como «fuente» (no portada). */
export function moverCapturas(rid: string, ids: string[]): { archivo: string; fecha: string; portada: boolean; fuente: true }[] {
  const out = [];
  const destino = enDatos('fotos', rid);
  for (const cid of ids) {
    if (!/^[a-f0-9]{12}\.(jpg|png|webp)$/.test(cid)) continue;
    const origen = path.join(carpetaCapturas(), cid);
    if (!existsSync(origen)) continue;
    escribirArchivo(path.join(destino, cid), readFileSync(origen));
    out.push({ archivo: cid, fecha: hoyISO(), portada: false, fuente: true as const });
  }
  return out;
}
void normalizar;
