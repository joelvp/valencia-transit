---
name: new-network
description: "Add a transit network or data source (another operator, transport mode or city): declare it in config, import its static timetable, optionally plug a live provider and link its stations. Use when adding EMT, Metrobús, Cercanías, another city, or a new real-time source."
user-invocable: true
---

**MANDATORY FIRST STEP — run this before anything else:**
```bash
bun ./.claude/hooks/echo_skill_start.ts new-network
```

# New Network

A network (`NetworkId`, e.g. `metrovalencia`) is one operator + mode + area with its own ids and
timezone. Adding one is **config + source adapters**; `core/` does not change. If you find
yourself editing a use case or the domain for a new network, stop and ask why.

## 1. Declare it

Add it to `networks` in every `src/config/environments/<env>.ts`: `{ id, name, timezone }`.
- `id`: lowercase slug, stable forever: it prefixes every stored station id (`emt:1234`).
- `timezone`: IANA zone of the network. Service days are computed in it, never in the server's.

## 2. Static timetable

- **GTFS**: no code. `bun run import:gtfs <zip> --network <id>` (see `gtfs-import`). Check the
  feed's calendar shape (weekly patterns vs exception-only, like Metrovalencia) and line colours;
  add a per-network colour override in `src/adapters/out/transit-data/gtfs/` only if `route_color`
  is missing or wrong.
- **Other format**: a parser in `src/adapters/out/transit-data/<format>/` that builds a
  `NetworkTimetable` with qualified ids, then the same `ImportTransitData` → `TimetableStore.replace`.
- Live-only networks (no timetable) are not supported by `GetNextDepartures` yet: see the
  follow-ups in `docs/plan/architecture-refactor.md`.

## 3. Live arrivals (optional)

Everything lives in `src/adapters/out/live-departures/provider-<name>/`:
- A `LiveDepartureProvider` that maps the operator's answer to `LiveArrival[]` and never throws
  for "no data" (the use case already falls back to scheduled on errors).
- Register it in `container.ts` in the `LiveDepartureProviderRegistry` map under the network id.
  Unregistered networks get `[]`, so step 3 can come later than step 2.
- Operator-specific ops (egress routes, health, kill switch) stay in the provider folder and its
  config block, like FGV's `LiveRouteControl` and `liveDepartures`.

## 4. Station links (only if the live source has its own station ids)

- A `LiveStationCatalog` with `readonly network` set to the network it serves.
- A `LiveStationLinkRepository`: `replaceForNetwork` must delete only that network's links.
  FGV's table is `fgv_station_ids`; a second provider decides then whether a shared table is
  worth a migration (use `new-migration`).
- `SyncLiveStationMapping` matches by normalised name + distance against that network only.
  Run it from a script like `scripts/sync-fgv-station-ids.ts` and read the unmatched report.

## 5. Tests

- Import: a component test with a small fixture of the new feed (calendar shape, colours).
- Live: unit test of the provider's mapping; registry wiring covered by
  `LiveDepartureProviderRegistry.test.ts`.
- Ids: shared codes with other networks must not leak (see
  `tests/component/multi-network-departures.test.ts`).

## Checklist
- [ ] Network in every environment config
- [ ] Timetable imported and spot-checked (peak, night, weekend, holiday)
- [ ] Live provider registered (if any) and stations linked
- [ ] `/verify` green
