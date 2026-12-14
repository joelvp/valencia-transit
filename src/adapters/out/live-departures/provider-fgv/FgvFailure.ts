import { FgvApiError } from "./FgvApiError";

export type FgvFailureReason = "proxy_refused" | "timeout" | "network" | `http_${number}`;

export type FgvOutcome = { ok: true } | { ok: false; reason: FgvFailureReason };

export function classifyFgvFailure(error: unknown): FgvFailureReason {
  if (error instanceof FgvApiError) return `http_${error.status}`;
  const { name, code, message } = (error ?? {}) as {
    name?: string;
    code?: string;
    message?: string;
  };
  if (code === "ERR_PROXY_TUNNEL" || message?.includes("Proxy refused to open a tunnel")) {
    return "proxy_refused";
  }
  if (name === "TimeoutError" || name === "AbortError") return "timeout";
  return "network";
}

/** The route itself is unusable (so the other route may work); FGV errors and slowness are not. */
export function isConnectionFailure(reason: FgvFailureReason): boolean {
  return reason === "proxy_refused" || reason === "network";
}
