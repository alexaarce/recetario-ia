# Data model

The SQLite schema lives in `migraciones/*.sql` and is applied in order by `src/base/migraciones.ts`. The database file is `data/recetario.db` (one database per app, never committed).

The machine-readable version of this document is [`salida/esquema.json`](../salida/esquema.json). Regenerate it after any schema change:

```bash
npm run esquema
```

It builds the schema in memory from the migrations (it never opens a real database) and checks every table against the convention below.

> **Status:** today the app still reads and writes JSON files in `datos/`. The schema is used by `npm run importar-base`, which builds `data/recetario.db` from those files and checks it field by field. See [ARCHITECTURE.md](ARCHITECTURE.md#current-state-of-storage).

## Convention

| Rule | Detail |
|---|---|
| Names | Lowercase `snake_case`. Table names in plural (`recetas`, `receta_pasos`). |
| Ids | `id` is a UUID (`TEXT`). |
| Dates | UTC, ISO 8601 with `Z`: `2026-01-31T10:30:00Z`. Calendar days with no time are `YYYY-MM-DD`. |
| Common fields | Every data table has `id`, `creado_en`, `creado_por`, `actualizado_en`, `actualizado_por`, `borrado_en`. |
| Soft delete | Rows are never deleted: `borrado_en` is set instead. |
| Extra traceability | `procedencia` (where the row came from: `manual`, `importado_json`, …) and `procedencia_ref`. |
| Lists | Lists that are only read whole (equipment, warnings, chips) are stored as JSON in one column, checked with `json_valid`. |
| Types | `STRICT` tables. Booleans are `INTEGER` with `CHECK (x IN (0, 1))`. |

## Tables

All data tables also have the common fields and `procedencia`, `procedencia_ref`. They are left out below for brevity.

### Recipes

| Table | Purpose | Key columns |
|---|---|---|
| `recetas` | One row per recipe. | `nombre`, `momento`, `categoria`, `estado`, `version`, `raciones`, `prep_min`, `coccion_min`, `dificultad`, `usuario`, JSON lists: `equipo`, `avisos`, `por_que`, `secciones`, `notas`, `fuente` |
| `receta_ingredientes` | Ingredients, in order. | `receta_id` → `recetas`, `orden`, `grupo`, `nombre`, `gramos`, `ml`, `medida`, `opcional`, `producto_id` → `productos`, `alimento` (key of the nutrition table in `config/`) |
| `receta_pasos` | Steps, in order. | `receta_id` → `recetas`, `orden`, `texto` |
| `receta_versiones` | Snapshot of each previous version. | `receta_id` → `recetas`, `version`, `fecha`, `cambio`, `receta` (JSON) |
| `receta_fotos` | Photos and source screenshots. The image stays on disk. | `receta_id` → `recetas`, `orden`, `archivo`, `ruta`, `bytes`, `sha256`, `portada`, `es_captura` |

### Kitchen

| Table | Purpose | Key columns |
|---|---|---|
| `productos` | Pantry products. | `nombre`, `categoria`, `estado` (`siempre`, `tengo`, `acabo`), label values `proteina_100g`, `azucar_100g`, `g_cda` |
| `compras` | Shopping list items. | `orden`, `nombre`, `categoria`, `producto_id` → `productos`, `para` (JSON: recipes it is for), `tachado` |
| `plan_comidas` | Weekly plan: one recipe per day and meal. | `fecha` (`YYYY-MM-DD`), `momento`, `receta_id`, `receta_nombre`, `escala`. Unique per (`fecha`, `momento`) while not deleted. |

### Personal log

| Table | Purpose | Key columns |
|---|---|---|
| `cocinadas` | "How did it go?" entries. | `usuario`, `receta_id`, `version`, `fecha`, `escala`, `estrellas`, `chips` (JSON), `cambie`, `salio`, `proxima`, `foto` |
| `favoritas` | Favourite recipes. | `usuario`, `receta_id`, `orden`. Unique per (`usuario`, `receta_id`). |
| `chat_mensajes` | Chat with the AI chef about a recipe. | `usuario`, `receta_id`, `orden`, `rol` (`yo`, `chef`), `texto`, `hipotesis`, `propuesta` (JSON), `paso`, `version`, `fecha` |
| `ejecuciones_ia` | One row per AI call. Numbers only, never the content. | `para_que`, `proveedor`, `modelo`, `tokens_entrada`, `tokens_salida`, `coste_usd`, `empezo_en`, `termino_en`, `ms`, `ok`, `motivo` |

### Technical tables

These describe the database itself, not app data, so they do not carry the common fields.

| Table | Purpose |
|---|---|
| `migraciones` | Which migration files have been applied, and when. |
| `cambios` | Field-by-field change log (`tabla`, `fila_id`, `campo`, `antes`, `despues`, `en`, `por`). Filled once the app writes to the database. |
| `ids_usados` | Ids already handed out or deleted, so they are never reused. |

## Relationships

```mermaid
erDiagram
  recetas ||--o{ receta_ingredientes : has
  recetas ||--o{ receta_pasos : has
  recetas ||--o{ receta_versiones : keeps
  recetas ||--o{ receta_fotos : has
  productos |o--o{ receta_ingredientes : "matches"
  productos |o--o{ compras : "matches"
  recetas |o..o{ plan_comidas : "planned in"
  recetas |o..o{ cocinadas : "cooked as"
  recetas |o..o{ favoritas : "starred"
  recetas |o..o{ chat_mensajes : "discussed in"
```

Dotted lines have no foreign key on purpose: the plan, log and chat may point to a recipe that was deleted later, and they must keep their history.

## Where the schema does not follow the convention yet

`npm run esquema` reports these. **The schema has not been changed:** these are proposals, pending approval.

| # | Where | Today | Proposed change |
|---|---|---|---|
| 1 | `recetas.id` | Readable slug (`bowl-de-quinoa`), also used in URLs and file names. | UUID in `id`; keep the slug in a new unique column `slug` for URLs. Update `receta_id` in child tables. |
| 2 | `productos.id` | Slug of the name (`avena`). | UUID in `id`; keep the slug in a new unique column `slug`. Update `producto_id` references. |
| 3 | `compras.id`, `cocinadas.id` | 12 random hex characters, created by the app. | Generate UUIDs in the app (`crypto.randomUUID()`) and convert existing ids on import. |
| 4 | Event dates: `receta_versiones.fecha`, `receta_fotos.fecha`, `cocinadas.fecha`, `chat_mensajes.fecha`, `ejecuciones_ia.empezo_en`, `ejecuciones_ia.termino_en` | Stored in UTC by the app, but not enforced and may include milliseconds. | Normalise to `YYYY-MM-DDTHH:MM:SSZ` on import and add the same `CHECK` as `creado_en`. |
| 5 | `cambios.id` | `INTEGER` autoincrement, no common fields. | Keep as is (technical log), or switch to UUID if the collector needs to merge logs from several databases. |
| 6 | `ids_usados`, `migraciones` | No `id` column, no common fields. | Keep as is: technical tables. |

Changes 1 to 4 would go in a new migration (`002_...sql`), with the importer and its tests updated in the same change.
