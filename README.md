# Recetario IA

[![tests](https://github.com/alexaarce/recetario-ia/actions/workflows/tests.yml/badge.svg)](https://github.com/alexaarce/recetario-ia/actions/workflows/tests.yml)

A private, local recipe book with an AI cooking assistant. It runs on your own computer, keeps your recipes as plain files, and never needs an account.

![Recipe list](docs/screenshot.png)

> The interface is in Spanish. The code comments are in Spanish too.

## The problem

Healthy recipes end up scattered across screenshots, notes, chats and videos. When you want to cook, you can't find the version that worked, you don't know if you have the ingredients, and adapting a recipe to your own rules (vegetarian, gluten-free, nut warnings…) means starting from scratch every time.

## What it does

1. **Keeps your recipes in one place.** Each recipe has ingredients in grams and kitchen measures, steps, notes, photos and a version history.
2. **Turns screenshots into recipes.** Paste photos of a recipe and the AI copies it word for word, then suggests changes that fit your rules.
3. **Helps you cook.** A step-by-step cooking mode, a chat with the AI chef about the recipe you are making, and a "How did it go?" log that the AI uses to suggest improvements.
4. **Plans your week.** Drag recipes into a weekly plan and get a shopping list from it, checked against what you already have in your pantry.
5. **Checks your rules.** Rules in `config/reglas.json` are checked by the app itself, not only by the AI. The examples are "vegetarian" and "gluten-free" (blocked) and "contains nuts" (warning). Change them to your own.

## Architecture

A small Node.js server with no framework and no build step serves a plain-JavaScript page. **Today your data is stored as JSON files in `datos/`.** The next phase moves the app to SQLite (`node:sqlite`, one database per app in `data/<id>.db`): the schema and an importer that builds and checks `data/recetario.db` are already done, and the [step-by-step plan](docs/ARCHITECTURE.md#storage-today-json-next-sqlite) is in the architecture document. The server only listens on `127.0.0.1`, protects every change with a CSRF token and reads AI keys only from environment variables. The AI provider (Claude, OpenAI or a local model with Ollama) is chosen with an environment variable, without touching the app logic.

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): stack, component diagram, data flow, scaling, security and AI providers.
- [docs/DATA-MODEL.md](docs/DATA-MODEL.md) and [salida/esquema.json](salida/esquema.json): database schema and conventions.
- [AGENTS.md](AGENTS.md): rules for coding agents working in this repo.

## Requirements

- [Node.js](https://nodejs.org/) **24 or newer** (the app runs TypeScript directly, with no build step).
- For the AI features, one of:
  - [Claude Code](https://claude.com/claude-code) installed and signed in on the same computer (default), or
  - any OpenAI-compatible API, including local ones such as Ollama or LM Studio.

Everything else works without AI.

## Installation

```bash
git clone https://github.com/<your-user>/recetario-ia.git
cd recetario-ia
npm install
cp .env.example .env      # optional: only needed for AI settings
npm start
```

Open <http://127.0.0.1:4400> in your browser.

On the first start the app loads **5 example recipes** and a small pantry from `data/ejemplo/`. Your own data is stored in `datos/`, which is ignored by git.

### AI settings (`.env`)

API keys go only in environment variables, never in the code. Copy `.env.example` to `.env` and fill in what you need:

| Variable | What it is |
|---|---|
| `LLM_PROVEEDOR` | `claude-cli` (default) or `openai-compatible` |
| `LLM_MODELO` | Model name, for example `haiku` with Claude Code, or `llama3.1` with Ollama |
| `LLM_BASE_URL` | Only for `openai-compatible`, for example `http://127.0.0.1:11434/v1` |
| `LLM_API_KEY` | Only for `openai-compatible`, if your API needs a key |
| `RECETARIO_PUERTO` | Another port, if 4400 is taken |

## How to use it (no engineering needed)

1. **Start it.** Open a terminal in the project folder, type `npm start` and leave that window open. To stop it, close the window or press `Ctrl + C`.
2. **Open it.** Go to <http://127.0.0.1:4400>. It only works on this computer: nobody else on your network can see it.
3. **Browse recipes.** *Recetas* shows everything. Filter by meal, search by ingredient, or tap *Puedo hacerla ya* to see what you can cook with what you have.
4. **Add a recipe.** *+ Nueva receta* lets you type it, ask the AI to create one ("a quick vegetarian dinner with chickpeas"), or upload screenshots.
5. **Cook.** Open a recipe and tap *Modo cocinar*. Afterwards, tap *Cómo me salió* to note what to change next time.
6. **Plan the week.** *Plan semanal* → add recipes to each day → *Generar lista de la compra*.
7. **Set your own rules.** Edit `config/reglas.json` (what the app blocks or warns about), `data/reglas.md` (your cooking rules in plain words), `data/aprendizajes.md` (what you have learned) and `data/pautas.json` (optional nutrition guidelines). The AI reads them on every request.

To bring the example recipes back after deleting them: `npm run ejemplo`.

## Your data

- Recipes, plan, pantry and photos live in `datos/` as plain JSON files.
- The app makes a daily backup in `datos/copias/` before the first change of the day.
- `datos/`, `salida/`, `private/`, `.env` and database files are in `.gitignore`, so they are never committed.

## Tests

```bash
npm test
```

The tests use a temporary data folder and a simulated AI, so they never touch your data or spend AI credits.

## License

[MIT](LICENSE) © 2026 Alexandra Arce
