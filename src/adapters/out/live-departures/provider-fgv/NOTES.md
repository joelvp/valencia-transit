# FGV live-departure provider — endpoints & usage notes

The FGV adapters call FGV's (Ferrocarrils de la Generalitat Valenciana /
Metrovalencia) undocumented mobile-app API — it isn't a published public API, so this is
documented here in the open rather than left implicit in code.

## Structure

- `FgvApiClient` — HTTP + session handling (cookies, retry, deadline, User-Agent).
- `hedgedFetch` — `fetch` decorator that resends unanswered requests (see "Hedged requests").
- `LiveDepartureProviderFgv` — station-id lookup + mapping to `LiveArrival`.
- `FgvLiveStationCatalog` — translates FGV's station list into domain `LiveStation`s (matching lives in the domain).

## Endpoints called

All under `https://www.fgv.es/fgv/app/ca/api/v1/V`:

- `GET /horarios-prevision-3/{fgv_station_id}` — live arrivals for one station. Returns
  `previsiones[].trains[]`, each train carrying (among other fields) `seconds` until arrival,
  `destino` (headsign) and a line number. Mapped to the domain-shaped `LiveArrival` — no FGV
  field names or vocabulary cross the `LiveDepartureProvider` port boundary.
- `GET /estaciones` — full station catalogue with FGV's own numeric `estacion_id_FGV`, name, and
  coordinates. Public, no session required. Used by `FgvLiveStationCatalog` (via `scripts/sync-fgv-station-ids.ts`)
  for the mapping, and by `FgvApiClient` purely to prime a session (see below).

## Session handling

FGV tightened `horarios-prevision-3` around 2026-09-21 to sometimes require session cookies
(documented by a third-party open-source client).
Any public catalogue call sets them, `/estaciones` included, so the adapter primes the session
with a plain `GET /estaciones`, reuses the cookie across calls, and on any non-OK response resets
the cookie and retries exactly once before giving up. One deadline covers every request of a call
(`liveDepartures.timeoutMs` for the bot), so a hung endpoint fails fast and the bot falls back to
scheduled data.

## Hedged requests

FGV is bimodal: a request either answers in 300–500 ms or hangs and never answers. Measured on
2026-11-10 (same headers, cookie and User-Agent as the bot, 1500 ms budget, 100 queries per
strategy, interleaved so all saw the same conditions):

| Strategy                             | Failed | p50    | p95    | Requests per query |
| ------------------------------------ | ------ | ------ | ------ | ------------------ |
| Single request (before)              | 10–12% | 350 ms | 550 ms | 1.00               |
| Hedge after 600 ms (now)             | 0%     | 350 ms | 975 ms | 1.10               |
| Fresh TCP/TLS connection per request | 3–10%  | 410 ms | 665 ms | 1.00               |

