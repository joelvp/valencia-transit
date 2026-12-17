import type { FgvFetch } from "./FgvApiClient";

export const RELAY_KEY_HEADER = "x-relay-key";

/** Sends every request to the FGV relay (Cloudflare Worker, see ops/fgv-relay) instead of FGV:
 *  same path and query on the relay's origin, plus the shared key. */
export function relayedFetch(fetchFn: FgvFetch, relayUrl: string, relayKey: string): FgvFetch {
  const relay = new URL(relayUrl);
  return (url, init) => {
    const target = new URL(String(url));
    target.protocol = relay.protocol;
    target.host = relay.host;
    const headers = new Headers(init?.headers);
    headers.set(RELAY_KEY_HEADER, relayKey);
    return fetchFn(target.toString(), { ...init, headers });
  };
}
