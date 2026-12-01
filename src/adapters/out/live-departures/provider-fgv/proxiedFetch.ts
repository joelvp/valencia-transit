import type { FgvFetch } from "./FgvApiClient";

type ProxiedInit = NonNullable<Parameters<FgvFetch>[1]> & { proxy: string };

/** Routes every request through an HTTP proxy (Bun's `proxy` fetch option). */
export function proxiedFetch(fetchFn: FgvFetch, proxyUrl: string): FgvFetch {
  return (url, init) => {
    const proxied: ProxiedInit = { ...init, proxy: proxyUrl };
    return fetchFn(url, proxied);
  };
}
