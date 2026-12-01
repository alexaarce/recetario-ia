// Forma fija de cada respuesta de la IA. La app la valida; si no cumple, se reintenta una vez y si no, se dice.
import { z } from 'zod';
import { config } from '../config.ts';

const texto = (max: number) => z.string().trim().min(1).max(max);

export const IngredienteIA = z.object({
  nombre: texto(120),
  gramos: z.number().min(0).max(10000).nullable(),
  medida: z.string().max(80).nullable(),
  opcional: z.boolean(),
  grupo: z.string().max(80).nullable(),
});

export const RecetaIA = z.object({
  nombre: texto(120),
  momento: z.enum(config.recetas.momentos as [string, ...string[]]).nullable(),
  categoria: z.enum(config.recetas.categorias as [string, ...string[]]),
  raciones: z.number().int().min(1).max(50),
  prep_min: z.number().min(0).max(1440).nullable(),
  coccion_min: z.number().min(0).max(1440).nullable(),
  dificultad: z.number().int().min(1).max(5).nullable(),
  equipo: z.array(texto(40)).max(6),
  ingredientes: z.array(IngredienteIA).min(1).max(60),
  pasos: z.array(texto(1500)).min(1).max(40),
  por_que: z.array(texto(600)).max(12),
  avisos: z.array(texto(500)).max(10),
});

export const Cambio = z.object({
  tipo: z.enum(['quita', 'pone', 'cambia']),
  que: texto(120),
  antes: z.string().max(400).nullable(),
  despues: z.string().max(400).nullable(),
  porque: texto(400),
});

export const Propuesta = z.object({
  titulo: texto(160),
  cambios: z.array(Cambio).min(1).max(20),
  ingredientes: z.array(IngredienteIA).min(1).max(60),
  pasos: z.array(texto(1500)).min(1).max(40),
});

export const ChatIA = z.object({
  respuesta: texto(3000),
  hipotesis: z.string().max(600).nullable(),
  propuesta: Propuesta.nullable(),
});

export const SugerenciasIA = z.object({
  resumen: texto(1500),
  propuesta: Propuesta.nullable(),
});

export const IngredienteCopiado = IngredienteIA.extend({ ml: z.boolean(), no_visible: z.boolean() });

export const Sugerencia = Cambio.extend({
  ingrediente: z.string().max(120).nullable(), // nombre, igual que en la receta, del que se cambia o quita
  nuevo: IngredienteIA.nullable(),
  nota: z.string().max(400).nullable(),
});

/** La receta tal cual sale en las fotos y, aparte, lo que la IA sugiere. Lo que no se ve queda vacío. */
export const CapturasIA = z.object({
  receta: RecetaIA.omit({ por_que: true, avisos: true }).extend({
    raciones: z.number().int().min(1).max(50).nullable(),
    ingredientes: z.array(IngredienteCopiado).min(1).max(60),
    pasos: z.array(texto(1500)).max(40),
  }),
  no_visible: z.array(texto(200)).max(20),
  sugerencias: z.array(Sugerencia).max(15),
});

export type TIngredienteIA = z.infer<typeof IngredienteIA>;
export type TRecetaIA = z.infer<typeof RecetaIA>;
export type TPropuesta = z.infer<typeof Propuesta>;

/** JSON Schema para pedírselo al modelo (Claude Code lo usa con --json-schema). */
export const aJsonSchema = (s: z.ZodType) => z.toJSONSchema(s, { target: 'draft-7' });
