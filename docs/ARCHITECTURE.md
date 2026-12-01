# Architecture

## Goal

Recetario IA is a single-user recipe book that runs on your own computer. It keeps recipes, a pantry, a shopping list and a weekly plan, and uses an AI model to create recipes, copy them from screenshots and answer questions while you cook. Your data never leaves your machine, except for the text and images you send to the AI provider you choose.

## Stack and why

| Choice | Why |
|---|---|
| **Node.js 24+, no framework** | Node runs TypeScript directly (type stripping), so there is no build step. The HTTP server is `node:http`: few moving parts and almost no dependencies (only `zod` for validation). |
| **Plain HTML, CSS and ES modules in the browser** | No bundler, no framework. The page is a small single-page app with a service worker for offline reading. |
| **JSON files in `datos/` (today)** | Simple, readable, easy to back up. Writes are atomic (temporary file, then rename) and go through a single write lock. |
| **SQLite through `node:sqlite` (next phase)** | Built into Node: no native module to install. One file per app, easy to back up and copy. STRICT tables and `CHECK` constraints keep the data clean. |
| **One database per app: `data/<id>.db`** | This app's database will be `data/recetario.db`. Each app owns its own file, so apps never lock or break each other, and a backup is just a file copy. Database files are in `.gitignore`. |
| **Zod schemas for AI answers** | Every AI answer is validated against a schema before the app uses it. A bad answer is retried once and then rejected. |

### Storage: today JSON, next SQLite

> **The app stores its data in JSON files today. It does not read or write SQLite yet.**

What exists now:

- **Runtime storage: JSON** in `datos/`: one file per recipe, plus the pantry, shopping list, plan, favourites, cooking log, chats, AI usage log and recycle bin. All reads and writes go through `src/almacen.ts`.
- **SQLite schema, done:** `migraciones/001_inicial.sql` and `002_uuid_y_fechas_utc.sql` follow the data convention (UUID ids, UTC dates with `CHECK`, common fields). See [DATA-MODEL.md](DATA-MODEL.md).
- **Importer, done:** `npm run importar-base` builds `data/recetario.db` from the JSON files, then rebuilds every record from the database and compares it field by field with the JSON. It only reads `datos/`.

Plan to move the app to SQLite. Each phase ships on its own, with all tests green, and the API stays the same so the browser code does not change:

1. **Storage layer.** Add a repository module per area (recipes, pantry and shopping, plan, personal log, chat, AI usage) with the same functions the API uses today. First implementation: JSON, wrapping the current code, so nothing changes yet. Run the API tests against it.
2. **SQLite implementation.** Implement the same modules on `data/recetario.db`: UUIDs inside, the `slug` still in URLs; writes inside transactions; every change also logged in `cambios`. Run the same API tests against both implementations.
3. **Switch with a way back.** On start, if `data/recetario.db` does not exist, import `datos/` with `importar-base` and check it. Select the storage with a setting (`RECETARIO_ALMACEN=sqlite|json`), defaulting to SQLite. Keep `datos/` untouched as a fallback for one release.
4. **JSON only for import and export.** Add `npm run exportar` (database → JSON in the same format) and keep `importar-base` for import. Move the daily backup to `VACUUM INTO data/copias/`. Remove the JSON runtime code.

## Components

## Components

```mermaid
flowchart LR
  subgraph Browser["Browser (127.0.0.1 only)"]
    UI["public/: app.html, js/vistas/*<br/>single-page app"]
    SW["sw.js + offline queue"]
  end

  subgraph Server["Node server (src/)"]
    HTTP["servidor.ts<br/>HTTP, static files, security headers"]
    ACC["acceso.ts<br/>local-only, Host/Origin, CSRF"]
    API["api.ts / plan.ts<br/>recipes, pantry, plan, shopping"]
    AIAPI["api-ia.ts<br/>create, chat, screenshots, suggestions"]
    RULES["reglas.ts / pautas.ts<br/>rules and guidelines"]
    STORE["almacen.ts / copias.ts<br/>atomic writes, daily backup"]
    AI["ia/index.ts<br/>prompts, Zod validation, daily limit"]
    PROV["ia/proveedores.ts<br/>provider switch"]
  end

  subgraph Files["Local files"]
    DATOS[("datos/<br/>JSON data, used today")]
    DB[("data/recetario.db<br/>SQLite, next phase<br/>(built by the importer today)")]
    CONF["config/<br/>settings, prompts, rules"]
    OUT["salida/<br/>plan and portion exports"]
  end

  subgraph Providers["AI providers"]
    CLAUDE["Claude Code CLI"]
    OAI["OpenAI-compatible API<br/>OpenAI, Ollama, LM Studio"]
  end

  UI --> HTTP
  SW --> HTTP
  HTTP --> ACC --> API
  ACC --> AIAPI
  API --> RULES
  AIAPI --> RULES
  AIAPI --> AI --> PROV
  PROV --> CLAUDE
  PROV --> OAI
  API --> STORE --> DATOS
  AIAPI --> STORE
  RULES --> CONF
  AI --> CONF
  API --> OUT
  DATOS -. "npm run importar-base" .-> DB
```

