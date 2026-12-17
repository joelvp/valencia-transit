# PLAN.md — valencia-transit Project Roadmap

## Goal

Build a transit information system for Valencia's metro. Given an origin and destination station, return the next departures with line, time, and minutes remaining. Initially served via a Telegram bot. Designed to grow into a multi-transport, multi-interface platform.

---

## Tech Stack

| Layer         | Technology                                      | Rationale                                                                  |
| ------------- | ----------------------------------------------- | -------------------------------------------------------------------------- |
| Language      | TypeScript (strict)                             | Type safety, modern ecosystem, single language for all layers              |
| Runtime       | Bun                                             | Fast startup, built-in test runner, Node-compatible                        |
| Bot Framework | grammY                                          | Modern Telegram framework for TS, typed, composable middleware             |
| Database      | PostgreSQL                                      | Solid relational DB, good for schedule queries, `pg_trgm` for fuzzy search |
| ORM / Query   | Drizzle ORM                                     | Type-safe, lightweight, schema-as-code, built-in migrations                |
| Linting       | ESLint + `eslint-plugin-hexagonal-architecture` | Enforce architecture boundaries at lint time                               |
| Formatting    | Prettier                                        | Consistent code style                                                      |
| Deployment    | Hetzner VPS + Coolify                           | Self-managed, git-based deploy via Dockerfile (see Phase 10)               |
| CI/CD         | GitHub Actions                                  | Lint, test, deploy pipeline                                                |

---

## Testing Strategy

