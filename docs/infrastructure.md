# Infrastructure — Hetzner VPS + Coolify

How the bot runs in `dev`/`prod`: the server, its firewall, Coolify, the WARP egress proxy, GitHub,
secrets and the manual runbooks. State as of **2026-12-02** (Phase 10 in progress, see
[phase-10-vps-coolify-migration.md](plan/phase-10-vps-coolify-migration.md)).

> **This repository is public.** Real IPs, resource UUIDs, the host-key fingerprint and token
> locations live in a private file outside the repo (`~/.config/coolify/valencia-transit-infra.private.md`,
> mirrored in the password manager). Here they appear as `<SERVER_IP>`, `<HOME_IP>`, etc.
> Never commit secrets or those values.

## Overview

```mermaid
flowchart LR
  user([Telegram user]) <--> tg[Telegram API]
  subgraph hetzner["Hetzner Cloud · CX23 · Helsinki"]
    fw{{Cloud Firewall<br/>valencia-transit-fw}}
    subgraph host["Ubuntu 24.04 host"]
      warp[warp-svc<br/>proxy 127.0.0.1:40000]
      bridge[warp-proxy-bridge<br/>socat 10.0.1.1:40000]
      subgraph net["Docker network 'coolify' 10.0.1.0/24"]
        bot[bot-dev<br/>Bun · :3000 /health]
        pg[(postgres-dev<br/>PG 17)]
        coolify[Coolify 4.7.10<br/>:8000]
        traefik[Traefik<br/>:80/:443]
      end
    end
  end
  bot -- long polling --> tg
  bot -- DATABASE_URL --> pg
  bot -- "FGV_RELAY_URL (proxy route)" --> relay[Cloudflare Worker<br/>valencia-transit-fgv-relay] --> fgv
  bot -. "FGV_PROXY_URL (unused: FGV refuses WARP)" .-> bridge --> warp
  warp -- WireGuard tunnel --> cf[Cloudflare WARP edge] --> fgv[FGV API<br/>www.fgv.es]
  coolify -- GitHub App: clone --> gh[GitHub<br/>joelvp/valencia-transit]
  gh -- "CD job: Tailscale (tag:ci) → POST /api/v1/deploy" --> coolify
  laptop([Laptop]) -- Tailscale: SSH 22 · panel/API 8000 --> host
  internet([Internet]) -- 80/443 only --> fw --> traefik
```

Everything outbound from the server leaves directly with `<SERVER_IP>`. FGV calls also go direct
by default; WARP is a fallback route the bot switches to on its own if FGV refuses the direct one
(section 4).

## 1. Hetzner Cloud

