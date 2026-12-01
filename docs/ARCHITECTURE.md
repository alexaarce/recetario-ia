# Architecture

## Goal

Recetario IA is a single-user recipe book that runs on your own computer. It keeps recipes, a pantry, a shopping list and a weekly plan, and uses an AI model to create recipes, copy them from screenshots and answer questions while you cook. Your data never leaves your machine, except for the text and images you send to the AI provider you choose.

## Stack and why

| Choice | Why |
|---|---|
| **Node.js 24+, no framework** | Node runs TypeScript directly (type stripping), so there is no build step. The HTTP server is `node:http`: few moving parts and almost no dependencies (only `zod` for validation). |
| **Plain HTML, CSS and ES modules in the browser** | No bundler, no framework. The page is a small single-page app with a service worker for offline reading. |
| **SQLite through `node:sqlite`** | Built into Node: no native module to install. One file per app, easy to back up and copy. STRICT tables and `CHECK` constraints keep the data clean. |
| **One database per app: `data/<id>.db`** | This app's database is `data/recetario.db`. Each app owns its own file, so apps never lock or break each other, and a backup is just a file copy. Database files are in `.gitignore`. |
| **Zod schemas for AI answers** | Every AI answer is validated against a schema before the app uses it. A bad answer is retried once and then rejected. |

### Current state of storage

Today the app reads and writes **JSON files** in `datos/` (one file per recipe, plus the pantry, plan and shopping list). Writes are atomic: they go to a temporary file first and are then renamed. The SQLite database is the next step:

- `migraciones/*.sql` defines the schema (see [DATA-MODEL.md](DATA-MODEL.md)).
- `npm run importar-base` builds `data/recetario.db` from the JSON files and checks every field against them. It only reads `datos/`.
- Moving the app to read and write SQLite directly is planned. The API does not change, so the browser code is not affected.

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
    DATOS[("datos/<br/>JSON data")]
    DB[("data/recetario.db<br/>SQLite")]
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

The app is built for one person on one machine. With several apps or several people, it would grow like this, without rewriting the apps:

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
