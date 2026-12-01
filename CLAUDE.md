# CLAUDE.md

The rules for working in this repository are in [AGENTS.md](AGENTS.md), shared by every coding agent. They are loaded here in full:

@AGENTS.md

In short: run `npm test` before every commit and only commit when it passes; never open or commit `.env`, `datos/` or `*.db`; schema changes go in a new file in `migraciones/`; keep the app listening on `127.0.0.1` only.
