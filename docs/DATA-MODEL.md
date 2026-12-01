# Data model

The SQLite schema lives in `migraciones/*.sql` and is applied in order by `src/base/migraciones.ts`. The database file is `data/recetario.db` (one database per app, never committed).

The machine-readable version of this document is [`salida/esquema.json`](../salida/esquema.json). Regenerate it after any schema change:

```bash
npm run esquema
```

It builds the schema in memory from the migrations (it never opens a real database) and checks every table against the convention below.

> **Status: the app does not use this database yet.** Today it reads and writes JSON files in `datos/`. This schema is used by `npm run importar-base`, which builds `data/recetario.db` from those files and checks it field by field. Moving the app itself to SQLite is the next phase: see the plan in [ARCHITECTURE.md](ARCHITECTURE.md#storage-today-json-next-sqlite).

## Convention

| Rule | Detail |
|---|---|
| Names | Lowercase `snake_case`. Table names in plural (`recetas`, `receta_pasos`). |
| Ids | `id` is a UUID (`TEXT`), enforced with a `CHECK`. Records that come from JSON get a stable UUID v5 computed from their old id (`src/base/uuids.ts`), so the same record always gets the same UUID. |
| Dates | UTC, ISO 8601 with `Z` and no milliseconds: `2026-01-31T10:30:00Z`, enforced with a `CHECK` on every timestamp column. Calendar days with no time (the plan) are `YYYY-MM-DD`. |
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
| `recetas` | One row per recipe. | `slug` (readable id used in URLs and in the JSON files, unique), `nombre`, `momento`, `categoria`, `estado`, `version`, `raciones`, `prep_min`, `coccion_min`, `dificultad`, `usuario`, JSON lists: `equipo`, `avisos`, `por_que`, `secciones`, `notas`, `fuente` |
| `receta_ingredientes` | Ingredients, in order. | `receta_id` → `recetas`, `orden`, `grupo`, `nombre`, `gramos`, `ml`, `medida`, `opcional`, `producto_id` → `productos`, `alimento` (key of the nutrition table in `config/`) |
| `receta_pasos` | Steps, in order. | `receta_id` → `recetas`, `orden`, `texto` |
| `receta_versiones` | Snapshot of each previous version. | `receta_id` → `recetas`, `version`, `fecha`, `cambio`, `receta` (JSON) |
| `receta_fotos` | Photos and source screenshots. The image stays on disk. | `receta_id` → `recetas`, `orden`, `archivo`, `ruta`, `bytes`, `sha256`, `portada`, `es_captura` |

### Kitchen

| Table | Purpose | Key columns |
|---|---|---|
| `productos` | Pantry products. | `slug` (unique), `nombre`, `categoria`, `estado` (`siempre`, `tengo`, `acabo`), label values `proteina_100g`, `azucar_100g`, `g_cda` |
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

## Migrations

| File | What it does |
|---|---|
| `001_inicial.sql` | First schema: all tables, common fields, soft delete, JSON lists. |
| `002_uuid_y_fechas_utc.sql` | Brings every data table to the convention (details below). |

What `002_uuid_y_fechas_utc.sql` changes. SQLite cannot add constraints with `ALTER`, so each table is rebuilt and its rows copied:

- `recetas` and `productos`: `id` becomes a UUID; the old id is kept in a new unique column `slug`.
- `compras` and `cocinadas`: the 12-character id becomes a UUID.
- Every `receta_id` and `producto_id` (including the plan, chat, favourites and cooking log) points to the new UUID.
- Event dates (`fecha` in versions, photos, cooking log and chat; `empezo_en` and `termino_en`; `importada`) are normalised to UTC without milliseconds and get a `CHECK`.
- Every data table gets a `CHECK` that `id` has the shape of a UUID.

The UUID is computed by the SQL function `uuid_de(class, old_id)`, registered by `src/base/migraciones.ts` before migrations run. Before migrating an existing database, `abrirBase` saves a copy in `data/copias/`. If a migration fails, it is rolled back and nothing changes.

Rules for new migrations: add a new numbered file (`003_name.sql`), never edit one that exists, and run `npm run esquema` afterwards.

## Convention check

`npm run esquema` reports **15 tables, 0 not following the convention**. The technical tables (`migraciones`, `cambios`, `ids_usados`) do not carry the common fields by design: they describe the database, not app data.
