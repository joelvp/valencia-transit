import { describe, it, expect } from "bun:test";
import { proxiedFetch } from "./proxiedFetch";
import type { FgvFetch } from "./FgvApiClient";

type Init = Parameters<FgvFetch>[1] & { proxy?: string };

const URL = "https://fgv.test/api/horarios-prevision-3/78";
const PROXY = "http://127.0.0.1:40000";

function recordingFetch() {
  const calls: { url: string; init?: Init }[] = [];
  const fetchFn: FgvFetch = (url, init) => {
    calls.push({ url: String(url), init });
    return Promise.resolve(new Response("ok"));
  };
  return { fetchFn, calls };
}

describe("proxiedFetch", () => {
  it("should pass the proxy URL to the inner fetch", async () => {
    const { fetchFn, calls } = recordingFetch();

    await proxiedFetch(fetchFn, PROXY)(URL);

    expect(calls[0]?.url).toBe(URL);
    expect(calls[0]?.init?.proxy).toBe(PROXY);
  });

  it("should preserve the existing init options", async () => {
    const { fetchFn, calls } = recordingFetch();
    const signal = AbortSignal.timeout(500);
    const headers = { "User-Agent": "test" };

    await proxiedFetch(fetchFn, PROXY)(URL, { headers, signal });

    expect(calls[0]?.init?.headers).toEqual(headers);
    expect(calls[0]?.init?.signal).toBe(signal);
    expect(calls[0]?.init?.proxy).toBe(PROXY);
  });
});