## Data flow

1. **Start.** `servidor.ts` loads `config/`, makes the daily backup of `datos/` and, on the first start, loads the example recipes from `data/ejemplo/`. It listens on `127.0.0.1` and `::1` only.
2. **Read.** The page calls `GET /api/...`. The server reads the JSON files and answers. GET requests never change anything.
3. **Write.** The page sends `POST`, `PUT` or `DELETE` with a CSRF token. `acceso.ts` checks Host, Origin and the token. `api.ts` validates every field, takes the single write lock (`bloqueo.ts`) and writes atomically through `almacen.ts`.
4. **AI.** `api-ia.ts` builds the context (recipe, pantry, your rules and guidelines, all marked as *data*, not instructions) and calls `ia/index.ts`. The answer is validated with Zod and checked against `config/reglas.json`. The AI only proposes: nothing is saved until you accept it.
5. **Exports.** After each change, the weekly plan and portions are written to `salida/` so another local app (a calendar or a health tracker) can read them. Nothing is sent anywhere.

## How it would scale

The app is built for one person on one machine. Once it runs on SQLite (see the plan above), it would grow like this with several apps or several people, without rewriting the apps:

1. **Keep one SQLite file per app.** Each app stays fast, independent and easy to back up.
2. **Add a collector.** A small separate service reads each app's database (read-only, or the `cambios` change log) on a schedule and copies new and changed rows into a central **PostgreSQL** database. The common fields (`id` as UUID, `creado_en`, `actualizado_en`, `borrado_en` in UTC) make this safe: rows are identified by UUID, changes are found by `actualizado_en`, and deletions are soft (`borrado_en`), so nothing is lost.
3. **Use PostgreSQL for everything shared:** dashboards, search across apps, reports and multi-user access. The apps keep working offline against their own SQLite file.

```mermaid
flowchart LR
  A1[("app A<br/>data/a.db")] --> C["collector<br/>(read-only)"]
  A2[("recetario<br/>data/recetario.db")] --> C
  A3[("app C<br/>data/c.db")] --> C
  C --> PG[("PostgreSQL<br/>central")]
  PG --> D["dashboards, search, reports"]
```

## Security

- **Local only.** The server listens on `127.0.0.1` and `::1`. It rejects any connection that is not loopback and any `Host` header that is not `127.0.0.1`, `localhost` or `[::1]` with the app's port, which blocks DNS-rebinding attacks. There is no login because nobody else can reach it.
- **CSRF.** Every `POST`, `PUT`, `PATCH` or `DELETE` must carry an `Origin` or `Referer` from the app itself and a token in `X-CSRF-Token`. The token is an HMAC with a random key created at start-up, so restarting the app invalidates old tokens.
- **Secrets.** AI keys are read only from environment variables (`.env`, which is in `.gitignore`). `.env.example` lists the names with empty values. Keys never go in code or in `config/`.
- **Headers.** Strict Content-Security-Policy (`script-src 'self'`), `X-Frame-Options: DENY`, `nosniff` and `same-origin` referrer policy.
- **Input.** Every API field is validated (length, type, range); bodies are size-limited; photos are checked by their magic bytes.
- **AI input is data.** Text from screenshots or pasted recipes is passed to the model as data, never as instructions. The app checks the rules itself instead of trusting the model.
- **Logs.** The AI usage log stores only numbers (tokens, time, success), never the content of requests.

## Changing the AI model

All AI calls go through one function, `llamar()` in `src/ia/proveedores.ts`. The rest of the app only knows "ask for a task, get validated JSON back". To change the model, change environment variables. No code changes.

| Provider | `.env` |
|---|---|
| Claude, through the local Claude Code CLI (default) | `LLM_PROVEEDOR=claude-cli` · `LLM_MODELO=haiku` |
| Local model with Ollama | `LLM_PROVEEDOR=openai-compatible` · `LLM_BASE_URL=http://127.0.0.1:11434/v1` · `LLM_MODELO=llama3.1` |
| OpenAI | `LLM_PROVEEDOR=openai-compatible` · `LLM_BASE_URL=https://api.openai.com/v1` · `LLM_API_KEY=...` · `LLM_MODELO=gpt-4o-mini` |
| Tests (no AI) | `LLM_PROVEEDOR=simulado` (fixed answers from `pruebas/ia-simulada/`) |

To add a new provider, write one function that takes a `Peticion` (system prompt, text, JSON schema, optional images) and returns `{ datos, modelo, entrada, salida }`, then add it to `llamar()`. Prompts live in `config/prompts/` and are shared by all providers.
