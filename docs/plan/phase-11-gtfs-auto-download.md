# Phase 11 — Automatic GTFS Download & Version Detection

Automate the full data pipeline: detect new GTFS versions, download, check, import, re-link FGV
station ids, notify the admin.

## Source

No NAP account needed: FGV publishes the feed openly at
`http://www.metrovalencia.es/google_transit_feed/google_transit.zip`. Mobility Database
([mdb-1054](https://mobilitydatabase.org/feeds/gtfs/mdb-1054)) downloads it daily from there
(2026-12-14 version: valid 2026-12-13 → 2027-06-30). `NAP_USERNAME` / `NAP_PASSWORD` were removed.

- Plain `http`: `www.metrovalencia.es` serves an incomplete TLS chain (other projects bundle the
  missing intermediate by hand). The checks below guard against a bad file.
- The host is on FGV's network (193.145.206.187, next to `www.fgv.es`): an IP block on the server
  would also stop the download. The current data keeps working and the admin is told; import by
  hand meanwhile. Mobility Database's hosted copies are a possible mirror (not wired: their legacy
  `latest` URL is stale and the current ones need the API).

## How it works

`TimetableUpdateJob` (in the bot, `timetableUpdates` in public config) runs one minute after start
and daily at 04:30 Madrid; `bun run update:gtfs [--network <id>]` runs it once by hand.

1. **Download** (`GtfsHttpTimetableSource`): 3 attempts, 60 s apart, 120 s timeout; must be a ZIP.
2. **Detect** (`UpdateNetworkTimetable`): SHA-256 of the file against the latest
   `timetable_versions` row. Same file → nothing to do.
3. **Check** (`TimetableUpdatePolicy`): the feed must run today, and stations, routes and trips must
   each be non-empty and at least 50 % of the current version. Otherwise rejected, data kept.
4. **Import** with `ImportTransitData` (atomic), then save the version (service period from
   `ServicePeriod.of`, counts, checksum).
5. **Re-link** FGV station ids (`SyncLiveStationMapping`) as an independent step: if FGV fails the
   previous mapping stays.
6. **Notify** the admin chat for every outcome: updated, download/read failed, rejected (with the
   reasons), sync failed or incomplete. Also when the current timetable has fewer than 14 service
   days left (`TimetableExpiring`), daily until a new one arrives.

The first run on a database without a recorded version imports whatever is published, so a fresh
`prod` gets its data and FGV links without manual steps.

## Done

- [x] Public source instead of NAP client; NAP secrets removed
- [x] `timetable_versions` table (replaces the unused `dataset_versions`), repository + mapper
- [x] `UpdateNetworkTimetable` use case, `TimetableUpdatePolicy`, `ServicePeriod`
- [x] Daily job in the bot + `update:gtfs` script
- [x] FGV station-id sync after each import, admin notifications

## Later

- [ ] Run the FGV station-id sync on its own schedule (e.g. weekly) even without a new GTFS, to
      catch FGV-side changes (new stations, renumbered ids)
- [ ] Single source for the Metrovalencia network id: `import-gtfs.ts` derives it from the zip name
      and `liveDepartures.network` sets it for the FGV sync
- [ ] A mirror source if FGV blocks the server's IP
