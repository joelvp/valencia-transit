# Architecture refactor — multi-network, multi-interface

> Follows the architecture review of 2026-12-14. Approved by the owner the same day: **all phases
> before the first prod deploy.**

## Status

Stacked local branches, one per phase, not pushed yet:

| Phase | Branch                              | State                         |
| ----- | ----------------------------------- | ----------------------------- |
| 0     | `feature/arch-0-characterisation`   | done (commit `b3fed3a`)       |
| 1     | `feature/arch-1-departure-board`    | done (commit `bf6f006`)       |
| 2     | `feature/arch-2-networks`           | done (commit `b399194`)       |
| 3     | `feature/arch-3-live-per-network`   | done (commit `3216c10`)       |
| 4     | `feature/arch-4-telegram-next-to-web` | done (commit `6c0a17a`)     |
| 5     | `feature/arch-5-saved-journeys-locking` | done (commit `d9e013e`)   |

Phase 2 notes for whoever continues:
- Migration `0020` rewrites `saved_journeys` station ids to `metrovalencia:<code>`: back up that
  table before running it on a DB with real data.
- Verified on the real Metrovalencia GTFS (Dec 2026): peak, early morning, Saturday night 24:xx
  service and Christmas day give sensible departures.
- Component/e2e tests seed raw rows; only the store/query tests use `tests/helpers/TimetableFixture`.

Phase 3 notes:
- Two networks sharing every raw code are covered (query, directory, store, departures, live sync).
- `LiveDepartureProviderRegistry` maps network → provider; FGV is registered under
  `liveDepartures.network` (public config, validated against `networks`).
- `fgv_station_ids` stays FGV-only, replaced per network; no migration. See follow-ups.

Phase 4 notes:
- `callbackData.ts` owns every `callback_data` shape (20 actions); the wire format did not
  change, so buttons in old messages keep working.
- `ConversationStore` lives in the Telegram adapter, not in core: conversation steps are a chat
  concern. In memory with a TTL (`telegram.conversationTtlMinutes`, 15).
- ESLint forbids `grammy` / `@grammyjs/*` in `core/` (adapters were already forbidden).

Phase 5 notes:
- Pessimistic lock instead of optimistic versioning (see phase 5). Shared helper
  `core/application/command/changeSavedJourneys.ts`; read-only queries keep `findByUserId`.
- Same lock for the user: `UserRepository.findForChange`, used by `ChangeUserLanguage` and by
  `IdentifyUser` for existing users, so saving `lastSeenAt` can't undo a language change.
- Low risk today (grammY polling handles one update at a time); it matters for the web,
  webhooks/runner or several bot instances.
- Next: open the six PRs into `dev` in order (merge commits), then the first prod deploy.

To resume: branch phase N+1 from the previous phase's branch, brief domain-expert → adapters →
test-engineer with that phase's section below, run `/verify`, update the agents/skills listed in
"Agents and skills", commit. Open the PRs into `dev` in order once the owner says so.

## Why

The hexagonal skeleton is sound, but:

- The core logic (next departures, live/static merge, midnight crossover) lives in a 495-line use
  case, not in the domain.
- Read-only GTFS data is modelled as write-side aggregates with one repository each: ceremony,
  ~8 queries per search, destination filtered in memory.
- **Identity is single-network**: the DB keys are `(id, feed_id)` but domain `StationId`/`LineId`
  are bare strings. Importing a second network (EMT, Metro Madrid…) makes ids collide ("1" is a
  metro line and a bus line) and name search mixes networks.
- Use cases take station _names_ and return entities: Telegram-shaped, awkward for a web client.
- Telegram adapter: string-prefix router, global in-memory conversation state, 12-arg constructor.

## Goals

1. Adding a **network** (another operator, transport mode or city) = a new adapter + one
   registration. No change in `core/`.
2. A **data source** of any shape (GTFS static, real-time API only, both) plugs in behind ports.
3. Adding an **interface** (web/REST) = a new primary adapter. Use cases are id-based and return
   plain views.
4. Business rules live in the domain and are tested without mocks.

Non-goals: multimodal routing across networks, a web UI, implementing a second network now.

## Target model

