# Phase 10 — Migrate Deployment: Northflank → Hetzner VPS + Coolify

> Renumbered from Phase 9 — [Phase 9 (Live Departures)](./phase-9-live-departures-fgv.md) was reprioritized ahead of this: no point deploying a service that isn't ready yet, refine live/static departures first.

The project outgrew Railway (Phase 2) and later moved to Northflank, but free/cheap managed platforms have been too slow and limited. This phase moves deployment to a self-managed Hetzner VPS running Coolify, reusing the existing `Dockerfile` instead of platform-specific config.

## 10A — Provision the VPS

- [x] Create a Hetzner Cloud VPS — done 2026-11-30: CX23 (2 vCPU / 4 GB), Helsinki, Ubuntu 24.04, SSH key only — full setup in [infrastructure.md](../infrastructure.md)
- [x] **Before anything else, check FGV answers from the VPS IP** (it doesn't: blocked range, so WARP is needed) — some services block datacenter IPs, and live departures depend on it. Run the same `curl` check as in [phase 9 NOTES](../../src/adapters/out/live-departures/provider-fgv/NOTES.md) a few times (`/estaciones` + `/horarios-prevision-3/15`). If FGV blocks it, don't change provider: route FGV through WARP (`FGV_PROXY_URL`, see 10B). Recently transferred Hetzner ranges (46.224.x, 2.31.x, 5.222.x) are blocked; WARP was verified to work from a blocked IP on 2026-11-30.
- [x] Hetzner Cloud Firewall `valencia-transit-fw`: only 80/443 (TCP) and 41641 (UDP, Tailscale) open
- [x] Unattended security upgrades (enabled by default); root has no password, SSH key only
- [x] SSH passwords off (`PasswordAuthentication no`, `/etc/ssh/sshd_config.d/10-no-passwords.conf`) — 2026-12-02
- [x] Tailscale on the server (key expiry off) and the laptop; 22/8000/6001/6002 closed to the internet, UDP 41641 open for direct Tailscale links — 2026-12-02
- [x] Install Coolify (v4.7.10), root account created, `/data/coolify/source/.env` backed up in the password manager

## 10B — Connect the repo and configure the resources

Decided on 2026-11-11: the database is a Coolify-managed resource, not part of `docker-compose.yml` (which stays local-only, see [database-environments.md](../database-environments.md)).

- [x] Connect GitHub to Coolify: GitHub App `coolify-valencia-transit-joelvp`, installed only on `valencia-transit`, no PR access. Project `valencia-transit` with environments `production` and `dev`
- [x] ~~Domain with HTTPS on 443 for webhooks/CD~~ — not needed: CD reaches Coolify over Tailscale (decided 2026-12-06, see 10C)
- [x] `dev`: Coolify PostgreSQL 17 `postgres-dev`, database `metrovalencia`, private (no public port). Daily backups to R2 since 2026-12-06, restore tested
- [ ] Per environment (`dev`, `prod`): create a **Coolify PostgreSQL** resource, never exposed publicly, with **scheduled backups** to Cloudflare R2 — the `users` table can't be re-imported like GTFS. Decided 2026-12-06: daily full dump (~2.2 MB compressed), 30 days kept; skipping GTFS tables would save ~65 MB and need a custom script, see [infrastructure.md](../infrastructure.md#backups)
- [x] `dev`: app `bot-dev` (branch `dev`, Dockerfile, no public domain), env vars runtime-only, created and configured through Coolify's API. Coolify's healthcheck is off: it needs `curl`/`wget` and the Bun image has neither (`/health` answers 200 from inside)
- [ ] Per environment: create the app as a **Docker image** (`ghcr.io/joelvp/valencia-transit`, tag `dev` / `prod`), not from the Dockerfile; `DATABASE_URL` is that environment's Coolify Postgres internal URL. `dev` done 2026-12-07
- [ ] One Telegram bot per environment (already created): only one process may poll a token, so `dev` and `prod` must never share `BOT_TOKEN`
- [x] Deploys must stop the old container before starting the new one — two containers polling the same token make Telegram reject one of them. Check Coolify's behaviour and configure it; a few seconds of downtime per deploy is acceptable. Done 2026-12-06 on `bot-dev`: **Consistent container name** on (Coolify skips its rolling update then); verified old container destroyed before the new one starts, no 409. Graceful SIGTERM shutdown since `e8d5dde`: the old container exits 0 in ~1 s (was 30 s + SIGKILL)
- [x] Optional `FGV_PROXY_URL` secret: only FGV calls go through it (see provider-fgv NOTES)
- [x] WARP on the host (official `cloudflare-warp` package, proxy mode on `127.0.0.1:40000`); systemd unit `warp-proxy-bridge` (socat) exposes it only on the `coolify` network gateway. Apps use `FGV_PROXY_URL=http://10.0.1.1:40000` — verified from a container: FGV 200 via proxy, direct times out, port closed from the internet
- [ ] Confirm live departures work from the deployed bot through the proxy — `dev` script check 2026-12-01: 3/5 live, 2/5 fell back to scheduled (1.5 s budget vs ~0.6–1 s per FGV request through WARP); watch it from the bot before tuning `timeoutMs`
- [x] `dev` data: GTFS `20261201_090122` imported by hand (`docker cp` + `import:gtfs` in the container; 144 stations, 16,902 trips) and `sync:fgv` mapped 144/144
- [ ] Set the real environment variables in Coolify's dashboard: `BOT_TOKEN`, `DATABASE_URL`, `NAP_USERNAME`, `NAP_PASSWORD`, `ADMIN_CHAT_ID`, `APP_ENV` (+ `FGV_PROXY_URL` if needed)
- [x] Dockerfile runs migrations once (in `main.ts`); the duplicate `db:migrate` in `CMD` was removed
- [ ] First deploy: verify the container builds and the `/health` endpoint responds

## 10C — Automate deploys

- [x] Rewrite `.github/workflows/cd.yml` for Coolify — 2026-12-06: joins the tailnet as `tag:ci`, deploys only the commit CI tested (skips if the branch moved), waits for `running:healthy`, one deploy per branch at a time. Setup in [infrastructure.md](../infrastructure.md)
- [x] Auto Deploy (push webhook) off on `bot-dev`, so nothing deploys without CI
- [x] Healthcheck on `bot-dev`: command `bun scripts/healthcheck.ts`, 30 s interval, 3 retries — applies from the first deploy that contains the script
- [x] Tailscale: `tag:ci` in `tagOwners`, ACL `tag:ci` → server `:8000` only, OAuth client (Auth Keys write, tag `tag:ci`)
- [x] Coolify token `github-cd` with `read` + `deploy` only
- [x] GitHub repo secrets: `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET`, `COOLIFY_URL`, `COOLIFY_TOKEN`, `COOLIFY_DEV_RESOURCE_UUID` (`COOLIFY_PROD_RESOURCE_UUID` once prod exists)
- [x] Verify: a push to `dev` deploys after CI and the CD run ends green with `running:healthy` — 2026-12-07, `0432f1f`: CI → CD over Tailscale → healthy in ~1 min, ephemeral node gone afterwards
- [x] Build once (2026-12-07): CI builds and pushes `ghcr.io/joelvp/valencia-transit:sha-<commit>`, CD promotes it to `dev` and Coolify deploys the image (new `bot-dev` app of type Docker image; old Dockerfile app `bot-dev-old` stopped, to delete)
- [x] `prod`: promote the image of the `dev` commit merged into `main` instead of building the merge commit again — 2026-12-12: CI skips the image for `main`; CD promotes `sha-<second parent>` if the merge's tree equals it and it is on `dev`, else fails. `main`'s unrelated initial commit (`LICENSE`) merged into `dev` so `dev` → `main` PRs work
- [x] `prod`: run the CD job in a GitHub `environment: prod` with a required reviewer — 2026-12-12: CD split into *Choose the image* (gate, before approval) and *Deploy via Coolify* (environment `dev` / `prod`)
- [ ] GitHub → Settings → Environments → `prod`: add yourself as required reviewer (leave "Prevent self-review" off), deployment branches `main` only (before the first merge into `main`, or the environment is auto-created without protection)

## 10D — Cut over and clean up

- [ ] Confirm the bot responds live from the new VPS (real Telegram message round-trip)
- [ ] First prod release: PR `dev` → `main`, CD waits for approval, promotes `sha-<dev commit>` to `prod` and `bot-prod` ends `running:healthy`
- [ ] Import real GTFS data on each instance (`bun run import:gtfs` with the zip copied into the container, or from your machine through an SSH tunnel to that Postgres)
- [ ] Run `bun run sync:fgv` on the new instance after the import — without the station links the bot never shows live times
- [ ] Decommission the Northflank services (`prod-metrovalencia-bot`, `dev-metrovalencia-bot`)
- [ ] Remove `NORTHFLANK_API_KEY` secret from the GitHub repo settings
- [x] Update `CLAUDE.md` / `.env.example` comments that still reference Northflank — none left (checked 2026-12-06)

**Exit criteria**: Bot is live and responding from the Hetzner VPS via Coolify. Pushing to `dev`/`main` redeploys automatically. Northflank is fully decommissioned.
