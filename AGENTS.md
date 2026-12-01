# AGENTS.md

Rules for any coding agent (Claude Code, Codex, Copilot…) working in this repository. Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/DATA-MODEL.md](docs/DATA-MODEL.md) before changing code.

## Commands

| What | Command |
|---|---|
| Install | `npm ci` |
| Start the app | `npm start` → <http://127.0.0.1:4400> |
| Start on another port | set `RECETARIO_PUERTO=4401`, then `npm start` |
| Run all tests | `npm test` |
| Regenerate the schema file | `npm run esquema` → `salida/esquema.json` |
| Build the SQLite database from the JSON data | `npm run importar-base` → `data/recetario.db` |
| Reload the example recipes | `npm run ejemplo` |

Requirements: Node.js 24 or newer. There is no build step: Node runs the TypeScript files directly.

## Before every commit

1. `npm test` must pass, with no failing or skipped tests. Do not commit with red tests, and do not weaken or delete a test to make it pass.
2. If you fixed a bug, first add a test that reproduces it.
3. If you changed `migraciones/`, run `npm run esquema` and commit the updated `salida/esquema.json` and `docs/DATA-MODEL.md`.
4. Run a secret scan (for example `gitleaks protect --staged`) and commit nothing it flags.

## Data conventions

- Names in lowercase `snake_case`; table names in plural.
- `id` is a UUID (enforced by a `CHECK`). Records that come from the JSON files get a stable UUID from `src/base/uuids.ts`; readable ids stay in `slug`.
- Dates in UTC, ISO 8601 with `Z`: `2026-01-31T10:30:00Z`. Calendar days: `YYYY-MM-DD`.
- Every data table has `id`, `creado_en`, `creado_por`, `actualizado_en`, `actualizado_por`, `borrado_en`.
- Never delete rows: set `borrado_en`.
- Schema changes go in a **new** numbered file in `migraciones/` (`003_name.sql`). Never edit a migration that already exists.
- Storage today is JSON in `datos/`; SQLite (`data/recetario.db`) is the next phase, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#storage-today-json-next-sqlite). One SQLite database per app: `data/<id>.db`.
- Writes to JSON go through `src/almacen.ts` (atomic write) inside the write lock (`src/bloqueo.ts`).

## Code conventions

- Code, comments and user-facing text are in Spanish; docs for the repository (README, docs/, this file) are in English.
- User-facing text lives in `config/textos.json`, not in code. AI prompts live in `config/prompts/`.
- Validate every API input with `src/validar.ts`; validate every AI answer with a Zod schema (`src/ia/esquemas.ts`).
- AI calls go only through `src/ia/index.ts` → `src/ia/proveedores.ts`. Do not call a provider from anywhere else.
- Keep dependencies to a minimum. Ask before adding one.

## Do not touch

- `.env` and any file with keys or tokens. Never open, print or commit them. Keys go only in environment variables; add new names to `.env.example` with an empty value.
- `datos/`, `salida/` (except `salida/esquema.json`), `private/` and `*.db`: user data, never committed.
- The security model in `src/acceso.ts`: local-only (`127.0.0.1`/`::1`), Host and Origin checks, CSRF token. Do not add a listener on `0.0.0.0`, remove a check or add a bypass.
- Existing files in `migraciones/`.
- `.github/workflows/` and `LICENSE`, unless the task is about them.

## Tests

- Tests live in `pruebas/*.test.ts` and use Node's built-in test runner.
- They use a temporary data folder (`RECETARIO_DATOS`) and the simulated AI (`LLM_PROVEEDOR=simulado`, answers in `pruebas/ia-simulada/`). They never touch real data or call a real AI.
- Each test file that starts a server uses its own port. Pick a free one if you add a new file.
