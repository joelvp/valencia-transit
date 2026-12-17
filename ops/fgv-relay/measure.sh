#!/bin/sh
# Compares FGV live lookups sent direct vs through the Cloudflare relay, interleaved so both see
# the same FGV conditions. POSIX sh + curl + awk, so it runs in curlimages/curl. See ./README.md.
#
#   RELAY_URL=https://valencia-transit-fgv-relay.<account>.workers.dev RELAY_KEY=... \
#     sh measure.sh [rounds]        # default 100 rounds = 200 lookups, ~3-4 min
set -eu

: "${RELAY_URL:?set RELAY_URL}" "${RELAY_KEY:?set RELAY_KEY}"
ROUNDS="${1:-100}"
BUDGET_S="${BUDGET_S:-2.5}" # the bot's liveDepartures.timeoutMs in dev/prod
PAUSE_S="${PAUSE_S:-1}"
UA="ValenciaTransitBot/1.0 (+https://github.com/joelvp/valencia-transit)"
API_PATH="/fgv/app/ca/api/v1/V"
STATIONS="16 15 14 17 12 51 25 115 109 120 1 60 107 30 190"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Prints "<http_code> <seconds>"; 000 = no answer within the budget.
lookup() { # route base_url path
  if [ "$1" = relay ]; then
    curl -sS -o /dev/null -m "$BUDGET_S" -w '%{http_code} %{time_total}' -A "$UA" \
      -b "$WORK/$1.jar" -c "$WORK/$1.jar" -H "x-relay-key: $RELAY_KEY" "$2$3" 2>/dev/null || true
  else
    curl -sS -o /dev/null -m "$BUDGET_S" -w '%{http_code} %{time_total}' -A "$UA" \
      -b "$WORK/$1.jar" -c "$WORK/$1.jar" "$2$3" 2>/dev/null || true
  fi
}

echo "Priming sessions..."
echo "  direct: $(lookup direct https://www.fgv.es "$API_PATH/estaciones")"
echo "  relay:  $(lookup relay "$RELAY_URL" "$API_PATH/estaciones")"
colo=$(curl -sS -o /dev/null -D - -m 5 -H "x-relay-key: $RELAY_KEY" "$RELAY_URL$API_PATH/estaciones" \
  | tr -d '\r' | awk -F': ' 'tolower($1)=="x-relay-colo"{print $2}')
echo "  relay runs in Cloudflare colo: ${colo:-unknown}"

echo "Measuring $ROUNDS rounds (budget ${BUDGET_S}s per lookup)..."
i=0
for _ in $(seq "$ROUNDS"); do
  set -- $STATIONS
  shift $((i % $#)); station=$1; i=$((i + 1))
  if [ $((i % 2)) -eq 0 ]; then order="direct relay"; else order="relay direct"; fi
  for route in $order; do
    base=https://www.fgv.es; [ "$route" = relay ] && base="$RELAY_URL"
    echo "$route $(lookup "$route" "$base" "$API_PATH/horarios-prevision-3/$station")" >>"$WORK/results"
  done
  sleep "$PAUSE_S"
done

awk '
  { n[$1]++; if ($2 == 200) { ok[$1]++; t[$1, ok[$1]] = $3 } else bad[$1, $2]++ }
  END {
    printf "\n%-7s %7s %8s %8s %8s   %s\n", "route", "failed", "p50", "p95", "max", "failure codes"
    for (r in n) {
      m = ok[r] + 0
      for (a = 1; a <= m; a++) for (b = a + 1; b <= m; b++) if (t[r, b] < t[r, a]) { x = t[r, a]; t[r, a] = t[r, b]; t[r, b] = x }
      p50 = m ? t[r, int((m + 1) * 0.50)] : 0; p95 = m ? t[r, int(m * 0.95) > 0 ? int(m * 0.95) : 1] : 0
      codes = ""; for (k in bad) { split(k, kk, SUBSEP); if (kk[1] == r) codes = codes kk[2] "x" bad[k] " " }
      printf "%-7s %3d/%-3d %7.0fms %7.0fms %7.0fms   %s\n", r, n[r] - m, n[r], p50 * 1000, p95 * 1000, t[r, m] * 1000, codes
    }
  }' "$WORK/results"