| Concept             | Meaning                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------ |
| `NetworkId`         | A transit network with its own id space and data sources (`metrovalencia`, later `emt-valencia`). |
| `StationId`/`LineId`| Qualified by network: `{ network, code }`, serialised `metrovalencia:123`.                   |
| Read side           | Query ports returning read models (`TimetableQuery`, `StationDirectory`, `LineCatalog`).    |
| Write side          | Real aggregates only where users change state: `User`, `SavedJourneys`. Import writes through one `TimetableStore` port (`replace(timetable, lines)`). |
| `DepartureBoard`    | Domain service: scheduled runs + live arrivals + now → ordered departures. Works with scheduled-only, live-only or both. |
| Live sources        | `LiveArrivalsProvider` port; a registry adapter routes by `stationId.network`.              |

Domain layout after the refactor:

```
core/domain/
  network/    NetworkId, TransportType
  station/    Station, StationId, StationName, StationLocation, StationDirectory (port)
  line/       Line, LineId, LineColor, LineCatalog (port)
  timetable/  ScheduledRun, TimetableQuery (port), NetworkTimetable, TimetableStore (port),
              Trip, PassingTime, Schedule, BuildLines, DeduplicateTrips   ← import side
  live/       LiveArrival, LiveArrivalsProvider (port), live station links, MatchLiveStations
  departure/  Departure, DepartureBoard, LiveMatchWindow
  time/       TimeOfDay, ServiceDate, ServiceCalendar
  user/  journey/  error/                                               ← unchanged write side
```

`domain/shared/` disappears. GTFS vocabulary (`GtfsData`, `fromGtfsRouteType`) moves to the GTFS adapter.

## Phases

One PR per phase into `dev`, every phase green (`/verify`). Each phase ends by updating the
agents and skills it made stale.

| #   | Phase                                   | Before prod? | Agents                                   |
| --- | --------------------------------------- | ------------ | ---------------------------------------- |
| 0   | Characterisation tests for search       | yes          | test-engineer                            |
| 1   | `DepartureBoard` in domain, id-based use cases, results not exceptions | yes | domain-expert → adapters → test-engineer |
| 2   | Network identity + read/write ports     | **yes** (changes stored ids; free while prod has no data) | domain-expert → adapters → test-engineer |
| 3   | Live arrivals per network               | yes          | domain-expert → adapters                 |
| 4   | Telegram adapter ready to sit next to web | yes        | adapters → test-engineer                 |
| 5   | Locking on `SavedJourneys`              | yes          | domain-expert → adapters → test-engineer |

### 0 — Characterisation tests

Component tests over the real DB that pin today's search behaviour before moving it: midnight
crossover (24:xx), live/static dedup window, `no_more_today` + first tomorrow, not connected,
no service, disambiguation. They must pass unchanged after phases 1–2.

### 1 — Departures in the domain

- `domain/departure/DepartureBoard`: builds scheduled departures (today + crossover), merges live
  arrivals (match window −30/+5 min), sorts, caps, picks first-tomorrow. Pure, no ports.
- `Departure` gets real value objects (`LineRef` with id + colour) instead of `lineName: string`.
- Split `SearchNextDepartures`:
  - `ResolveStation(name)` → `unique | candidates | not_found` (replaces `FindStation` and the
    name lookup inside search).
  - `GetNextDepartures(originId, destinationId, now)` → discriminated union
    (`departures | no_more_today | not_connected | no_service | no_active_service | station_not_found`).
    No exceptions for expected outcomes; returns plain views, not entities.
- Telegram handlers resolve then search; the duplicated `catch` blocks go away.
- Delete the now-unused error classes.

### 2 — Network identity and read/write ports

- `NetworkId`; `StationId` and `LineId` carry it. Mappers build them from `(id, feed_id)`.
- Networks are declared in public config (`id`, display name, timezone). The service calendar is
  per network: a city in another timezone must not use Valencia's clock. Telegram stops
  hard-coding `Europe/Madrid`.
- Read ports:
  - `TimetableQuery.runsBetween(origin, destination, serviceDate, after)` → `ScheduledRun[]`.
    The SQL filters by destination and joins the line, replacing the in-memory filter and the
    route→line lookup.
  - `StationDirectory` (find by id, search by name across networks, list by network) and
    `LineCatalog`.
- **Service activity follows GTFS fully.** Today `findActiveOn` only reads active
  `calendar_dates` rows and ignores the `calendar.txt` weekdays and date range: it works for
  Metrovalencia (every date is listed) and would report "no service" for any feed built on
  weekly patterns. Rule: active if (weekday flag and inside the date range and not removed by an
  exception) or added by an exception. `Schedule.isActiveOn(date)` owns it in the domain; the SQL
  mirrors it and both are tested against the same cases. Queries also filter by network.
