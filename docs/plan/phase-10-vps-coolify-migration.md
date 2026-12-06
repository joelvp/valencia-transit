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
- [ ] GitHub webhooks and the CD call (10C) can't reach Coolify while 8000 is firewalled — needs a domain with HTTPS on 443
- [x] `dev`: Coolify PostgreSQL 17 `postgres-dev`, database `metrovalencia`, private (no public port). Daily backups to R2 since 2026-12-06, restore tested
- [ ] Per environment (`dev`, `prod`): create a **Coolify PostgreSQL** resource, never exposed publicly, with **scheduled backups** to Cloudflare R2 — the `users` table can't be re-imported like GTFS. Decided 2026-12-06: daily full dump (~2.2 MB compressed), 30 days kept; skipping GTFS tables would save ~65 MB and need a custom script, see [infrastructure.md](../infrastructure.md#backups)
- [x] `dev`: app `bot-dev` (branch `dev`, Dockerfile, no public domain), env vars runtime-only, created and configured through Coolify's API. Coolify's healthcheck is off: it needs `curl`/`wget` and the Bun image has neither (`/health` answers 200 from inside)
- [ ] Per environment: create the app from the **`Dockerfile`** (branch `dev` / `main`); `DATABASE_URL` is that environment's Coolify Postgres internal URL
- [ ] One Telegram bot per environment (already created): only one process may poll a token, so `dev` and `prod` must never share `BOT_TOKEN`
- [x] Deploys must stop the old container before starting the new one — two containers polling the same token make Telegram reject one of them. Check Coolify's behaviour and configure it; a few seconds of downtime per deploy is acceptable. Done 2026-12-06 on `bot-dev`: **Consistent container name** on (Coolify skips its rolling update then); verified old container destroyed before the new one starts, no 409. ⚠️ The bot ignores SIGTERM, so Docker waits 30 s and kills it — needs a SIGTERM handler in `main.ts`
- [x] Optional `FGV_PROXY_URL` secret: only FGV calls go through it (see provider-fgv NOTES)
- [x] WARP on the host (official `cloudflare-warp` package, proxy mode on `127.0.0.1:40000`); systemd unit `warp-proxy-bridge` (socat) exposes it only on the `coolify` network gateway. Apps use `FGV_PROXY_URL=http://10.0.1.1:40000` — verified from a container: FGV 200 via proxy, direct times out, port closed from the internet
- [ ] Confirm live departures work from the deployed bot through the proxy — `dev` script check 2026-12-01: 3/5 live, 2/5 fell back to scheduled (1.5 s budget vs ~0.6–1 s per FGV request through WARP); watch it from the bot before tuning `timeoutMs`
- [x] `dev` data: GTFS `20261201_090122` imported by hand (`docker cp` + `import:gtfs` in the container; 144 stations, 16,902 trips) and `sync:fgv` mapped 144/144
- [ ] Set the real environment variables in Coolify's dashboard: `BOT_TOKEN`, `DATABASE_URL`, `NAP_USERNAME`, `NAP_PASSWORD`, `ADMIN_CHAT_ID`, `APP_ENV` (+ `FGV_PROXY_URL` if needed)
- [x] Dockerfile runs migrations once (in `main.ts`); the duplicate `db:migrate` in `CMD` was removed
- [ ] First deploy: verify the container builds and the `/health` endpoint responds

## 10C — Automate deploys

- [x] Rewrite `.github/workflows/cd.yml` — replaced the Northflank `curl` step with a call to Coolify's `POST /api/v1/deploy` API. Guarded with a placeholder check: if the secrets below aren't set, it logs a warning and exits cleanly instead of failing the run.
- [ ] Once the Coolify resource exists, create a **deploy-scoped API token** (Coolify → Keys & Tokens) and grab the resource's UUID (Coolify → your app → General)
- [ ] Add these as GitHub repo secrets (Settings → Secrets and variables → Actions):
  - `COOLIFY_URL` — base URL of your Coolify instance
  - `COOLIFY_TOKEN` — the deploy-scoped API token
  - `COOLIFY_PROD_RESOURCE_UUID` — resource UUID for the `main`-branch app
  - `COOLIFY_DEV_RESOURCE_UUID` — resource UUID for the `dev`-branch app
- [ ] Verify: push to `dev`/`main` triggers an automatic redeploy (the CD run should stop showing the "secrets not configured" warning)

## 10D — Cut over and clean up

- [ ] Confirm the bot responds live from the new VPS (real Telegram message round-trip)
- [ ] Import real GTFS data on each instance (`bun run import:gtfs` with the zip copied into the container, or from your machine through an SSH tunnel to that Postgres)
- [ ] Run `bun run sync:fgv` on the new instance after the import — without the station links the bot never shows live times
- [ ] Decommission the Northflank services (`prod-metrovalencia-bot`, `dev-metrovalencia-bot`)
- [ ] Remove `NORTHFLANK_API_KEY` secret from the GitHub repo settings
- [x] Update `CLAUDE.md` / `.env.example` comments that still reference Northflank — none left (checked 2026-12-06)

**Exit criteria**: Bot is live and responding from the Hetzner VPS via Coolify. Pushing to `dev`/`main` redeploys automatically. Northflank is fully decommissioned.
