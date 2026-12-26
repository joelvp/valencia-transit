#!/usr/bin/env bash
# Prepares the Hetzner host for valencia-transit: SSH hardening, Tailscale and the WARP egress
# proxy for FGV, log retention. Idempotent: safe to re-run; it only changes what differs. See docs/infrastructure.md.
#
# Run from the laptop (root on an Ubuntu 24.04 server):
#   ssh root@<host> 'bash -s' < ops/server-setup.sh
#
# Order on a new server: run once (Tailscale prints a login URL to approve), install Coolify,
# then run again so the WARP bridge can bind to the Coolify Docker network.
set -euo pipefail

TS_HOSTNAME="${TS_HOSTNAME:-valencia-transit}"
WARP_PORT=40000
DOCKER_NETWORK=coolify
FGV_URL="https://www.fgv.es/fgv/app/ca/api/v1/V/estaciones"

log() { printf '\n==> %s\n' "$*"; }
warn() { printf 'WARN: %s\n' "$*" >&2; }

[[ $EUID -eq 0 ]] || { echo "Run as root." >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive
command -v jq >/dev/null || { apt-get update -qq && apt-get install -y -qq jq >/dev/null; }

ssh_hardening() {
  log "SSH: key-only login"
  local conf=/etc/ssh/sshd_config.d/10-no-passwords.conf
  local want=$'PasswordAuthentication no\nKbdInteractiveAuthentication no'
  if [[ "$(cat "$conf" 2>/dev/null)" != "$want" ]]; then
    printf '%s\n' "$want" >"$conf"
    sshd -t
    systemctl reload ssh
    echo "written $conf"
  else
    echo "unchanged"
  fi
}

tailscale_setup() {
  log "Tailscale"
  command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh
  if [[ "$(tailscale status --json 2>/dev/null | jq -r .BackendState)" == "Running" ]]; then
    echo "already in the tailnet as $(tailscale ip -4)"
  else
    echo "Open the login URL below, approve the machine, then disable its key expiry in the admin console."
    tailscale up --hostname="$TS_HOSTNAME" --accept-dns=false
  fi
}

warp_setup() {
  log "Cloudflare WARP (proxy mode on 127.0.0.1:$WARP_PORT)"
  if ! command -v warp-cli >/dev/null; then
    curl -fsSL https://pkg.cloudflareclient.com/pubkey.gpg |
      gpg --yes --dearmor -o /usr/share/keyrings/cloudflare-warp-archive-keyring.gpg
    echo "deb [signed-by=/usr/share/keyrings/cloudflare-warp-archive-keyring.gpg] https://pkg.cloudflareclient.com/ $(lsb_release -cs) main" \
      >/etc/apt/sources.list.d/cloudflare-client.list
    apt-get update -qq
    apt-get install -y -qq --no-install-recommends cloudflare-warp >/dev/null
    sleep 3
  fi
  command -v socat >/dev/null || apt-get install -y -qq socat >/dev/null

  local w=(warp-cli --accept-tos)
  "${w[@]}" registration show >/dev/null 2>&1 || "${w[@]}" registration new >/dev/null
  # Proxy mode before connect: the default tunnel mode would route SSH through WARP too.
  if [[ "$("${w[@]}" settings)" != *"WarpProxy on port $WARP_PORT"* ]]; then
    "${w[@]}" mode proxy
    "${w[@]}" proxy port "$WARP_PORT"
  fi
  [[ "$("${w[@]}" status)" == *Connected* ]] || "${w[@]}" connect
  sleep 2
  "${w[@]}" status | head -1
}

warp_bridge() {
  log "warp-proxy-bridge (WARP proxy exposed only on the $DOCKER_NETWORK network)"
  local gw
  if ! gw=$(docker network inspect "$DOCKER_NETWORK" -f '{{(index .IPAM.Config 0).Gateway}}' 2>/dev/null); then
    warn "Docker network '$DOCKER_NETWORK' not found: install Coolify, then re-run this script."
    return 0
  fi
  local unit=/etc/systemd/system/warp-proxy-bridge.service
  local want
  want=$(cat <<EOF
[Unit]
Description=Expose the local WARP proxy to the $DOCKER_NETWORK Docker network only
After=docker.service warp-svc.service
Wants=docker.service warp-svc.service

[Service]
ExecStart=/usr/bin/socat TCP-LISTEN:$WARP_PORT,bind=$gw,fork,reuseaddr TCP:127.0.0.1:$WARP_PORT
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
)
  if [[ "$(cat "$unit" 2>/dev/null)" != "$want" ]]; then
    printf '%s\n' "$want" >"$unit"
    systemctl daemon-reload
    systemctl enable warp-proxy-bridge.service >/dev/null
    systemctl restart warp-proxy-bridge.service
    echo "written $unit (bind $gw)"
  else
    systemctl enable --now warp-proxy-bridge.service >/dev/null
    echo "unchanged (bind $gw)"
  fi
  echo "Apps use FGV_PROXY_URL=http://$gw:$WARP_PORT"

  log "Check: FGV through the proxy from the $DOCKER_NETWORK network"
  local code
  docker pull -q curlimages/curl:8.11.1 >/dev/null
  code=$(docker run --rm --network "$DOCKER_NETWORK" curlimages/curl:8.11.1 -sS -m 15 -o /dev/null \
    -w '%{http_code}' -x "http://$gw:$WARP_PORT" "$FGV_URL" || true)
  docker rmi -f curlimages/curl:8.11.1 >/dev/null 2>&1 || true
  [[ "$code" == 200 ]] && echo "FGV via WARP: 200" || warn "FGV via WARP returned '$code' (FGV hangs ~1/10 requests; retry before debugging)"
}

# json-file logs disappear with their container on every deploy; journald keeps them.
log_retention() {
  log "Logs: containers to journald, kept 30 days"
  local conf=/etc/systemd/journald.conf.d/retention.conf
  local want=$'[Journal]\nStorage=persistent\nMaxRetentionSec=30day'
  if [[ "$(cat "$conf" 2>/dev/null)" != "$want" ]]; then
    mkdir -p "$(dirname "$conf")"
    printf '%s\n' "$want" >"$conf"
    systemctl restart systemd-journald
    echo "written $conf"
  fi

  local daemon=/etc/docker/daemon.json next
  if [[ ! -f "$daemon" ]]; then
    warn "Docker not configured yet: install Coolify, then re-run this script."
    return 0
  fi
  next=$(jq '."log-driver" = "journald" | ."log-opts" = {"tag": "{{.Name}}"}' "$daemon")
  if [[ "$(jq -S . "$daemon")" == "$(jq -S . <<<"$next")" ]]; then
    echo "unchanged"
    return 0
  fi
  printf '%s\n' "$next" >"$daemon"
  dockerd --validate --config-file "$daemon"
  warn "Restart Docker (stops every container briefly): systemctl restart docker. Containers use journald once recreated."
}

# Coolify skips Sentinel pushes that look unchanged for up to 5 min; redeploys with a consistent
# container name can look unchanged, so force an update on every 60 s push.
coolify_status_refresh() {
  log "Coolify status refresh"
  local src=/data/coolify/source key=SENTINEL_PUSH_FORCE_INTERVAL_SECONDS
  if [[ ! -f "$src/.env" ]]; then
    warn "Coolify not installed yet; re-run after installing it"
    return
  fi
  if grep -q "^$key=60$" "$src/.env"; then
    echo "unchanged"
    return
  fi
  sed -i "/^$key=/d" "$src/.env"
  echo "$key=60" >> "$src/.env"
  (cd "$src" && docker compose --env-file .env -f docker-compose.yml -f docker-compose.prod.yml \
    up -d --no-deps coolify >/dev/null)
  echo "set $key=60, restarted the coolify container"
}

ssh_hardening
tailscale_setup
warp_setup
warp_bridge
log_retention
coolify_status_refresh

log "Done. Manual steps are listed in docs/infrastructure.md (Rebuild the server from scratch)."