- Write port: `TimetableStore.replace(timetable, lines)` replaces the per-entity
  `save/saveAll/deleteByFeedId`. `RouteRepository`, `ScheduleRepository` and `TripRepository` go.
- `scripts/import-gtfs.ts` takes the network explicitly; `GtfsData` and GTFS mappings move to
  `adapters/out/transit-data/gtfs/`.
- Migration: `saved_journeys` and the live station links store qualified station ids.
- Telegram `callback_data` carries qualified ids (fits in 64 bytes).

### 3 — Live arrivals per network

- `LiveArrivalsProvider` keyed by network through a registry adapter; FGV registers for
  `metrovalencia`. Unregistered networks return no live data.
- Live station links are per network (the table already has the column).
- `SyncLiveStationMapping` / `MatchLiveStations` match only against the provider's own network's
  stations (today they take `findAll()`, which spans every network after phase 2).
- `DepartureBoard` covers live-only networks (no timetable) with a test.
- `LiveRouteControl` is FGV-specific: it moves to the FGV adapter, the `/fgv` admin command
  takes it from there.

### 4 — Telegram next to web

- Typed callback codec: one module encodes and decodes every `callback_data` shape; the router
  dispatches on the decoded type.
- `ConversationStore` port with TTL (in-memory adapter now; Postgres later if multi-instance).
- `TelegramBot` takes a single dependencies object; presentation moves out of the router.
- Rule: no use case may need Telegram types. Checked by a lint rule on `core/`.

### 5 — Locking on `SavedJourneys`

Commands do read → change → save on the whole aggregate; two at once for the same user lose an
update or hit a duplicate key (double tap, search + favourite at the same time).

Planned as optimistic locking (version column + one retry). Changed on 2026-12-15 by the owner
to a **pessimistic lock in a transaction**: same guarantee, no migration, no retry, and the
second command simply sees the first one's result. Each command runs
`findForChange` (locks the user's `users` row: it exists whenever saving is possible, rows or
not) → change → `save` inside `TransactionManager.run`; events are published after commit.

## Agents and skills

Updated at the end of the phase that changes them:

| File                     | Change                                                                       | Phase |
| ------------------------ | ---------------------------------------------------------------------------- | ----- |
| `new-usecase`            | id-based inputs, union results, plain views, no throws                        | 1     |
| `domain-expert`          | domain services, read vs write side, network-qualified ids                    | 1–2   |
| `new-aggregate`          | only for state users change; when to use a read model instead; pragmatic VOs | 2     |
| `new-repository`, `new-mapper` | write side only; new section for query ports and read models           | 2     |
| `gtfs-import`            | `TimetableStore`, explicit network, GTFS adapter folder                       | 2     |
| **new** `new-network`    | how to add a network / data source: static importer, live provider, registry  | 3     |
| `adapters`               | sources registry, interface-agnostic primary adapters                         | 3–4   |
| `new-handler`            | callback codec, conversation store port, deps object                          | 4     |
| `test-engineer`, `new-test` | pure domain-service tests, characterisation tests, new ports in mocks      | 0–2   |
| `event-design`, `new-migration`, `verify`, `update-logs` | review, touch only if stale                      | each  |

## Follow-ups

- **Multi-tool agent setup.** The `.opencode/` mirror (plus `AGENTS.md`, `opencode.json`) was
  deleted in phase 0: it had drifted from `.claude/`. Rethink how to support more than one
  coding agent from a single source of truth (e.g. generate one from the other, or symlinks).
- **Live-only networks in `GetNextDepartures`.** `DepartureBoard` handles a network with no
  timetable, but the use case returns `no_active_service` / `no_service` before asking for live
  data, and drops live arrivals whose line is not in `LineCatalog`. Needs a way to know a network
  is live-capable (flag on `Network` or a port query). Do it when such a network exists.
- **Generic live station links.** `fgv_station_ids` is FGV-only. When a second live provider
  needs station links, decide between its own table and a shared one keyed by provider.
- **Async `ConversationStore`.** It is synchronous today. A Postgres store (needed only if the
  bot runs as more than one instance) makes it return promises at every call site.
- **Favourite events have no subscriber.** `FavoriteJourneyAdded` / `Removed` are emitted and
  dropped. Decide whether they feed analytics (or notifications) when that need appears.
