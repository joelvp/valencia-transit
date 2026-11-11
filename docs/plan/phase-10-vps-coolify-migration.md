# Phase 10 — Migrate Deployment: Northflank → Hetzner VPS + Coolify

> Renumbered from Phase 9 — [Phase 9 (Live Departures)](./phase-9-live-departures-fgv.md) was reprioritized ahead of this: no point deploying a service that isn't ready yet, refine live/static departures first.

The project outgrew Railway (Phase 2) and later moved to Northflank, but free/cheap managed platforms have been too slow and limited. This phase moves deployment to a self-managed Hetzner VPS running Coolify, reusing the existing `Dockerfile` instead of platform-specific config.

## 10A — Provision the VPS

- [ ] Create a Hetzner Cloud VPS (CX22 or similar — 2 vCPU / 4 GB is plenty for Coolify + two environments), region Falkenstein/Nuremberg, SSH key auth only
- [ ] **Before anything else, check FGV answers from the VPS IP** — some services block datacenter IPs, and live departures depend on it. Run the same `curl` check as in [phase 9 NOTES](../../src/adapters/out/live-departures/provider-fgv/NOTES.md) a few times (`/estaciones` + `/horarios-prevision-3/15`). If FGV blocks it, revisit provider/region before going further.
- [ ] Basic hardening: Hetzner Cloud Firewall (SSH only from your IP, 80/443 open), password login disabled, unattended security upgrades
- [ ] Install Coolify on the VPS (`curl -fsSL https://cdn.coollabs.io/coolify/install.sh | bash`) and keep it updated

## 10B — Connect the repo and configure the resources

Decided on 2026-11-11: the database is a Coolify-managed resource, not part of `docker-compose.yml` (which stays local-only, see [database-environments.md](../database-environments.md)).

- [ ] Connect GitHub to Coolify (so it can pull `valencia-transit`)
- [ ] Per environment (`dev`, `prod`): create a **Coolify PostgreSQL** resource, never exposed publicly, with **scheduled backups** to S3-compatible storage (e.g. Hetzner Object Storage) — the `users` table can't be re-imported like GTFS
- [ ] Per environment: create the app from the **`Dockerfile`** (branch `dev` / `main`); `DATABASE_URL` is that environment's Coolify Postgres internal URL
- [ ] One Telegram bot per environment (already created): only one process may poll a token, so `dev` and `prod` must never share `BOT_TOKEN`
- [ ] Deploys must stop the old container before starting the new one — two containers polling the same token make Telegram reject one of them. Check Coolify's behaviour and configure it; a few seconds of downtime per deploy is acceptable
- [ ] Set the real environment variables in Coolify's dashboard: `BOT_TOKEN`, `DATABASE_URL`, `NAP_USERNAME`, `NAP_PASSWORD`, `ADMIN_CHAT_ID`, `APP_ENV`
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
- [ ] Update `CLAUDE.md` / `.env.example` comments that still reference Northflank

**Exit criteria**: Bot is live and responding from the Hetzner VPS via Coolify. Pushing to `dev`/`main` redeploys automatically. Northflank is fully decommissioned.
