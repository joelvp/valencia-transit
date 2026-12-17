# FGV relay (Cloudflare Worker)

The `proxy` route for FGV calls (`docs/infrastructure.md` §4c), replacing WARP, which FGV refuses
since 2026-12-14. Another project ([Xarxa](https://github.com/JieGH/vibe_VLCmetroMap)) calls
`horarios-prevision-3` from a Cloudflare Worker, and FGV answers it. The bot uses it when
`FGV_RELAY_URL` and `FGV_RELAY_KEY` are set (`relayedFetch`). Deployed as
`https://valencia-transit-fgv-relay.joelvp.workers.dev`; measurements in the infrastructure doc.

## What the Worker does

- Forwards `GET /fgv/app/{ca,es,en}/api/v1/V/estaciones` and `.../horarios-prevision-3/{id}` to
  `https://www.fgv.es` and nothing else (405 for other methods, 404 for other paths).
- Requires the `x-relay-key` header to match the `RELAY_KEY` secret, so it is not an open relay.
- Passes `Accept`, `Cookie` and `User-Agent` upstream, and `Content-Type` and `Set-Cookie` back, so
  the bot's session handling works unchanged.
- Adds `x-relay-colo` (the Cloudflare data centre) and `x-relay-upstream-ms` (FGV's answer time).

Free plan: 100,000 requests a day, far above the bot's needs.

## Deploy (from the laptop)

```sh
cd ops/fgv-relay
npx wrangler login                       # opens the browser, once
npx wrangler deploy                      # prints https://valencia-transit-fgv-relay.<account>.workers.dev
openssl rand -hex 24                     # copy the output
npx wrangler secret put RELAY_KEY        # paste it
```

## Measure from the server

Same network and IP as the bot. Interleaves direct and relay lookups (100 rounds by default,
1 s apart, 2.5 s budget each, matching `dev`/`prod`):

```sh
ssh root@<host> "docker run --rm -i --network coolify \
  -e RELAY_URL=https://valencia-transit-fgv-relay.<account>.workers.dev -e RELAY_KEY=<key> \
  --entrypoint sh curlimages/curl:8.11.1 -s 100" < ops/fgv-relay/measure.sh
```

It prints the colo and, per route, failed lookups, p50, p95, max and the failure codes
(`000` = no answer within the budget).

## Remove

`npx wrangler delete` from this folder.