A longer timeout does not help (a hung request never answers), and a fresh connection is slower
without fixing it. So the container wraps the bot's `fetch` in `hedgedFetch`: if a request has no
answer after `liveDepartures.hedgeAfterMs` (600 ms — above FGV's normal p95), it sends the
same request once more and keeps whichever answers first, aborting the other. Both attempts share
the caller's deadline, so the worst-case wait is unchanged. A request that fails outright also waits
for the 600 ms resend — we have only seen hangs, so that case isn't worth extra code.

Load on FGV: at most 2 attempts per request, and in practice ~1 extra request
every 10 queries. The station-catalogue client (sync script) gets a plain `fetch` and does not hedge.

Session warm-up: `main.ts` calls `container.warmUpLiveDepartures()` at startup (not awaited, failure
only logged), which primes the FGV session via `FgvApiClient.primeSession()`. It lives in the
container, not the `LiveDepartureProvider` port, because it is an FGV detail. Without it, the first
lookup after a start makes two sequential requests (`/estaciones` + `horarios-prevision-3`) inside
one `timeoutMs` budget — if both hang, there's no time left for both hedges.

Not a substitute for a circuit breaker: if FGV is fully down, every lookup still waits
`timeoutMs` (Phase 12).

## Background retries

When a Telegram search shows only scheduled times, it is retried in the background. Two cases:

- **The lookup failed** → retry after 1 s (`liveRetry.firstIntervalSeconds`: a repeated lookup usually
  works at once), then every 3 s (`intervalSeconds`), up to 20 times, each with
  `liveDepartures.backgroundTimeoutMs` (5 s) instead of `timeoutMs`: nobody is waiting, and FGV is
  sometimes slow rather than silent. Of the 287 slow checks of 2026-12-21 to 26 in dev, 63% answered
  within 2.5 s, 84% within 5 s and 93% within 10 s. 5 s because a hung request delays the next try.
- **FGV answered without these trains** → retry after 3 s in case the board was incomplete, then every
  15 s (`liveRetry.notYetIntervalSeconds`) for about 20 min. A
  station's board holds only a few trains, so its reach depends on how busy it is: about 13-15 min
  at Benimaclet, Xàtiva or Colón, over an hour at Foios or Bétera (2026-12-26, 20:15). Before that,
  asking every 3 s finds nothing.

## Known limitations

- No real GPS: `latitude`/`longitude` on trains are always `null`.
- `capacity` is a static per-vehicle nominal value (rolling-stock capacity), not live occupancy —
  never surfaced past this adapter.
- Terminal stations never show trains "toward themselves" in their own live board.
- It's a hybrid system: matches GTFS-static almost to the second most of the time, but real
  deviations do get reflected (and propagate consistently to that vehicle's future stations).

## Legal reasoning for calling an undocumented endpoint

- FGV is a public body (Generalitat Valenciana); this is transit information of clear public
  interest. Reuse of public-sector information is favoured by the EU PSI Directive
  (2003/98/EC, amended 2013/37/EU), transposed in Spain by Ley 37/2007, and the EU ITS Directive
  (2010/40/EU) specifically pushes for open travel data via National Access Points.
- No authentication is bypassed and no access control is circumvented (Código Penal art. 197 bis
  requires exactly that to apply) — every endpoint called here answers anonymous, unauthenticated
  requests, same as any visitor's browser or the official app.
- Endpoints touching personal or financial data (`tarjetas*`, `usuarios/*`, `mensajes/*`,
  purchase/account flows) are out of scope and are never called by this adapter.
- Mitigations we commit to, mirroring how we'd want a third party to treat our own service: an
  honest `User-Agent` naming the bot (`FGV_USER_AGENT` in `FgvApiClient.ts` — never
  impersonating the official app), conservative polling (throttled by config, no tighter than the
  bot actually needs), and isolating this FGV-specific client entirely behind the
  `LiveDepartureProvider` port so it can be swapped out or disabled without touching the rest of
  the app if FGV ever objects.

## Proxy for blocked hosting IPs

- FGV drops HTTPS from some recently transferred hosting IP ranges (seen on Hetzner 46.224.x,
  2.31.x, 5.222.x).
- Setting `FGV_PROXY_URL` to a Cloudflare WARP proxy (e.g. `http://127.0.0.1:40000`) fixes it;
  only FGV calls go through it.
- 2026-12-14: FGV started refusing WARP egress (Bun throws `ERR_PROXY_TUNNEL`, "Proxy refused to
  open a tunnel: 502") while the Hetzner IP worked again. Hence `liveDepartures.route`:
  `direct`, `proxy` or `auto` (direct first, proxy only on connection failures — `proxy_refused` /
  `network`, never on FGV HTTP errors or timeouts). Each route has its own `FgvApiClient` and
  session (`RoutedFgvClient`); `LiveHealthMonitor` alerts the admin on outages, recoveries and
  switches, and `LiveRouteProbe` checks every route every 5 min and moves traffic back to the
  preferred one, or to a route that answers while the current one is declared down. A probe that
  times out is repeated once with a 10 s deadline (`LiveSlowCheckCompleted`) to tell a slow FGV
  from a silent one. Only outages over 30 min reach the admin at once; the rest go to a daily
  summary. See [docs/plan/live-departures-monitoring.md](../../../../../docs/plan/live-departures-monitoring.md).
- Users see the outage too: once the route in use is declared down (`health.minLookups` failed
  lookups in a row within `windowMinutes`, 3 in 15 min), a failed lookup throws
  `LiveSourceDownError`, the result carries `liveDown` and Telegram shows a notice instead of
  the background retry. A one-off failure keeps the retry and no notice. Any success clears it.
- Measured cost: ~+0.3 s latency. The ~1/10 hung requests happen equally without the proxy
  (FGV's own behaviour, handled by `hedgedFetch`).
- Through WARP a normal answer takes 0.6–1.1 s, so the 600 ms hedge fired on almost every lookup
  and the 1.5 s budget dropped live results (2/5 in a 2026-12-01 check). `dev`/`prod` (behind WARP)
  use `hedgeAfterMs: 1000` and `timeoutMs: 2500`; `local` (direct) keeps 600/1500.
- 2026-12-17: the proxy route now goes through our own Cloudflare Worker (`ops/fgv-relay`), which
  FGV still answers. `FGV_RELAY_URL` + `FGV_RELAY_KEY` enable it and take precedence over
  `FGV_PROXY_URL`; `relayedFetch` sends the request to the Worker with the same path plus the
  `x-relay-key` header. Measured from the server it is as fast as direct (both slowed by FGV itself);
  see [docs/infrastructure.md §4c](../../../../../docs/infrastructure.md#4c-cloudflare-worker-relay-proxy-route).
