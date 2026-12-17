---
name: gtfs-import
description: "GTFS data import pipeline: parse a network's GTFS ZIP into a NetworkTimetable and replace it atomically. Use when implementing or modifying the GTFS ETL (Metrovalencia's published feed, its automatic daily update, or any other GTFS network)."
user-invocable: false
---

# GTFS Import

ETL pipeline for importing a network's GTFS static data. GTFS is one source format among others: everything GTFS-specific lives in `src/adapters/out/transit-data/gtfs/`; `core/` only sees `NetworkTimetable`. For a network without GTFS see `new-network`.

## Architecture

```
GTFS ZIP (downloaded by GtfsHttpTimetableSource, or a file)
  → GtfsParser.parse(zip, network)   (path or bytes)   (adapter: CSV → NetworkTimetable, qualified ids)
    → ImportTransitData               (use case: dedup trips, BuildLines, transport types)
      → TimetableStore.replace(...)   (one transaction: delete the network, insert all)
```

## Domain Model

Two distinct concepts derived from GTFS:

- **`Route`** — operational unit. Maps to GTFS `route_id` (e.g. `"V4-114-98"`). Has an unordered set of stations (all stops from all its trips). No color. Persisted in `routes` + `route_stations`.
- **`Line`** — commercial line the traveler sees (e.g. `"4"`). Keyed by `route_short_name`. Has a canonical ordered stop sequence built with the **station coverage filter** (see below). Color hardcoded. Persisted in `lines` + `line_stations`.

## Station Coverage Filter (for line_stations)
1. Group routes by `route_short_name`
2. Keep **canonical routes**: those with ≥ 15% of the max trip count in the group (filters depot runs and short turns)
3. Count total trips across all canonical routes for this line
4. For each station: keep if it appears in ≥ 15% of those trips (filters shared-track minority stops like Machado/Benimaclet on L5)
5. Order using the longest canonical trip as sequence reference

## Line colours and network quirks

Precedence: a per-network override table in the GTFS adapter
(`src/adapters/out/transit-data/gtfs/`, keyed by network then line code) wins; otherwise
`routes.txt` `route_color`; otherwise no colour. Metrovalencia is fully overridden because its
`route_color` is unreliable (shared track segments carry the adjacent line's colour). Never
hard-code a network's colours or line codes in `core/`.

## Import Strategy
- **Per network, idempotent**: `TimetableStore.replace` deletes everything of that network and re-inserts it in one transaction; other networks are untouched
- **Why**: GTFS datasets are full snapshots, not incremental updates
- **Network must be declared** in public config (`networks`); otherwise the use case returns `unknown_network`
- **Ids**: stations and lines get qualified ids (`StationId.of(network, stop_id)`); `RouteId`, `ScheduleId`, `TripId` stay plain
- **Service activity**: keep both `calendar.txt` (weekdays + range) and `calendar_dates.txt` (exceptions); `Schedule.isActiveOn` and the SQL apply the full GTFS rule
  - **Metrovalencia quirk**: every `calendar.txt` row has all weekday flags at 0; service runs only on dates listed in `calendar_dates.txt` (all `exception_type=1`). The full rule yields the same result; keep the "exception-only schedule" cases in `ScheduleActivityCases.ts`

## Automatic update

`UpdateNetworkTimetable` wraps `ImportTransitData` for the daily job (`TimetableUpdateJob`, `bun run update:gtfs`):
download the feed URL from public config (`timetableUpdates.feeds`), compare its SHA-256 with the
latest `timetable_versions` row, check it with `TimetableUpdatePolicy` (runs today; stations, routes,
trips ≥ `minRetainedSharePercent` of the current version), import, save the version, then the job
re-runs `SyncLiveStationMapping`. Outcomes are events the admin is notified of. Details:
`docs/plan/phase-11-gtfs-auto-download.md`.

## Key Components
- `src/adapters/out/transit-data/gtfs/GtfsParser.ts` — CSV → `NetworkTimetable` (also `route_type` → `TransportType`)
- `src/core/application/import/ImportTransitData.ts` — orchestrator use case
- `src/core/domain/timetable/` — `NetworkTimetable`, `TimetableStore`, `BuildLines`, `DeduplicateTrips`
- `src/adapters/out/persistence/drizzle/repositories/TimetableStoreDrizzle.ts` — atomic replace
- `scripts/import-gtfs.ts` — `bun run import:gtfs <zip> --network <id>` (manual, a specific file)
- `src/core/application/import/UpdateNetworkTimetable.ts`, `src/adapters/in/scheduler/TimetableUpdateJob.ts`, `scripts/update-gtfs.ts` — automatic update

## Data Flow
1. Download the ZIP from the network's feed URL (Metrovalencia: `metrovalencia.es/google_transit_feed/google_transit.zip`, plain http) or take a local file
2. Extract CSV files (stops.txt, routes.txt, trips.txt, stop_times.txt, calendar.txt, calendar_dates.txt)
3. Parse each CSV with `GtfsParser.parse(zip, network)`:
   - `stations` from stops.txt
   - `routes` from routes.txt (one per route_id)
   - `lines` from routes.txt grouped by route_short_name (canonical stop sequence from best trip)
   - `schedules` + exceptions from calendar.txt + calendar_dates.txt
   - `trips` from trips.txt (ALL trips, no canonical filter)
4. `ImportTransitData` drops truncated duplicate trips, builds lines, derives station transport types
5. `TimetableStore.replace` deletes the network's rows and bulk-inserts them in FK-safe order, in one transaction
6. Publish the `TransitDataImported` application event with record counts (after commit)
7. Return import summary

## Why TypeScript for ETL
- Same language as the rest of the app
- Domain entities are reused (no separate data models)
- Type safety from CSV to DB