| Item         | Value                                                                       |
| ------------ | --------------------------------------------------------------------------- |
| Project      | `valencia-transit`                                                          |
| Server       | `valencia-transit` — CX23 (Cost-Optimized, x86), 2 vCPU, 4 GB RAM, 40 GB SSD |
| Location     | Helsinki (`hel1`)                                                           |
| Image        | Ubuntu 24.04 LTS (chosen over 26.04: Coolify only lists ≤ 24.04 as supported) |
| Networking   | Public IPv4 `<SERVER_IP>` + IPv6 `<SERVER_IPV6>`; no private network         |
| Backups      | Hetzner backups **off** (Postgres backups go to R2 from Coolify, see [Backups](#backups)) |
| Price        | ~€7.25/month incl. VAT (server €6.64 + IPv4 €0.61), billed hourly           |
| Account      | ⚠️ 2FA not enabled yet on the Hetzner account                               |

**Availability:** Cost-Optimized (CX/CAX) types have been "Limited availability" since mid-2026 and
restock for minutes at a time. If the server must be recreated and no CX is offered, check other EU
locations; any location works as long as FGV accepts either the server IP or WARP.

**FGV blocks recently transferred IP ranges.** FGV drops TCP 443 from hosting ranges that changed
owner recently (stale GeoIP/reputation): Hetzner `46.224.x`, `2.31.x` (Nuremberg) and `5.222.x`
(Helsinki, Hetzner since 2026-11-15) are all blocked; older ranges such as `142.132.x` work. Range age
can be checked with RIPEstat:
`https://stat.ripe.net/data/routing-history/data.json?resource=<ip>`. We don't chase IPs any more —
WARP (section 4) is the fallback when the server IP is blocked.

**Reused IP:** Hetzner gave the production server the same IPv4 as a deleted test server, so SSH
warned "REMOTE HOST IDENTIFICATION HAS CHANGED". Expected after recreating a server: compare the
fingerprint with `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` in the Hetzner web console, then
`ssh-keygen -R <SERVER_IP>`.

## 2. Firewall (`valencia-transit-fw`)

Hetzner Cloud Firewall, applied to the server. It filters **before** traffic reaches the VM, so
Docker's own iptables rules cannot bypass it.

Since 2026-12-02 nothing administrative is reachable from the internet; admin access goes through
Tailscale (section 2b).

| Port       | Proto | Source                        | Purpose                                            |
| ---------- | ----- | ----------------------------- | -------------------------------------------------- |
| 80, 443    | TCP   | Any IPv4 / IPv6               | Traefik (no app published yet → 503)               |
| 41641      | UDP   | Any IPv4 / IPv6               | Tailscale direct (WireGuard) connections           |
| _outbound_ | —     | no rules = everything allowed | Docker pulls, GitHub, Telegram, WARP, Tailscale    |

Closed to the internet: `22` SSH, `8000` Coolify panel/API, `6001` realtime, `6002` web terminal
(all reachable over Tailscale), plus `8080` Traefik dashboard, `40000` WARP bridge and `5432`
Postgres, which were never opened.

- UDP 41641 only lets authenticated tailnet peers in. Without it Tailscale still works through its
  DERP relays, just slower (e.g. from mobile data).
- **Locked out?** The Hetzner web console (`>_`) works without SSH or the firewall. As a last resort,
  add a temporary TCP 22 rule for your current IP (`curl -4 ifconfig.me`) and remove it afterwards.

## 2b. Tailscale (admin access)

Private WireGuard mesh ("tailnet", free plan, account `joelvp@github`) between the laptop and the
server. Replaces firewall allow-lists: the mobile carrier rotates the exit IP per connection, which
kept locking us out.

| Machine            | Tailscale IP          | Notes                                                    |
| ------------------ | --------------------- | -------------------------------------------------------- |
| `valencia-transit` | `<SERVER_TS_IP>`      | Server. **Key expiry disabled** (else access dies after 180 days) |
| `omen-joel`        | `<LAPTOP_TS_IP>`      | Laptop (Arch/Omarchy, `tailscaled` service)              |

- Server joined with `tailscale up --hostname=valencia-transit --accept-dns=false` (official install
  script). `--accept-dns=false` keeps the host's and Docker's DNS untouched.
- Use `ssh root@<SERVER_TS_IP>` and `http://<SERVER_TS_IP>:8000` for the panel/API. Traffic on the
  `tailscale0` interface never touches the Hetzner firewall, so 6001/6002 work too.
- Check: `tailscale status`, `tailscale ping valencia-transit` ("via <SERVER_IP>:41641" = direct).
- New device: install Tailscale, log in with the same account, approve it in the admin console.

## 3. Host (Ubuntu)

- **SSH:** `root` only, key-based, reachable only over Tailscale. Root password is locked
  (`passwd -S` → `L`); `PermitRootLogin without-password`. Passwords and keyboard-interactive auth
  are off (`/etc/ssh/sshd_config.d/10-no-passwords.conf`).
- **Updates:** `unattended-upgrades` enabled (Ubuntu default). It never reboots: when
  `/run/reboot-required` exists, reboot by hand (about 40 s without bot on 2026-12-26; everything
  starts by itself).
- **Logs:** Docker writes container logs to journald (`/etc/docker/daemon.json`, tag = container
  name), so they survive deploys; `json-file` lost them each time. journald keeps 30 days of
  everything (`/etc/systemd/journald.conf.d/retention.conf`). A container only uses the driver set
  when it was created: those from before 2026-12-26 switch when they are recreated.
- **Docker** 29.x, installed by the Coolify script. Address pool `10.0.0.0/8` in /24 blocks:
  `docker0` 10.0.0.1, `coolify` 10.0.1.1, `source_default` 10.0.2.1.
- **Coolify's own SSH key:** Coolify manages Docker by SSH-ing into this host as root from its
  container (`10.0.1.x` → `host.docker.internal:22`, never through the Hetzner firewall). Its private
  key is in `/data/coolify/ssh/keys/`; the public one is the `coolify` line in
  `/root/.ssh/authorized_keys`. **Don't remove that line** or deploys stop; regenerate it from Coolify
  → Keys & Tokens → Private Keys if it gets lost.
- **Host services we added:** `warp-svc` (Cloudflare) and `warp-proxy-bridge` (socat), see section 4.
- **All host changes are scripted** in [`ops/server-setup.sh`](../ops/server-setup.sh) (SSH
  hardening, Tailscale, WARP, the bridge unit, log retention and an FGV check). It is idempotent: re-running it on
  a configured server changes nothing. Run it from the laptop:
  `ssh root@<SERVER_TS_IP> 'bash -s' < ops/server-setup.sh`.

## 4. WARP egress proxy (FGV only, fallback route)

**Why:** FGV blocked the server's IP range. Cloudflare WARP tunnels the request so FGV sees a
Cloudflare IP. Decided 2026-11-30 instead of changing provider. Only FGV calls use it; Telegram,
GitHub, Postgres etc. go direct.

**2026-12-14: FGV flipped.** It now refuses WARP egress (`CONNECT` → 502,
`Cloudflare-Proxy;error=connection_refused`; reconnecting WARP didn't help) while the server IP
reaches FGV directly. Live departures had silently fallen back to scheduled times. Since then the
bot uses `liveDepartures.route: "auto"` (`dev`/`prod`): direct first, WARP only if direct can't
connect, a probe every 5 min that moves traffic back, and a Telegram alert to `ADMIN_CHAT_ID` on
every outage, recovery and route switch (plan:
[live-departures-monitoring.md](./plan/live-departures-monitoring.md)). `FGV_PROXY_URL` is what
enables the fallback; without it the bot goes direct only.

**How it is wired:**

1. Official `cloudflare-warp` package from `pkg.cloudflareclient.com` (apt), registered with the free
   consumer WARP (`warp-cli registration new`).
2. `warp-cli mode proxy` + `warp-cli proxy port 40000` → HTTP/SOCKS5 proxy on `127.0.0.1:40000`.
   Proxy mode does **not** touch the host's routing, so SSH and everything else are unaffected.
   (Never run `warp-cli connect` in the default tunnel mode on this server: it would route all
   traffic, SSH included, through WARP.)
3. Containers can't reach the host's loopback, so the systemd unit
   `/etc/systemd/system/warp-proxy-bridge.service` runs
   `socat TCP-LISTEN:40000,bind=10.0.1.1,fork,reuseaddr TCP:127.0.0.1:40000`. It listens **only** on
   the `coolify` Docker network gateway, not on the public interface (also closed in the firewall).
4. The app gets `FGV_PROXY_URL=http://10.0.1.1:40000`; `proxiedFetch` adds Bun's `proxy` option to
   the proxy-route FGV client only (see [provider-fgv/NOTES.md](../src/adapters/out/live-departures/provider-fgv/NOTES.md)).

**Measured:** FGV answers 0.6–1.1 s through WARP vs 0.45–0.6 s direct. FGV's own ~1/10 hangs happen
either way. Hence `dev`/`prod` use `timeoutMs: 2500`, `hedgeAfterMs: 1000` (`local`: 1500/600);
after the change 10/10 test lookups returned live data.

**Why not a container:** the community image (`caomingjun/warp`) needs `NET_ADMIN` + `/dev/net/tun`
and third-party code; a host install of the official package is what we tested and auto-updates with
apt. Trade-off: it is not visible in Coolify's panel.

**Operate:**

```bash
warp-cli --accept-tos status                  # expect "Connected"
systemctl status warp-svc warp-proxy-bridge
# from a container on the coolify network (what the bot does):
docker run --rm --network coolify curlimages/curl:8.11.1 -sS -o /dev/null -w "%{http_code}\n" \
  -x http://10.0.1.1:40000 https://www.fgv.es/fgv/app/ca/api/v1/V/estaciones
# compare with direct (if direct is 200 and WARP fails, FGV is refusing WARP):
docker run --rm --network coolify curlimages/curl:8.11.1 -sS -o /dev/null -w "%{http_code}\n" \
  https://www.fgv.es/fgv/app/ca/api/v1/V/estaciones
# if WARP misbehaves:
warp-cli --accept-tos disconnect && warp-cli --accept-tos connect
```

If Coolify ever recreates the `coolify` network with another gateway, update the `bind=` in the
unit and `FGV_PROXY_URL`.

## 4b. Plan B candidate: home egress over Tailscale (not set up)

**Status:** discarded on 2026-12-16 (no always-on device at home). The plan B is the Cloudflare
Worker relay, [section 4c](#4c-cloudflare-worker-relay-proxy-route).

**When:** FGV blocks the server IP **and** keeps refusing WARP (both `/fgv` routes `CAÍDA`).

**Idea:** FGV calls leave from a home connection, a Spanish residential IP that FGV is very
unlikely to block. A small always-on device at home (Raspberry Pi, NAS, old laptop) joins the
tailnet and runs an HTTP proxy. The bot needs no code change: the proxy is just another
`FGV_PROXY_URL`, used as the `proxy` route in `auto` mode.

```mermaid
flowchart LR
  bot[bot container] -- FGV_PROXY_URL --> bridge[socat 10.0.1.1:40001<br/>on the server]
  bridge -- tailnet --> home[home device<br/>tinyproxy :8888]
  home -- home IP --> fgv[FGV API]
```

**Not an exit node:** a Tailscale exit node would route all of the server's traffic (Telegram,
GitHub, Coolify) through home. A plain proxy keeps it to FGV only, like WARP.

**Steps:**

1. Home device: install Tailscale, join the tailnet with key expiry disabled, then install
   `tinyproxy` listening only on its Tailscale IP (`Listen <HOME_TS_IP>`, `Port 8888`,
   `Allow <SERVER_TS_IP>`, and `ConnectPort 443` so it only tunnels HTTPS).
2. Tailscale ACL: allow only `valencia-transit` → home device port 8888.
3. Server: a second bridge unit like `warp-proxy-bridge`, e.g. `home-proxy-bridge.service` running
   `socat TCP-LISTEN:40001,bind=10.0.1.1,fork,reuseaddr TCP:<HOME_TS_IP>:8888`. Containers can't use
   the host's `tailscale0` reliably, and the bridge keeps the same pattern as WARP. Add it to
   `ops/server-setup.sh`.
4. Check from a container, as in section 4:
   `docker run --rm --network coolify curlimages/curl:8.11.1 -sS -o /dev/null -w "%{http_code}\n" -x http://10.0.1.1:40001 https://www.fgv.es/fgv/app/ca/api/v1/V/estaciones`
   should print `200`.
5. Coolify: set `FGV_PROXY_URL=http://10.0.1.1:40001` (runtime only, literal) and restart.
   `/fgv` should show `proxy: OK` after the next probe.

**Trade-offs:** free and the most likely to get through, but live times now depend on the home
device and connection being up (`auto` still tries direct first, and a home outage triggers the
usual `proxy` alert). It adds ~home-upload latency; check `timeoutMs` still fits. Other options if
home isn't possible: a Hetzner IP from an older range (e.g. `142.132.x`, a lottery, see section
1), or a paid proxy with a fixed IP.

## 4c. Cloudflare Worker relay (proxy route)

**Why:** FGV refuses WARP egress since 2026-12-14, but answers requests from Cloudflare Workers
(another project, [Xarxa](https://github.com/JieGH/vibe_VLCmetroMap), serves its live map that way).
A small Worker in Joel's Cloudflare account forwards the bot's FGV calls, so the `proxy` route
leaves from Cloudflare's IPs instead of the server's. It is for FGV blocking the server IP, not for
FGV's own outages or hangs (those affect every route).

**What it is:** `ops/fgv-relay/worker.js`, deployed as `valencia-transit-fgv-relay` on
`https://valencia-transit-fgv-relay.joelvp.workers.dev` (free plan: 100,000 requests/day). It forwards
only `GET .../estaciones` and `.../horarios-prevision-3/{id}`, requires the `x-relay-key` header
(Worker secret `RELAY_KEY`), and passes cookies both ways so the FGV session works unchanged. Details
and deploy steps: [ops/fgv-relay/README.md](../ops/fgv-relay/README.md).

**Wiring:** Coolify env vars `FGV_RELAY_URL` and `FGV_RELAY_KEY` (runtime, literal). With both set,
`relayedFetch` rewrites the proxy-route client's requests to the Worker and adds the key; they take
precedence over `FGV_PROXY_URL`. With neither, the proxy route falls back to `FGV_PROXY_URL` (or
none).

**Measured (2026-12-17, 18:30, from bot-dev's network, 100 interleaved rounds, 2.5 s budget, no
hedging):** direct 12/100 unanswered, p50 1031 ms, p95 1409 ms; relay 8/100 unanswered, p50 945 ms,
p95 1729 ms. All failures were FGV not answering in time on both routes, no refusals. FGV was slow
that afternoon (usual direct p50 ~350 ms). The Worker ran in Cloudflare's Warsaw colo (`WAW`), not
Madrid: Cloudflare runs it where the server's request enters its network.

**Check it:** `/fgv` in the admin chat shows `proxy` with the 5-min probe's result. By hand, from the
laptop: `curl -s -o /dev/null -w '%{http_code}\n' -H "x-relay-key: <key>"
https://valencia-transit-fgv-relay.joelvp.workers.dev/fgv/app/ca/api/v1/V/estaciones` (expect `200`;
`401` = wrong key). Compare both routes from the server with `ops/fgv-relay/measure.sh`.

**Rotate the key:** new value in the Worker (Settings → Variables and Secrets → `RELAY_KEY`, Deploy),
then the same in Coolify's `FGV_RELAY_KEY` and restart.

## 5. Coolify

| Item              | Value                                                                    |
| ----------------- | ------------------------------------------------------------------------ |
| Version           | 4.7.10, installed with `curl -fsSL https://cdn.coollabs.io/coolify/install.sh \| bash` |
| Panel / API       | `http://<SERVER_TS_IP>:8000`, over Tailscale only (plain HTTP inside the WireGuard tunnel) |
| Data              | `/data/coolify/{source,applications,databases,proxy,ssh,…}`             |
| Instance secrets  | `/data/coolify/source/.env` (APP_KEY, DB/Redis passwords, Pusher keys) — **backed up in the password manager**; without it encrypted data can't be restored |
| Own containers    | `coolify`, `coolify-db` (PG 15), `coolify-redis`, `coolify-proxy` (Traefik 3), `coolify-proxy-error-pages`, `coolify-sentinel` |
| RAM               | ~1.1 GB for Coolify itself; ~2.4 GB still free with `dev` running        |
| Server entry      | `localhost` (Coolify deploys onto its own host)                          |
| Team / user       | Root Team, single admin account; **registration disabled**               |
| API               | Enabled, allowlist empty (the firewall is the allowlist). **MCP server disabled** |

### Project layout

```
Project valencia-transit
├── production   (empty — Phase 10 still to do)
└── dev
    ├── postgres-dev   PostgreSQL 17 (postgres:17-alpine), db "metrovalencia", user "postgres",
    │                  generated password, private (no public port). Backups: daily → R2.
    └── bot-dev        Docker image ghcr.io/joelvp/valencia-transit:dev (built by CI, never on the
                       server), port 3000, no domain, healthcheck `bun scripts/healthcheck.ts`,
                       consistent container name ON (stop old → start new, no two pollers)
```

- **Healthcheck:** command type, `bun scripts/healthcheck.ts` (the `oven/bun` image has no
  `curl`/`wget` for Coolify's HTTP check). `/health` answers 200 only while the bot is polling
  Telegram, 503 otherwise.
- **Status lag:** Coolify skips a Sentinel push whose containers look the same as the last one (name,
  state, health, restarts) and only forces an update every `SENTINEL_PUSH_FORCE_INTERVAL_SECONDS`
  (default 300). With a consistent container name a redeploy can look identical, so the app stayed
  `running:starting` for up to 5 min. Set to `60` in `/data/coolify/source/.env` (2026-12-07; kept by
  Coolify upgrades) so the status follows each 60 s push.
- **No domain:** Coolify auto-assigns an `sslip.io` domain; it was removed so Traefik doesn't publish
  the bot. The bot needs no inbound traffic (Telegram long polling).
- **Env vars** (runtime-only, not passed to the Docker build): `APP_ENV=dev`, `DATABASE_URL`
  (postgres-dev internal URL), `FGV_PROXY_URL=http://10.0.1.1:40000` (enables the WARP fallback
  route; WARP refused by FGV since 2026-12-14, kept so it is probed), `BOT_TOKEN` (dev bot),
  `ADMIN_CHAT_ID`. `NAP_USERNAME` / `NAP_PASSWORD` are no longer read (the GTFS is public) and can
  be deleted.
- Migrations run at app start (`main.ts`), so each deploy migrates `postgres-dev`.

### GitHub connection

- Source: GitHub App **`coolify-valencia-transit-joelvp`** on the personal account, created through
  Coolify's manifest flow.
- Installed on **`joelvp/valencia-transit` only**. Permissions: contents, metadata and
  administration **read**; deployments **read/write**; user email read. No pull-request access
  (preview deployments off).
- Coolify's own push webhook can't reach the panel (8000 is closed to the internet) and **Auto
  Deploy is off** on the apps, so a push never deploys by itself.
- The GitHub App is only used by the old Dockerfile-built app; `bot-dev` now deploys an image.
- **Build once, deploy that image** (2026-12-07, like a JFrog + Bamboo setup):
  1. **CI** (`ci.yml`, job *Docker image*): after the tests, builds the image, smoke-tests it and
     pushes `ghcr.io/joelvp/valencia-transit:sha-<commit>`. PRs only build it, and nothing
     targeting `main` builds it at all. The package is public (public repo), so pulls need no
     credentials and storage is free.
  2. **CD** (`cd.yml`): runs after CI passes on a push to `dev`/`main`. Job *Choose the image*
     skips unless the tested commit is still the branch tip (so a late run can't move the tag
     backwards) and picks the image: on `dev`, `sha-<commit>`; on `main`, `sha-<dev commit>` of
     the merge's second parent, only if the merge's tree equals that dev commit's and it is on
     `dev` (otherwise it fails rather than build). Job *Deploy via Coolify* runs in the GitHub
     environment `dev` or `prod` (no required reviewer: merging into `main` is the approval; the
     environments just list deployments per commit). It points the environment tag (`dev`/`prod`) at that image, joins
     the tailnet as an ephemeral `tag:ci` node (ACL: server port 8000 only), calls
     `POST /api/v1/deploy` and waits for `running:healthy`. Coolify pulls the tag
     (`--pull always`); a deploy takes ~10 s plus the health wait.
- **Releasing to prod:** PR `dev` → `main` with no other changes (the ruleset only allows merge
  commits) and merge it; CD deploys to prod by itself. `main` and `dev`
  share history since 2026-12-12 (main's initial `LICENSE` commit merged into dev); before that
  GitHub couldn't open a `dev` → `main` PR.
- **Rollback:** point the tag back at an earlier image and redeploy:
  `docker buildx imagetools create -t ghcr.io/joelvp/valencia-transit:<dev|prod> ghcr.io/joelvp/valencia-transit:sha-<older-commit>`
  (needs `docker login ghcr.io` with a token with `write:packages`), then Coolify → `bot-dev` /
  `bot-prod` → Deploy. For prod, `sha-<older-commit>` is a dev commit, never a `main` merge commit.
- Secrets: `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET`, `COOLIFY_URL` (`http://<SERVER_TS_IP>:8000`),
  `COOLIFY_TOKEN` (`read` + `deploy` only), `COOLIFY_DEV_RESOURCE_UUID`, `COOLIFY_PROD_RESOURCE_UUID`.
  GHCR uses the workflow's own `GITHUB_TOKEN` (`packages: write`).
- Healthcheck: `bun scripts/healthcheck.ts` (Coolify command type; the Bun image has no curl).

## 6. Connections

| From               | To                          | How                                      | Notes                                   |
| ------------------ | --------------------------- | ---------------------------------------- | --------------------------------------- |
| bot-dev            | Telegram API                | HTTPS long polling, outbound             | One process per token, or Telegram 409s |
| bot-dev            | postgres-dev                | `coolify` network, internal hostname     | Never exposed                           |
| bot-dev            | FGV                         | Direct; fallback HTTP proxy `10.0.1.1:40000` → WARP | Route `auto`, see section 4 |
| Coolify            | GitHub                      | GitHub App token, HTTPS clone            | Works (outbound)                        |
| GitHub Actions     | Coolify API                 | Tailscale `tag:ci` → `POST /api/v1/deploy` | CD only, after CI; webhooks unused    |
| Laptop             | Server                      | Tailscale → SSH 22 (key), panel/API 8000 | Not reachable from the internet         |
| Laptop (Claude)    | Coolify API                 | `curl` + bearer token from a local file  | Used for app/env setup and deploys      |

## 7. Secrets and tokens

Source of truth for every secret: **the password manager**, one note per environment. Coolify and
local files are copies.

| Secret                          | Where it lives                                             | Used by                       | Notes                                                                |
| ------------------------------- | ---------------------------------------------------------- | ----------------------------- | -------------------------------------------------------------------- |
| Coolify instance `.env`         | Server + password manager                                  | Coolify                       | Needed to restore Coolify                                            |
| Coolify admin login             | Password manager                                           | You                           |                                                                      |
| Coolify API token `claude-cli`  | Coolify + laptop `~/.config/coolify/valencia-transit.token` (600) | Claude (curl)          | `read` + `write` + `deploy` since 2026-12-06 (was root): secrets hidden, no deletes. **Expires 2026-12-31**; revoke after Phase 10 |
| bot-dev secrets                 | Coolify env vars; staging copy `~/.config/coolify/valencia-transit-dev.env` (600) | bot-dev | Copy to the password manager, then delete the local file             |
| Telegram bot tokens             | @BotFather; one bot per environment                        | bot-dev / bot-prod            | `dev` and `prod` must never share a token                            |
| `ADMIN_CHAT_ID`                 | Same as above                                              | Error notifications           | From @userinfobot                                                    |
| postgres-dev password           | Generated by Coolify, inside `DATABASE_URL`                | bot-dev                       | Readable via API (`internal_db_url`)                                 |
| GitHub App private key / secret | Coolify (source settings)                                  | Coolify → GitHub              | Regenerable in GitHub → Developer settings                           |
| SSH key                         | Laptop `~/.ssh/id_ed25519`                                 | You, Claude                   | Registered in the Hetzner project                                    |
| WARP registration               | `warp-svc` on the server                                   | Host                          | Re-register with `warp-cli registration new`                         |
| FGV relay key (`RELAY_KEY`)     | Cloudflare Worker secret + Coolify `FGV_RELAY_KEY`; laptop copy `~/.config/valencia-transit-fgv-relay.key` (600) | Proxy route (section 4c) | Cloudflare never shows it again: keep it in the password manager |
| Old Northflank secrets          | Northflank dashboard                                       | —                             | Decommission in 10D                                                  |

Rules: never paste secrets in chat or commit them; stage them in `chmod 600` files and load them
with `jq`/`curl` so values never get printed.

## 8. Runbooks

All API calls assume `T=$(cat ~/.config/coolify/valencia-transit.token)` and
`API=http://<SERVER_TS_IP>:8000/api/v1`; UUIDs are in the private file.

**Deploy `dev` by hand** (until CD works):

```bash
curl -s -X POST -H "Authorization: Bearer $T" "$API/deploy?uuid=<BOT_DEV_UUID>"
curl -s -H "Authorization: Bearer $T" "$API/deployments/<DEPLOYMENT_UUID>" | jq -r .status
```

**Logs:** `ssh root@<SERVER_TS_IP> 'docker logs --tail 100 $(docker ps -qf name=<BOT_DEV_UUID>)'`

Including earlier deploys (last 30 days):
`ssh root@<SERVER_TS_IP> 'journalctl CONTAINER_NAME=<BOT_DEV_UUID> --since "3 days ago" -o cat'`

**GTFS updates are automatic:** the bot downloads Metrovalencia's published GTFS a minute after it
starts and every day at 04:30 (Madrid), imports it when the file changed and passes the checks, then
re-links FGV station ids. Every outcome goes to the admin chat. To run it now:
`docker exec <container> bun run scripts/update-gtfs.ts`. Details:
[phase-11-gtfs-auto-download.md](plan/phase-11-gtfs-auto-download.md).

**Import GTFS by hand** (a specific zip, e.g. to roll back): put the zip in `data/gtfs/` (git-ignored,
keep the original file name — the feed id is derived from it), then:

```bash
Z=<file>.zip
scp data/gtfs/$Z root@<SERVER_TS_IP>:/tmp/
ssh root@<SERVER_TS_IP> "c=\$(docker ps --format '{{.Names}}' -f name=<BOT_DEV_UUID>); \
  docker cp /tmp/$Z \$c:/tmp/ && rm /tmp/$Z && \
  docker exec \$c bun run scripts/import-gtfs.ts /tmp/$Z && \
  docker exec \$c bun run scripts/sync-fgv-station-ids.ts && docker exec \$c rm /tmp/$Z"
```

`sync:fgv` must follow every import or the bot shows no live times. Last import: `20261201_090122`
(144 stations, 16,902 trips, 144/144 FGV links).

**Check live departures from the server:**
`docker exec <app> bun run scripts/test-departures.ts Xàtiva Benimaclet` — "Live departures failed"
in the output means it fell back to the timetable.

**FGV live routes: check and switch.** Current choice (2026-12-14): trust the **direct** route;
the proxy route is the Cloudflare Worker relay (`FGV_RELAY_URL` + `FGV_RELAY_KEY`, section 4c).

| I want to…                         | Do this                                                         | Needs deploy? |
| ---------------------------------- | --------------------------------------------------------------- | ------------- |
| See each route's state             | `/fgv` in the admin chat (`sin datos` / `OK` / `FALLANDO (n/3)` / `CAÍDA`) | No |
| Force a route right now            | `/fgv route direct` or `/fgv route proxy` (in memory)           | No            |
| Go back to automatic               | `/fgv route auto` (also what a restart does)                    | No            |
| Add / remove the proxy route       | Set / delete `FGV_RELAY_URL` + `FGV_RELAY_KEY` in Coolify (runtime, literal) | Restart |
| Use an HTTP proxy instead          | Delete the relay vars and set `FGV_PROXY_URL` (e.g. a fixed-IP proxy's bridge) | Restart |
| Change the default strategy        | `liveDepartures.route` / `preferredRoute` in `src/config/environments/<env>.ts` | Commit + deploy |

- `auto` = direct first; proxy only when direct can't connect; the 5-min probe moves traffic back.
- Alerts go to `ADMIN_CHAT_ID` once per transition (down, recovered, route switched) and survive
  restarts (state restored from `system_events`).
- Compare both routes from the server with the two `curl` commands in section 4.
- Design: [live-departures-monitoring.md](plan/live-departures-monitoring.md).

**Update an env var:** `PATCH $API/applications/<uuid>/envs/bulk` with
`{"data":[{"key":…,"value":…,"is_literal":true,"is_buildtime":false,"is_runtime":true}]}`, then
redeploy.

### Rebuild the server from scratch

1. Hetzner: create CX23 (or any ≥ 2 vCPU / 4 GB), Ubuntu 24.04, SSH key, no backups; apply
   `valencia-transit-fw` plus a temporary TCP 22 rule for your current IP.
2. `ssh-keygen -R <old ip>` if the IP is reused; verify the fingerprint.
3. `ssh root@<new ip> 'bash -s' < ops/server-setup.sh` — open the Tailscale login URL it prints and
   approve the machine; in the Tailscale admin console **disable its key expiry**. The bridge step
   warns that Coolify is missing; that's expected on the first run.
4. Check `ssh root@<SERVER_TS_IP>` works, then delete the temporary TCP 22 rule.
5. Over Tailscale: install Coolify (script in section 5) and create the admin account at
   `http://<SERVER_TS_IP>:8000` (the panel is never public, so nobody can claim it first). Back up
   `/data/coolify/source/.env` to the password manager.
6. Run `ops/server-setup.sh` again: it creates the WARP bridge on the new `coolify` network and
   checks FGV (expect 200). Note the `FGV_PROXY_URL` it prints. It also sends container logs to
   journald: restart Docker when it asks, before creating the apps.
7. Coolify Settings → Advanced: API on, MCP off. Create an API token.
8. Coolify: project `valencia-transit`, environments `production` + `dev`; GitHub App source
   installed on this repo only.
9. Per environment: PostgreSQL 17 (private) with R2 backups, and an app of type **Docker image**
   (`ghcr.io/joelvp/valencia-transit`, tag `dev`/`prod`) with no domain, the command healthcheck,
   consistent container name on, env vars from the password manager + `DATABASE_URL` +
   `FGV_PROXY_URL`. Put its UUID in the `COOLIFY_*_RESOURCE_UUID` GitHub secret.
10. Deploy and test a departure search. The first GTFS import and `sync:fgv` run by themselves a
    minute after start (check the admin chat).

## Backups

Decided 2026-12-06. Coolify takes a **daily full `pg_dump`** of each environment's Postgres and
uploads it to **Cloudflare R2**, keeping **30 days**.

- **Why R2:** free up to 10 GB, no egress fees, and a different provider than the server, so
  losing the Hetzner server or account doesn't take the backups with it.
- **Why a full dump:** it's ~2.2 MB compressed (dev, 2026-12-06; `passing_times` is 51 of 63 MB
  raw). A dump of only our own tables is 13 KB, but Coolify can't exclude tables, so it would need
  a custom script, and a restore would depend on getting the same GTFS version back from the publisher.
- **What can't be rebuilt:** `users`, `user_identities`, `analytics_events`, `system_events`.
  GTFS tables come back with `import:gtfs`, and `fgv_station_ids` with `sync:fgv`.
### Setup (`dev`, 2026-12-06)

- **R2:** bucket `valencia-transit-backups` in the personal Cloudflare account. Account API token
  `coolify-backups`, Object Read & Write on that bucket only, no expiry; keys in the password manager.
- **Coolify S3 storage `r2-backups`:** host `<ACCOUNT_ID>.r2.cloudflarestorage.com`, region `auto`,
  path-style URLs on.
- **`postgres-dev` schedule:** `30 3 * * *` (server time, UTC), database `metrovalencia`
  (`pg_dump -Fc`), 30 days kept in R2, last 7 kept on the server, alert if none in 2 days.
- **Verified:** first dump (2.2 MB) landed in R2 and restored cleanly into a fresh
  `postgres:17-alpine` with matching row counts.

### Restore

1. Download the `.dmp`: Cloudflare dashboard → R2 → bucket, or
   `bunx wrangler r2 object get "valencia-transit-backups/<key>" --remote --file dev.dmp`.
2. Copy it into the target Postgres container and run
   `pg_restore -U postgres -d metrovalencia --clean --if-exists --no-owner dev.dmp`.
3. Restart the bot. No `import:gtfs` or `sync:fgv` needed: the dump has every table.

- **Plan B if every backup is lost:** restart the bot (or run `update:gtfs`), which imports the
  current GTFS and runs `sync:fgv`. The bot works again;
  only users and history are gone.

## 9. Open items

Tracked in [phase-10-vps-coolify-migration.md](plan/phase-10-vps-coolify-migration.md):

- `production` environment (Postgres, app, prod bot token) and cut-over; decommission Northflank.
- Scheduled Postgres backups to Cloudflare R2 (the `users` table can't be re-imported) — see [Backups](#backups).
- Optional: Tailscale on the phone for emergencies.
- Enable 2FA on the Hetzner account.
- **FGV's IP blocking.** Plan B chosen on 2026-12-17: the Cloudflare Worker relay (section 4c).
  Known so far: it dropped HTTPS from
  recently transferred Hetzner ranges (`46.224.x`, `2.31.x`, `5.222.x`, 2026-11), later accepted
  `5.222.x` again, and on 2026-12-14 started refusing Cloudflare WARP egress. To find out: which
  ranges/ASNs it blocks (RIPEstat age, GeoIP country, reputation lists), whether it is a
  firewall drop or an explicit refusal, and how often it changes (the `/fgv` probe history in
  `system_events` helps). If FGV ever refuses Cloudflare Workers too: a paid fixed-IP proxy via
  `FGV_PROXY_URL`, a Hetzner IP from an older range, or asking FGV for an allow-listed access.
  WARP can then be removed from the host (`ops/server-setup.sh`, section 4).
