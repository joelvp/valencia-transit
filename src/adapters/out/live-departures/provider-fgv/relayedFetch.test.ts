import { describe, it, expect } from "bun:test";
import { relayedFetch, RELAY_KEY_HEADER } from "./relayedFetch";
import type { FgvFetch } from "./FgvApiClient";

type Init = Parameters<FgvFetch>[1];

const FGV_URL = "https://www.fgv.es/fgv/app/ca/api/v1/V/horarios-prevision-3/78";
const RELAY = "https://relay.example.workers.dev";
const KEY = "secret-key";

function recordingFetch() {
  const calls: { url: string; init?: Init }[] = [];
  const fetchFn: FgvFetch = (url, init) => {
    calls.push({ url: String(url), init });
    return Promise.resolve(new Response("ok"));
  };
  return { fetchFn, calls };
}

describe("relayedFetch", () => {
  it("should send the request to the relay with the same path", async () => {
    const { fetchFn, calls } = recordingFetch();

    await relayedFetch(fetchFn, RELAY, KEY)(FGV_URL);

    expect(calls[0]?.url).toBe(
      "https://relay.example.workers.dev/fgv/app/ca/api/v1/V/horarios-prevision-3/78",
    );
  });

  it("should add the relay key and keep the existing headers and signal", async () => {
    const { fetchFn, calls } = recordingFetch();
    const signal = AbortSignal.timeout(500);

    await relayedFetch(
      fetchFn,
      RELAY,
      KEY,
    )(FGV_URL, {
      headers: { "User-Agent": "test", Cookie: "fgv_api_session=abc" },
      signal,
    });

    const headers = new Headers(calls[0]?.init?.headers);
    expect(headers.get(RELAY_KEY_HEADER)).toBe(KEY);
    expect(headers.get("user-agent")).toBe("test");
    expect(headers.get("cookie")).toBe("fgv_api_session=abc");
    expect(calls[0]?.init?.signal).toBe(signal);
  });

  it("should keep the query string and ignore a trailing slash on the relay URL", async () => {
    const { fetchFn, calls } = recordingFetch();

    await relayedFetch(fetchFn, `${RELAY}/`, KEY)(`${FGV_URL}?lang=ca`);

    expect(calls[0]?.url).toBe(
      "https://relay.example.workers.dev/fgv/app/ca/api/v1/V/horarios-prevision-3/78?lang=ca",
    );
  });
});