Test types, locations and mocking rules: [`.claude/rules/code-conventions.md`](.claude/rules/code-conventions.md#testing-conventions).

---

## GTFS Data Source

- **Source**: FGV publishes it at <http://www.metrovalencia.es/google_transit_feed/google_transit.zip> (also on the NAP, <https://nap.transportes.gob.es/Files/Detail/967>, and catalogued as [mdb-1054](https://mobilitydatabase.org/feeds/gtfs/mdb-1054))
- **Format**: GTFS (ZIP with CSVs) — ~2.12 MB
- **Login required**: No. The bot downloads it daily ([Phase 11](./docs/plan/phase-11-gtfs-auto-download.md))
- **Volume**: ~144 stops, ~206 routes, ~21,695 trips, ~200K stop_times
- **Validity period**: Typically 4-5 months per dataset
- **Key files**: `stops.txt`, `routes.txt`, `trips.txt`, `stop_times.txt`, `calendar.txt`, `calendar_dates.txt`

---

## Phases

Detailed checklists live in [`docs/plan/`](./docs/plan/), one file per phase (finished ones in [`docs/plan/done/`](./docs/plan/done/)) — read only the one you need instead of this whole document.

| Phase | Title                                                  | Status                        | File                                                                                  |
| ----- | ------------------------------------------------------ | ----------------------------- | ------------------------------------------------------------------------------------- |
| 0     | Project Scaffold & Tooling                             | ✅ Done                       | [phase-0-scaffold.md](./docs/plan/done/phase-0-scaffold.md)                           |
| 1     | Domain Model (Entities + VOs + Tests)                  | ✅ Done                       | [phase-1-domain-model.md](./docs/plan/done/phase-1-domain-model.md)                   |
| 2     | CI/CD & Railway Deployment                             | ✅ Historical                 | [phase-2-cicd-railway.md](./docs/plan/done/phase-2-cicd-railway.md)                   |
| 3     | Database Schema & Persistence Adapters                 | ✅ Done                       | [phase-3-database-persistence.md](./docs/plan/done/phase-3-database-persistence.md)   |
| 4     | GTFS Import Pipeline                                   | ✅ Done                       | [phase-4-gtfs-import.md](./docs/plan/done/phase-4-gtfs-import.md)                     |
| 5     | Departure Calculation & Station Queries                | ✅ Done                       | [phase-5-departure-calculation.md](./docs/plan/done/phase-5-departure-calculation.md) |
| 6     | Telegram Bot                                           | ✅ Done                       | [phase-6-telegram-bot.md](./docs/plan/done/phase-6-telegram-bot.md)                   |
| 7     | Event Bus & Event Store                                | ✅ Done                       | [phase-7-event-bus.md](./docs/plan/done/phase-7-event-bus.md)                         |
| 8     | UX & Usability                                         | ✅ Done                       | [phase-8-ux-usability.md](./docs/plan/done/phase-8-ux-usability.md)                   |
| 9     | Live Departures (FGV real-time provider)               | ✅ Done                       | [phase-9-live-departures-fgv.md](./docs/plan/done/phase-9-live-departures-fgv.md)     |
| 10    | Migrate Deployment: Northflank → Hetzner VPS + Coolify | 🚧 In progress                | [phase-10-vps-coolify-migration.md](./docs/plan/phase-10-vps-coolify-migration.md)    |
| 11    | Automatic GTFS Download & Version Detection            | ⏸️ Postponed (after Phase 10) | [phase-11-gtfs-auto-download.md](./docs/plan/phase-11-gtfs-auto-download.md)          |
| 12    | Hardening                                              | 🚧 In progress                | [phase-12-hardening.md](./docs/plan/phase-12-hardening.md)                            |

---

Cross-cutting work outside the numbered phases:

| Work                                                   | Status                | File                                                                               |
| ------------------------------------------------------ | --------------------- | ---------------------------------------------------------------------------------- |
| Telegram buttons, favourites and recents               | ✅ Done               | [telegram-buttons-and-favorites.md](./docs/plan/telegram-buttons-and-favorites.md) |
| Architecture refactor (multi-network, multi-interface) | ✅ Done (PRs #66–#71) | [architecture-refactor.md](./docs/plan/architecture-refactor.md)                   |

---

## Future Phases (Post-MVP)

Not prioritized yet — growth directions.

- **More networks**: EMT buses, Metrobús, Cercanías or another city. A network is config + source adapters, no change in core: see the `new-network` skill.
- **Web interface**: a second primary adapter next to Telegram, reusing the same use cases (they take ids and return plain views).
- **Telegram**: nearest station from the user's location; line → station picker.
- **Advanced features**: push notifications for service disruptions, route planning with transfers.
- **CQRS**: separate read models for analytics vs. departure queries, if write/read load ever need different scaling.

### Open follow-ups from the architecture refactor

- **Multi-tool agent setup**: support another coding agent from `.claude/` as the single source of truth (generated mirror or symlinks).
- **Live-only networks in `GetNextDepartures`**: it returns `no_active_service` / `no_service` before asking for live data. Needs a way to know a network is live-capable. Do it when such a network exists.
- **Generic live station links**: `fgv_station_ids` is FGV-only. Decide between a table per provider or a shared one when a second live provider appears.
- **Async `ConversationStore`**: synchronous and in memory today; a Postgres store is only needed with more than one bot instance.
- **Favourite events have no subscriber**: `FavoriteJourneyAdded` / `Removed` are emitted and dropped.

---

## Key Technical Decisions

1. **Domain-driven, not GTFS-driven**: The domain models stations, lines, schedules, and trips as business concepts. GTFS is just one import format handled by an adapter.
2. **Co-located tests**: TS best practice. Tests live next to their source files, not in a separate tree.
3. **Manual DI over framework DI**: A simple factory function in `src/adapters/container.ts` is sufficient. No `@Injectable()` decorators coupling domain to frameworks.
4. **TypeScript for ETL**: GTFS parsing is simple CSV → domain mapping. Keeping it in TS avoids a Python/TS interop boundary and shares domain types.
5. **Sync events (MVP)**: `InMemoryEventBus` is sufficient for analytics. Async event bus (RabbitMQ/Redis) only if needed for performance or multi-service communication.
6. **No cache initially**: ~200K rows in Postgres is fast enough for schedule queries. Add caching only if there's a measured performance problem.
7. **ESLint enforced architecture**: `eslint-plugin-hexagonal-architecture` prevents accidental dependency rule violations at lint time, not just by convention.
8. **Early CI/CD**: CI and deployment set up in Phase 2, before database work. Ensures quality gates are in place from the start and deployment is never a bottleneck.
9. **Networks as first-class config**: every station and line id is qualified by its network (`metrovalencia:123`), so a new operator, mode or city is config + adapters.
10. **Read side vs write side**: imported and external data is read through query ports; repositories exist only for state users change (`User`, `SavedJourneys`).

---

## Risks and Mitigations

| Risk                                           | Mitigation                                                                                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| MetroValencia GTFS unavailable or incomplete   | Verify data source before starting Phase 4. Have sample fixtures for testing.                                                              |
| Schedules don't match reality                  | Disclaimer in bot: "Planned schedules. Real times may vary."                                                                               |
| Ambiguous station names                        | Fuzzy search with confirmation. "Did you mean Xàtiva?"                                                                                     |
| GTFS URL changes or a broken feed is published | Daily check notifies the admin; a feed that fails the checks is never imported. Manual `import:gtfs` as fallback.                          |
| GTFS times > 24:00:00                          | Handle in `TimeOfDay` VO (wrap to next day).                                                                                               |
| Telegram rate limiting                         | `@grammyjs/ratelimiter` middleware.                                                                                                        |
| FGV real-time endpoint blocks the server IP    | Fallback to timetable; proxy route through our Cloudflare Worker relay; see [infrastructure.md §9](./docs/infrastructure.md#9-open-items). |
