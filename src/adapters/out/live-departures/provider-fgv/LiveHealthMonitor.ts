import type { EventBus } from "@/core/application/event/EventBus";
import { LiveDeparturesUnavailable } from "@/core/application/event/LiveDeparturesUnavailable";
import { LiveDeparturesRecovered } from "@/core/application/event/LiveDeparturesRecovered";
import type { LiveRoute } from "@/config/environments";
import type { FgvFailureReason, FgvOutcome } from "./FgvFailure";
import type { LiveRouteVia } from "./LiveRouteControl";

interface Lookup {
  at: number;
  failure: FgvFailureReason | null;
}

interface RouteState {
  lookups: Lookup[];
  downSince: number | null;
  lastOutcome: "success" | "failure" | null;
  lastSuccessAt: number | null;
  lastFailure: { at: number; reason: FgvFailureReason } | null;
}

export type RouteHealthState = "no_data" | "ok" | "failing" | "down";

export interface RouteSnapshot {
  /** failing = last lookup failed but the route isn't declared down yet. */
  state: RouteHealthState;
  failuresInWindow: number;
  /** Failures needed in the window (with no success) to declare the route down. */
  threshold: number;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  lastFailureReason: FgvFailureReason | null;
}

export interface LiveHealthThresholds {
  windowMinutes: number;
  minLookups: number;
}

const MINUTE_MS = 60_000;

/** Tracks FGV lookups per route and publishes an event only when a route goes down or recovers.
 *  Fed by live searches today; a periodic probe can call `record` the same way. */
export class LiveHealthMonitor {
  private readonly states = new Map<LiveRoute, RouteState>();

  constructor(
    private readonly eventBus: EventBus,
    private readonly thresholds: LiveHealthThresholds,
    private readonly now: () => number = Date.now,
    private readonly vias: Partial<Record<LiveRoute, LiveRouteVia>> = {},
  ) {}

  /** Events from before a route changed how it reaches FGV belong to the old setup. */
  viaOf(route: LiveRoute): LiveRouteVia {
    return this.vias[route] ?? (route === "direct" ? "direct" : "http-proxy");
  }

  record(route: LiveRoute, outcome: FgvOutcome): void {
    const state = this.stateOf(route);
    const at = this.now();
    state.lookups.push({ at, failure: outcome.ok ? null : outcome.reason });
    this.dropExpired(state, at);

    state.lastOutcome = outcome.ok ? "success" : "failure";
    if (outcome.ok) {
      state.lastSuccessAt = at;
      this.markUp(route, state, at);
    } else {
      state.lastFailure = { at, reason: outcome.reason };
      if (state.downSince === null) this.markDownIfWindowAllFailed(route, state);
    }
  }

  snapshot(route: LiveRoute): RouteSnapshot {
    const state = this.states.get(route);
    return {
      state: this.healthOf(state),
      failuresInWindow: this.failuresInWindow(state),
      threshold: this.thresholds.minLookups,
      lastSuccessAt: state?.lastSuccessAt != null ? new Date(state.lastSuccessAt) : null,
      lastFailureAt: state?.lastFailure ? new Date(state.lastFailure.at) : null,
      lastFailureReason: state?.lastFailure?.reason ?? null,
    };
  }

  /** Re-enters a route as down after a restart, without publishing: the alert already went out. */
  restoreDown(
    route: LiveRoute,
    previous: { since: Date; at: Date; reason: FgvFailureReason },
  ): void {
    const state = this.stateOf(route);
    state.downSince = previous.since.getTime();
    state.lastOutcome = "failure";
    this.restoreLastFailure(route, previous);
  }

  /** Remembers a failure from before a restart, for display only: health stays as it is. */
  restoreLastFailure(route: LiveRoute, failure: { at: Date; reason: FgvFailureReason }): void {
    const state = this.stateOf(route);
    if (state.lastFailure && state.lastFailure.at >= failure.at.getTime()) return;
    state.lastFailure = { at: failure.at.getTime(), reason: failure.reason };
  }

  isDown(route: LiveRoute): boolean {
    return this.states.get(route)?.downSince != null;
  }

  private healthOf(state: RouteState | undefined): RouteHealthState {
    if (!state?.lastOutcome) return "no_data";
    if (state.downSince !== null) return "down";
    return state.lastOutcome === "success" ? "ok" : "failing";
  }

  private failuresInWindow(state: RouteState | undefined): number {
    if (!state) return 0;
    const cutoff = this.now() - this.thresholds.windowMinutes * MINUTE_MS;
    return state.lookups.filter((l) => l.failure !== null && l.at > cutoff).length;
  }

  private markUp(route: LiveRoute, state: RouteState, at: number): void {
    if (state.downSince === null) return;
    const downForMinutes = Math.round((at - state.downSince) / MINUTE_MS);
    state.downSince = null;
    void this.eventBus.publish(new LiveDeparturesRecovered(route, downForMinutes));
  }

  private markDownIfWindowAllFailed(route: LiveRoute, state: RouteState): void {
    const failures = state.lookups.filter((l) => l.failure !== null);
    if (failures.length < this.thresholds.minLookups || failures.length < state.lookups.length) {
      return;
    }
    const first = failures[0]!;
    const last = failures[failures.length - 1]!;
    state.downSince = first.at;
    void this.eventBus.publish(
      new LiveDeparturesUnavailable(
        route,
        last.failure!,
        new Date(first.at).toISOString(),
        failures.length,
        this.viaOf(route),
      ),
    );
  }

  private dropExpired(state: RouteState, now: number): void {
    const cutoff = now - this.thresholds.windowMinutes * MINUTE_MS;
    state.lookups = state.lookups.filter((l) => l.at > cutoff);
  }

  private stateOf(route: LiveRoute): RouteState {
    let state = this.states.get(route);
    if (!state) {
      state = {
        lookups: [],
        downSince: null,
        lastOutcome: null,
        lastSuccessAt: null,
        lastFailure: null,
      };
      this.states.set(route, state);
    }
    return state;
  }
}
