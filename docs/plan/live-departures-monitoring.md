# Live departures — monitoring, admin alerts and route switching

> Part of [Phase 12 — Hardening](./phase-12-hardening.md). Agreed on 2026-12-14.

## Why

On 2026-12-14 the `dev` bot had shown no live times since at least the 2026-12-13 21:43 deploy,
and nobody noticed. FGV started refusing Cloudflare WARP egress (`CONNECT` → 502,
`Cloudflare-Proxy;error=connection_refused`), while the Hetzner IP it used to block now reaches FGV
directly. Every lookup silently fell back to scheduled times; the only trace was a `WARN` line per
search. Reconnecting WARP did not help; the fix was removing `FGV_PROXY_URL` in Coolify.

Two gaps: no **alert** when live data stops, and no **easy way to switch** between direct and
proxy (it needs a Coolify change and a redeploy). FGV has flipped once each way already
(see [`provider-fgv/NOTES.md`](../../src/adapters/out/live-departures/provider-fgv/NOTES.md)), so
both will be needed again.

## Design

### 1. Live health monitor + admin alert

- A `LiveHealthMonitor` (adapter side, wraps the FGV provider) records every FGV outcome per
  route: success, or a classified failure — `proxy_refused` (CONNECT 4xx/5xx), `timeout`,
  `http_<status>`, `session`, `network`.
- State per route: `up` / `down`. Goes `down` when a window has no successes (e.g. ≥ 3 lookups
  and 0 OK in the last 15 min, so 5-min probes alone can trigger it); goes `up` on the first
  success. Thresholds in public config (`liveDepartures.health.*`).
- **Edge-triggered only**: it emits an event on each transition, never one per failure.
  - `LiveDeparturesUnavailable { route, reason, since, failures }`
  - `LiveDeparturesRecovered { route, downForMinutes }`
  - `LiveRouteSwitched { from, to, reason }` (see section 3)
- These are application events (system events, persisted in `system_events`). A subscriber sends
  them to the admin through a new port `AdminNotifier`; adapter `TelegramAdminNotifier` posts to
  `ADMIN_CHAT_ID` (already in the secrets) with the same bot. Message example:
  `⚠️ FGV en directo caído (proxy): proxy_refused 502 · 12 fallos desde 21:43 · directo: OK`.
- Fail-safe: a notifier error is logged and swallowed; it never affects searches.
- State survives restarts: on startup `restoreLiveHealth` reads each route's latest
  unavailable/recovered event from `system_events` and re-enters a down route silently (no
  repeated alert; `Recovered` still reports the full outage).
- Shares its state with the circuit breaker planned in Phase 12 (item 1 of "Resilient live
  departures"): the breaker should read this monitor instead of keeping its own counters.

### 2. Periodic probe (no user traffic needed)

- Every 5 min (public config), probe a fixed station once **per configured route** (direct and,
  if `FGV_PROXY_URL` is set, proxy), and feed the results to the monitor.
- Catches outages at night or with no users, and tells which route works ("proxy down,
  direct OK"), which is what the alert needs to be actionable.
- One request per route every 5 min: negligible load on FGV. Skipped when live departures are
  disabled.

### 3. Route strategy: `direct` | `proxy` | `auto`

- New public config `liveDepartures.route: "direct" | "proxy" | "auto"` (default `auto` in
  `dev`/`prod`, `direct` in `local`). The proxy URL stays a secret (`FGV_PROXY_URL`); `proxy` and
  `auto` without it behave as `direct`, with a startup warning.
- `auto`: a `RoutedFetch` holds both fetchers and a current route (starts on the preferred one,
  `liveDepartures.preferredRoute`, default `direct`).
  - On a **connection-level** failure of the current route (`proxy_refused`, connect error), retry
    the same request on the other route within the same `timeoutMs` deadline, and stick to it if
    it answers. FGV HTTP errors and plain slowness do **not** switch (they would on both routes).
  - The probe moves traffic back to the preferred route once it is healthy again.
  - Every switch emits `LiveRouteSwitched` → admin alert.
- Each route keeps its own FGV session (cookies), since the session may be tied to the egress IP.
- Hedging (`hedgedFetch`) wraps the routed fetch, unchanged.

### 4. `/fgv` admin command

- Only for `ADMIN_CHAT_ID`; ignored (no reply) for anyone else.
- `/fgv` → status of each route (up/down, last success, last error, current route).
- `/fgv route direct|proxy|auto` → runtime override, in memory; a restart goes back to the config.
  Emits `LiveRouteSwitched` with reason `manual`.

## Build order

- [x] **A. Alerts** — failure classification in the FGV client, `LiveHealthMonitor`, the three
      events, `AdminNotifier` port + `TelegramAdminNotifier`, subscriber, wiring in `main.ts`.
- [x] **B. Route strategy** — `liveDepartures.route` / `preferredRoute` config, `RoutedFetch` with
      per-route sessions, container wiring, `LiveRouteSwitched`.
- [x] **C. Periodic probe** — scheduler in `main.ts` (stopped on graceful shutdown), probe
      station in public config.
- [x] **D. `/fgv` command** — port `LiveRouteControl` (core/application/live), `fgvHandler`;
      registered before the text handler, silent for non-admins.
- [x] Update `provider-fgv/NOTES.md` (proxy section: FGV now refuses WARP; `auto` route) and
      `docs/infrastructure.md` (WARP is now a fallback, not the default path).

A + B would have fixed and reported the 2026-12-14 outage on their own; C covers quiet hours.

## Update 2026-12-21: quieter alerts, switch on outage, slow checks

On 2026-12-20 (18:42–20:33 Madrid) both routes timed out almost together, several times, and
recovered after 15–36 min: FGV itself, since the relay and our server are different networks.
Only the 5-min probes saw it, and the admin chat got a message per route and per transition.

- **Alerts**: `NotifyAdminOfLiveHealthSubscriber` only alerts outages still going after
  `liveDepartures.alerts.notifyAfterMinutes` (30) from their first failure, one message for every
  route down at that moment, and announces the recovery only of an alerted outage (recoveries
  within a minute share a message). Route switches are no longer sent.
- **Daily summary**: `SendLiveHealthSummary`, run by `LiveHealthSummaryJob` at
  `alerts.dailySummaryAt` (23:00), reads the last 24 h of `system_events`: outages per route
  (count, total, longest, still down), route switches and slow checks. Nothing is sent on a day
  without outages.
- **Switch on outage**: the probe moves traffic to another route that just answered when the
  current one is declared down (`LiveRouteSwitched` reason `current_down`), and back to the
  preferred route as before. Still no per-request failover on timeouts.
- **Slow check**: after a probe that timed out, one more lookup with `probe.slowCheckTimeoutMs`
  (10 s), outside route health, stored as `LiveSlowCheckCompleted` (`answeredInMs` or null).
  If FGV mostly answers late rather than never, raising `timeoutMs` would help users.

## Agents

Mostly adapter work, plus new events: `adapters` (client, monitor, routed fetch, notifier,
Telegram command, config, wiring; load the `event-design` skill for the events) →
`test-engineer` (unit tests for the monitor transitions and `RoutedFetch` failover; integration
test of the notifier with a fake Telegram API). Ask before delegating, per `CLAUDE.md`.

## Open questions

- Window and thresholds for `down` (start with ≥ 3 lookups, 0 OK, 15 min; tune with real data).
- Should `prod` alerts and `dev` alerts go to different chats? (Today one `ADMIN_CHAT_ID` per
  environment; prefix the message with `APP_ENV` either way.)
