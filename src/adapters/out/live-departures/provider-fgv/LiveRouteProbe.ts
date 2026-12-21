import { logger } from "@/config/logger";
import type { LiveRoute } from "@/config/environments";
import type { RoutedFgvClient } from "./RoutedFgvClient";

export interface Timers {
  setTimeout(fn: () => Promise<void>, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

type ProbedRouter = Pick<
  RoutedFgvClient,
  | "routes"
  | "preferredRoute"
  | "currentRoute"
  | "isDown"
  | "probe"
  | "slowCheck"
  | "restorePreferredRoute"
  | "useHealthyRoute"
>;

export interface LiveRouteProbeConfig {
  intervalMinutes: number;
  fgvStationId: number;
  /** Deadline of the extra lookup after a timed-out probe (see RoutedFgvClient.slowCheck). */
  slowCheckTimeoutMs: number;
}

/** Periodically looks up every route so outages show without users, traffic leaves a route
 *  declared down for one that answers and returns to the preferred route. A timed-out probe is
 *  followed by a slow check. The next tick is scheduled only after the previous one finishes. */
export class LiveRouteProbe {
  private handle: unknown;
  private running = false;

  constructor(
    private readonly router: ProbedRouter,
    private readonly config: LiveRouteProbeConfig,
    private readonly timers: Timers = { setTimeout, clearTimeout },
  ) {}

  start(): void {
    this.running = true;
    this.schedule();
  }

  stop(): void {
    this.running = false;
    if (this.handle !== undefined) this.timers.clearTimeout(this.handle);
    this.handle = undefined;
  }

  private schedule(): void {
    this.handle = this.timers.setTimeout(() => this.tick(), this.config.intervalMinutes * 60_000);
  }

  private async tick(): Promise<void> {
    this.handle = undefined;
    try {
      await this.probeAll();
    } catch (err) {
      logger.warn({ err }, "Live route probe failed");
    }
    if (this.running) this.schedule();
  }

  private async probeAll(): Promise<void> {
    const { fgvStationId, slowCheckTimeoutMs } = this.config;
    const ok = new Map<LiveRoute, boolean>();
    for (const route of this.router.routes) {
      const outcome = await this.router.probe(route, fgvStationId);
      ok.set(route, outcome.ok);
      if (!outcome.ok && outcome.reason === "timeout") {
        await this.router.slowCheck(route, fgvStationId, slowCheckTimeoutMs);
      }
    }
    const { preferredRoute, currentRoute } = this.router;
    if (ok.get(preferredRoute)) {
      if (currentRoute !== preferredRoute) this.router.restorePreferredRoute();
      return;
    }
    if (!this.router.isDown()) return;
    const healthy = this.router.routes.find((route) => route !== currentRoute && ok.get(route));
    if (healthy) this.router.useHealthyRoute(healthy);
  }
}
