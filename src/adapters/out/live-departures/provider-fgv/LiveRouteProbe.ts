import { logger } from "@/config/logger";
import type { LiveRoute } from "@/config/environments";
import type { RoutedFgvClient } from "./RoutedFgvClient";

export interface Timers {
  setTimeout(fn: () => Promise<void>, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

type ProbedRouter = Pick<
  RoutedFgvClient,
  "routes" | "preferredRoute" | "currentRoute" | "probe" | "restorePreferredRoute"
>;

/** Periodically looks up every route so outages show without users and traffic returns to the
 *  preferred route. The next tick is scheduled only after the previous one finishes. */
export class LiveRouteProbe {
  private handle: unknown;
  private running = false;

  constructor(
    private readonly router: ProbedRouter,
    private readonly config: { intervalMinutes: number; fgvStationId: number },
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
    const ok = new Map<LiveRoute, boolean>();
    for (const route of this.router.routes) {
      ok.set(route, await this.router.probe(route, this.config.fgvStationId));
    }
    const { preferredRoute } = this.router;
    if (ok.get(preferredRoute) && this.router.currentRoute !== preferredRoute) {
      this.router.restorePreferredRoute();
    }
  }
}
