export type LiveRouteName = "direct" | "proxy";
export type LiveRouteMode = LiveRouteName | "auto";

export interface LiveRouteHealth {
  route: LiveRouteName;
  /** failing = last lookup failed but the route isn't declared down yet. */
  state: "no_data" | "ok" | "failing" | "down";
  failuresInWindow: number;
  /** Failures in the window needed to declare the route down. */
  threshold: number;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  lastFailureReason: string | null;
}

export interface LiveRouteStatus {
  current: LiveRouteName;
  preferred: LiveRouteName;
  /** "auto" = failover and restore active; otherwise the forced route. */
  mode: LiveRouteMode;
  routes: LiveRouteHealth[];
}

export type SetLiveRouteModeResult = { ok: true } | { ok: false; reason: "route_unavailable" };

/** Operator view and override of how live departure lookups reach FGV. */
export interface LiveRouteControl {
  status(): LiveRouteStatus;
  setMode(mode: LiveRouteMode): SetLiveRouteModeResult;
}
