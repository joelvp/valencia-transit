import type { EventBus } from "@/core/application/event/EventBus";
import { LiveRouteSwitched } from "@/core/application/event/LiveRouteSwitched";
import { LiveSlowCheckCompleted } from "@/core/application/event/LiveSlowCheckCompleted";
import type { LiveRoute } from "@/config/environments";
import type {
  LiveRouteControl,
  LiveRouteMode,
  LiveRouteStatus,
  SetLiveRouteModeResult,
} from "./LiveRouteControl";
import type { FgvApiClient, FgvPrevisionResponse } from "./FgvApiClient";
import { classifyFgvFailure, isConnectionFailure, type FgvOutcome } from "./FgvFailure";
import type { LiveHealthMonitor } from "./LiveHealthMonitor";

type RouteClient = Pick<FgvApiClient, "fetchPrevisiones" | "primeSession">;

export interface RoutedFgvClientOptions {
  /** One client per usable route, each with its own FGV session. Two clients enable failover. */
  clients: Partial<Record<LiveRoute, RouteClient>>;
  startRoute: LiveRoute;
  preferredRoute: LiveRoute;
  /** Default deadline for one lookup, shared by every route tried. */
  timeoutMs: number;
}

/** Sends lookups through the current route; if it can't connect, retries on the other one within
 *  the same deadline and sticks to whichever answers. Every outcome goes to the health monitor. */
export class RoutedFgvClient implements RouteClient, LiveRouteControl {
  private current: LiveRoute;
  /** Runtime override from `setMode`; null = automatic. Lost on restart. */
  private forced: LiveRoute | null = null;

  constructor(
    private readonly options: RoutedFgvClientOptions,
    private readonly monitor: Pick<LiveHealthMonitor, "record" | "snapshot" | "viaOf">,
    private readonly eventBus: EventBus,
  ) {
    this.current = options.startRoute;
  }

  get currentRoute(): LiveRoute {
    return this.current;
  }

  primeSession(): Promise<void> {
    return this.run((client, deadline) => client.primeSession(deadline));
  }

  fetchPrevisiones(fgvStationId: number, deadline?: AbortSignal): Promise<FgvPrevisionResponse> {
    return this.run((client, signal) => client.fetchPrevisiones(fgvStationId, signal), deadline);
  }

  /** True while the route in use is declared down by the health monitor (outage confirmed). */
  isDown(): boolean {
    return this.monitor.snapshot(this.current).state === "down";
  }

  get preferredRoute(): LiveRoute {
    return this.options.preferredRoute;
  }

  get routes(): LiveRoute[] {
    return (Object.keys(this.options.clients) as LiveRoute[]).filter(
      (route) => this.options.clients[route],
    );
  }

  /** One lookup on that route only: no failover, own deadline, outcome recorded. Never throws. */
  async probe(route: LiveRoute, fgvStationId: number): Promise<FgvOutcome> {
    const deadline = AbortSignal.timeout(this.options.timeoutMs);
    try {
      await this.attempt(
        route,
        (client, signal) => client.fetchPrevisiones(fgvStationId, signal),
        deadline,
      );
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: classifyFgvFailure(error) };
    }
  }

  /** One lookup with a long deadline, kept out of route health: tells a slow FGV from a silent one.
   *  Publishes how long it took. Never throws. */
  async slowCheck(route: LiveRoute, fgvStationId: number, timeoutMs: number): Promise<void> {
    const started = Date.now();
    let answeredInMs: number | null = null;
    try {
      await this.options.clients[route]!.fetchPrevisiones(
        fgvStationId,
        AbortSignal.timeout(timeoutMs),
      );
      answeredInMs = Date.now() - started;
    } catch {
      // No answer in time (or an error): published as no answer.
    }
    void this.eventBus.publish(new LiveSlowCheckCompleted(route, answeredInMs, timeoutMs));
  }

  /** Move traffic back once the preferred route works again. No-op while a route is forced. */
  restorePreferredRoute(): void {
    if (this.forced) return;
    this.switchTo(this.options.preferredRoute, "preferred_restored");
  }

  /** Move traffic off a route declared down to one that just answered. No-op while forced. */
  useHealthyRoute(route: LiveRoute): void {
    if (this.forced) return;
    this.switchTo(route, "current_down");
  }

  status(): LiveRouteStatus {
    return {
      current: this.current,
      preferred: this.options.preferredRoute,
      mode: this.forced ?? "auto",
      routes: this.routes.map((route) => ({
        route,
        via: this.monitor.viaOf(route),
        ...this.monitor.snapshot(route),
      })),
    };
  }

  setMode(mode: LiveRouteMode): SetLiveRouteModeResult {
    if (mode === "auto") {
      this.forced = null;
      return { ok: true };
    }
    if (!this.options.clients[mode]) return { ok: false, reason: "route_unavailable" };
    this.forced = mode;
    this.switchTo(mode, "manual");
    return { ok: true };
  }

  private async run<T>(
    op: (client: RouteClient, deadline: AbortSignal) => Promise<T>,
    deadline: AbortSignal = AbortSignal.timeout(this.options.timeoutMs),
  ): Promise<T> {
    const route = this.current;
    try {
      return await this.attempt(route, op, deadline);
    } catch (error) {
      const reason = classifyFgvFailure(error);
      const other = this.otherRoute(route);
      if (this.forced || !other || !isConnectionFailure(reason) || deadline.aborted) throw error;

      const result = await this.attempt(other, op, deadline);
      this.switchTo(other, reason);
      return result;
    }
  }

  private async attempt<T>(
    route: LiveRoute,
    op: (client: RouteClient, deadline: AbortSignal) => Promise<T>,
    deadline: AbortSignal,
  ): Promise<T> {
    try {
      const result = await op(this.options.clients[route]!, deadline);
      this.monitor.record(route, { ok: true });
      return result;
    } catch (error) {
      this.monitor.record(route, { ok: false, reason: classifyFgvFailure(error) });
      throw error;
    }
  }

  private otherRoute(route: LiveRoute): LiveRoute | null {
    const other: LiveRoute = route === "direct" ? "proxy" : "direct";
    return this.options.clients[other] ? other : null;
  }

  private switchTo(route: LiveRoute, reason: string): void {
    if (route === this.current || !this.options.clients[route]) return;
    const from = this.current;
    this.current = route;
    void this.eventBus.publish(new LiveRouteSwitched(from, route, reason));
  }
}
