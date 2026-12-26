# Architecture

How the system is built today. Why it ended up this way: [plan/architecture-refactor.md](plan/architecture-refactor.md).
Rules for writing code in it: [`.claude/rules/code-conventions.md`](../.claude/rules/code-conventions.md).

## Layers

Hexagonal architecture with a DDD core. ESLint enforces the dependency rule.

```
src/
├── core/
│   ├── domain/        # pure model and ports: imports nothing
│   └── application/   # use cases, events, subscribers: imports domain (+ logger)
├── adapters/
│   ├── in/            # primary: Telegram bot (web would sit next to it)
│   ├── out/           # secondary: Postgres, GTFS, FGV, event bus, admin notifier
│   └── container.ts   # builds the infrastructure, no use cases
├── config/            # secrets (env) and public config (committed, per APP_ENV)
└── main.ts            # composition root: container → use cases → bot
scripts/               # other composition roots: import:gtfs, sync:fgv
```

## Networks

A **network** (`NetworkId`, e.g. `metrovalencia`) is declared in public config
(`src/config/environments/`) with its name and timezone. Every station and line id is qualified by
it (`StationId` = `{ network, code }`, `.value` = `"metrovalencia:123"`), so two networks can share
raw codes. Adding a network is config + source adapters, no change in core: see the `new-network`
skill.

## Domain

| Area                   | What lives there                                                                 |
| ---------------------- | -------------------------------------------------------------------------------- |
| `network`              | `Network`, `NetworkId`, `NetworkCatalog`, `TransportType`                        |
| `station`, `line`      | Read models (`Station`, `Line`) and their query ports (`StationDirectory`, `LineCatalog`) |
| `timetable`            | `NetworkTimetable` (what an import produces), `TimetableRun`, query/store ports  |
| `time`                 | `TimeOfDay` (GTFS times past 24:00), `ServiceDate`, `ServiceCalendar`            |
| `departure`            | `DepartureBoard`: next departures, live/scheduled merge, midnight crossover (one journey, or every train leaving a station) |
| `live`                 | `LiveArrival`, `LiveDepartureProvider` port, station matching for live ids       |
| `user`, `journey`, `favorite` | Write-side aggregates: `User`, `SavedJourneys` (favourites + recents), `FavoriteStations` |

**Read side vs write side.** Imported and external data (stations, lines, timetables, live
arrivals) is read through query ports and written only by the import (`TimetableStore`, which
replaces a whole network atomically). Repositories with `find` + `save` exist only for state users
change: `UserRepository`, `SavedJourneysRepository`, `FavoriteStationsRepository`. Commands that change them take a row lock
(`findForChange`).

## Application

| Folder      | Use cases                                                                       |
| ----------- | ------------------------------------------------------------------------------- |
| `query`     | `ResolveStation`, `GetNextDepartures`, `GetStationDepartures`, `ListLines`, `GetLineStations`, `ListSavedJourneys`, `IsFavoriteJourney`, `ListFavoriteStations`, `IsFavoriteStation` |
| `command`   | `IdentifyUser`, `ChangeUserLanguage`, `RecordJourneySearch`, favourite add/remove/rename/move, favourite station add/remove |
| `import`    | `ImportTransitData`, `SyncLiveStationMapping`                                   |
| `event`     | Application events (live health, imports) and their subscribers                 |
| `analytics` | Usage events persisted by `PersistAnalyticsEventsSubscriber`                    |

Use cases take ids and return plain views (`StationView`, `DepartureView`) or a discriminated union
on `type`; they never throw for expected outcomes and know nothing about Telegram.

## Adapters

| Adapter                                  | Role                                                              |
| ---------------------------------------- | ----------------------------------------------------------------- |
| `in/telegram`                            | grammY bot: handlers, buttons (`callbackData.ts`), conversation store, i18n (es/val/en), live retry |
| `out/persistence/drizzle`                | Postgres: schema, query ports, repositories, mappers, transactions |
| `out/transit-data/gtfs`                  | GTFS zip → `NetworkTimetable`                                     |
| `out/live-departures/provider-fgv`       | FGV real-time client, direct/proxy routing, health monitor ([NOTES.md](../src/adapters/out/live-departures/provider-fgv/NOTES.md)) |
| `out/live-departures` (registry)         | Maps each network to its live provider                            |
| `out/event-bus`                          | `InMemoryEventBus` (synchronous)                                  |
| `out/notification`                       | Admin alerts through Telegram (or the log locally)                |

## A departure search, end to end

1. The user taps a favourite or types `Origin - Destination` in Telegram.
2. The handler resolves station names with `ResolveStation` (asks back when ambiguous).
3. `GetNextDepartures` loads the scheduled runs through `TimetableQuery` and asks the network's
   live provider for arrivals (1.5 s timeout, hedged).
4. `DepartureBoard` merges both into departures with line, time and minutes left.
5. The handler formats the view. Without live data it replies with the timetable and
   `LiveRetryScheduler` retries in the background, editing the message when live data arrives.
6. A `DepartureSearched` analytics event is published and stored.

## Data flow

```
Published GTFS ──daily job / update:gtfs──▶ UpdateNetworkTimetable ──▶ ImportTransitData ──▶ TimetableStore
GTFS zip file ──import:gtfs────────────────────────────────────────────▶ ImportTransitData (manual)
FGV stations ──sync:fgv / after each update──▶ SyncLiveStationMapping ──▶ fgv_station_ids
FGV real time ─────────────▶ LiveDepartureProvider (on each search, never stored)
```

Deploy, environments and backups: [infrastructure.md](infrastructure.md) and
[database-environments.md](database-environments.md).
