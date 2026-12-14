import { describe, it, expect } from "bun:test";
import { classifyFgvFailure, isConnectionFailure } from "./FgvFailure";
import { FgvApiError } from "./FgvApiError";

describe("classifyFgvFailure", () => {
  it("should classify Bun's proxy tunnel refusal as proxy_refused", () => {
    const error = Object.assign(new Error("Proxy refused to open a tunnel: 502 Bad Gateway"), {
      code: "ERR_PROXY_TUNNEL",
      status: 502,
    });
    expect(classifyFgvFailure(error)).toBe("proxy_refused");
  });

  it("should classify a non-OK FGV answer as http_<status>", () => {
    expect(classifyFgvFailure(new FgvApiError("/estaciones", 503))).toBe("http_503");
  });

  it("should classify deadline and abort errors as timeout", () => {
    expect(classifyFgvFailure(new DOMException("timed out", "TimeoutError"))).toBe("timeout");
    expect(classifyFgvFailure(new DOMException("aborted", "AbortError"))).toBe("timeout");
  });

  it("should classify anything else as network", () => {
    expect(classifyFgvFailure(Object.assign(new Error("x"), { code: "ECONNREFUSED" }))).toBe(
      "network",
    );
  });

  it("should only treat proxy_refused and network as connection failures", () => {
    expect(isConnectionFailure("proxy_refused")).toBe(true);
    expect(isConnectionFailure("network")).toBe(true);
    expect(isConnectionFailure("timeout")).toBe(false);
    expect(isConnectionFailure("http_500")).toBe(false);
  });

  it("should classify a proxy refusal by message even without an error code", () => {
    expect(classifyFgvFailure(new Error("Proxy refused to open a tunnel: 403"))).toBe(
      "proxy_refused",
    );
  });

  it("should classify an error named TimeoutError or AbortError as timeout", () => {
    const timeout = Object.assign(new Error("t"), { name: "TimeoutError" });
    const abort = Object.assign(new Error("a"), { name: "AbortError" });
    expect(classifyFgvFailure(timeout)).toBe("timeout");
    expect(classifyFgvFailure(abort)).toBe("timeout");
  });

  it("should classify DNS and reset errors as network", () => {
    expect(classifyFgvFailure(Object.assign(new Error("x"), { code: "ENOTFOUND" }))).toBe(
      "network",
    );
    expect(classifyFgvFailure(new TypeError("fetch failed"))).toBe("network");
  });

  it("should keep the status of each FgvApiError", () => {
    expect(classifyFgvFailure(new FgvApiError("/x", 429))).toBe("http_429");
  });

  it("should classify a thrown non-Error value as network instead of throwing", () => {
    expect(classifyFgvFailure(undefined)).toBe("network");
    expect(classifyFgvFailure(null)).toBe("network");
  });
});
