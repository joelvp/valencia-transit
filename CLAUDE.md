# CLAUDE.md — Valencia Transit

Conventions: @.claude/rules/code-conventions.md
Design principles: @.claude/rules/design-principles.md
Workflow: @.claude/rules/workflow.md
Model strategy: @.claude/rules/model-strategy.md

---

## Project Overview

Transit information system, starting with Valencia's metro. Tells users next departures with line, time, and minutes remaining. Telegram bot first; built to grow to more **networks** (other operators, transport modes, cities — any data source, static and/or real-time) and more **interfaces** (web).

- A **network** (`NetworkId`, e.g. `metrovalencia`) is declared in public config with its timezone; station and line ids are qualified by it (`metrovalencia:123`).
- Current architecture: [`docs/architecture.md`](docs/architecture.md). Plan and rationale: [`docs/plan/architecture-refactor.md`](docs/plan/architecture-refactor.md).

**Stack**: TypeScript (strict) + Bun · PostgreSQL · Drizzle ORM · grammY · Coolify (Hetzner VPS)
**Architecture**: Hexagonal + DDD

---

## Agent Delegation

IMPORTANT: Match user **intent**, not just technical keywords. Users often describe tasks in business language rather than DDD terminology. Before acting, ask yourself: **"What domain concept is the user referring to, and what technical work does it require?"**

- If the user mentions a **real-world concept** (a place, a route, a timetable, a vehicle...), they are likely talking about a domain aggregate or entity — delegate to `domain-expert`.
- If the user mentions **data storage, interfaces, APIs, or schema**, delegate to `adapters`.
- If the user mentions **testing or verification**, delegate to `test-engineer`.

| User intent                                                                                                                           | Delegate to     |
| ------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Create, modify, or query any **business concept** (incl. a new network or transport) — even if they never say "aggregate" or "entity" | `domain-expert` |
| UI, Telegram commands, REST APIs, DI wiring, database schema, migrations, mappers, ETL, data sources                                  | `adapters`      |
| Write/fix tests, test coverage, test strategy, mocking, DB test setup                                                                 | `test-engineer` |

Agent definitions: `.claude/agents/`

### No subagent

If the task does not match any subagent, work directly. Do not ask for permission, just execute.

### One subagent

If the task matches a subagent, **ask the user for permission before delegating**. State:

- Which subagent you want to use
- What you will ask it to do

Delegate to the corresponding subagent only after receiving confirmation.

### Multiple subagents

If the task requires more than one subagent, **present an execution plan to the user**:

1. Which subagents will be used
2. In what order (sequential or parallel)
3. What each one will do

Execute only after full plan approval.

---

## Build Commands

```
bun run dev            # Dev mode
bun run format:check   # Prettier check (must pass before commit)
bun run format         # Prettier auto-fix
bun x tsc --noEmit     # TypeScript check
bun run lint           # ESLint (includes hexagonal architecture rules)
bun run test:db        # Start the test DB container (bun test migrates it itself)
bun test               # All tests
bun test <file>        # Single test file
bun run db:generate    # Generate Drizzle migrations
bun run db:migrate     # Apply migrations (app DB)
bun run update:gtfs    # Download + check + import the published GTFS, then sync FGV (app DB)
bun run import:gtfs    # GTFS import of a given zip: <zip> --network <id> (app DB)
bun run sync:fgv       # Link stations to FGV live ids (app DB)
```

---

## Configuration

Two separate channels — never mixed:

| Concept           | Where it lives                               | Examples                               |
| ----------------- | -------------------------------------------- | -------------------------------------- |
| **Secrets**       | env vars (`.env` local, Coolify dashboard)   | `DATABASE_URL`, `BOT_TOKEN`, passwords |
| **Public config** | committed files (`src/config/environments/`) | feature flags, limits, timeouts        |

- Secrets per environment: `src/config/env.ts` → `loadSecrets()`
- Public config per environment: `src/config/environments/` → `loadPublicConfig()`
- `APP_ENV` values: `local` (default), `dev`, `prod`

### Databases

The app and the tests use **separate Postgres containers** — tests TRUNCATE every table. Details: [`docs/database-environments.md`](docs/database-environments.md).

| Context           | `DATABASE_URL` from        | Container / database                                     |
| ----------------- | -------------------------- | -------------------------------------------------------- |
| `bun run …` (app) | `.env`                     | `postgres` → `:5432/metrovalencia` (data kept)           |
| `bun test`        | `.env.test` (auto-loaded)  | `postgres-test` → `:5433/metrovalencia_test` (in memory) |
| CI                | `.github/workflows/ci.yml` | Job service → `metrovalencia_test` (ephemeral)           |
| `dev` / `prod`    | Coolify env vars           | That environment's database                              |

`bun test` preloads `tests/setup.ts`, which aborts unless the DB host is local and the DB name ends in `_test`.

---

## Dependency Rules (Enforced by ESLint)

```
core/domain/       → NOTHING (pure, no external imports)
core/application/  → core/domain/ only (+ @/config/logger, allowed by ESLint)
adapters/          → core/ + config/
config/            → own utilities + external libs
main.ts            → everything
```

Need to import from `adapters/` in `core/`? **Create a port interface in domain.**

---

## Git Strategy

- **Branches**: `main` (prod) ← `dev` (staging) ← `feature/*`
- **Commits**: Conventional Commits — `<type>(<scope>): <description>`
- **Merges**: `feature/*` → `dev` and `dev` → `main` always with **Create a merge commit** (no squash: the `dev` rule forbids it and prod CD needs merge commits)
- **Not in repo**: `CHANGELOG.md`, `.env`, `data/gtfs/`
