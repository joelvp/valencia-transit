import type { EventSubscriber } from "./EventSubscriber.ts";
import type { PublishableEvent } from "./EventBus.ts";
import type { AdminNotifier } from "./AdminNotifier.ts";
import { LiveDeparturesUnavailable } from "./LiveDeparturesUnavailable.ts";
import { LiveDeparturesRecovered } from "./LiveDeparturesRecovered.ts";
import { formatDuration } from "./formatDuration.ts";
import { logger } from "@/config/logger";

export interface AlertTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface LiveAlertOptions {
  /** Only outages still going after this long reach the admin; shorter ones go to the daily summary. */
  notifyAfterMinutes: number;
  clock?: () => number;
  timers?: AlertTimers;
}

/** Recoveries of several routes within this window (one probe round) share a message. */
const RECOVERY_GROUP_MS = 60_000;
const MINUTE_MS = 60_000;

interface Outage {
  since: number;
  reason: string;
  alerted: boolean;
  timer: unknown;
}

/** Tells the admin about long live-departure outages, one message for every route down at once,
 *  and about their recovery. Short outages and route switches stay silent. Never throws. */
export class NotifyAdminOfLiveHealthSubscriber implements EventSubscriber {
  private readonly clockFormat: Intl.DateTimeFormat;
  private readonly now: () => number;
  private readonly timers: AlertTimers;
  private readonly outages = new Map<string, Outage>();
  private recoveries: { route: string; minutes: number }[] = [];
  private recoveryTimer: unknown;

  constructor(
    private readonly notifier: AdminNotifier,
    private readonly appEnv: string,
    timezone: string,
    private readonly options: LiveAlertOptions,
  ) {
    this.clockFormat = new Intl.DateTimeFormat("es-ES", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: timezone,
    });
    this.now = options.clock ?? Date.now;
    this.timers = options.timers ?? { setTimeout, clearTimeout };
  }

  async handle(event: PublishableEvent): Promise<void> {
    if (event instanceof LiveDeparturesUnavailable) this.onUnavailable(event);
    if (event instanceof LiveDeparturesRecovered) this.onRecovered(event);
  }

  /** Drops pending alerts (shutdown). */
  stop(): void {
    for (const outage of this.outages.values()) this.timers.clearTimeout(outage.timer);
    if (this.recoveryTimer !== undefined) this.timers.clearTimeout(this.recoveryTimer);
    this.outages.clear();
    this.recoveries = [];
    this.recoveryTimer = undefined;
  }

  private onUnavailable(event: LiveDeparturesUnavailable): void {
    const since = new Date(event.since).getTime();
    const dueInMs = since + this.options.notifyAfterMinutes * MINUTE_MS - this.now();
    this.timers.clearTimeout(this.outages.get(event.route)?.timer);
    this.outages.set(event.route, {
      since,
      reason: event.reason,
      alerted: false,
      timer: this.timers.setTimeout(() => void this.alertOutages(), Math.max(0, dueInMs)),
    });
  }

  private onRecovered(event: LiveDeparturesRecovered): void {
    const outage = this.outages.get(event.route);
    this.outages.delete(event.route);
    if (outage) this.timers.clearTimeout(outage.timer);
    // Unknown outage = restored as down after a restart: its alert went out only if it was long.
    const alerted = outage
      ? outage.alerted
      : event.downForMinutes >= this.options.notifyAfterMinutes;
    if (!alerted) return;

    this.recoveries.push({ route: event.route, minutes: event.downForMinutes });
    this.recoveryTimer ??= this.timers.setTimeout(
      () => void this.announceRecoveries(),
      RECOVERY_GROUP_MS,
    );
  }

  /** Alerts every route down and not yet announced, the one whose time came included. */
  private async alertOutages(): Promise<void> {
    const pending = [...this.outages.entries()].filter(([, outage]) => !outage.alerted);
    if (pending.length === 0) return;
    for (const [, outage] of pending) {
      outage.alerted = true;
      this.timers.clearTimeout(outage.timer);
    }

    const routes = pending.map(([route]) => route);
    const since = this.clockFormat.format(new Date(Math.min(...pending.map(([, o]) => o.since))));
    const reasons = new Set(pending.map(([, o]) => o.reason));
    const reason =
      reasons.size === 1
        ? [...reasons][0]
        : pending.map(([route, o]) => `${route}: ${o.reason}`).join(", ");
    const text =
      routes.length === 1
        ? `FGV: ruta ${routes[0]} caída desde ${since} (${reason})`
        : `FGV: rutas ${joinRoutes(routes)} caídas desde ${since} (${reason})`;
    await this.send("⚠️", text);
  }

  private async announceRecoveries(): Promise<void> {
    const recoveries = this.recoveries;
    this.recoveries = [];
    this.recoveryTimer = undefined;
    const text =
      recoveries.length === 1
        ? `FGV: ruta ${recoveries[0]!.route} recuperada tras ${formatDuration(recoveries[0]!.minutes)}`
        : `FGV: rutas recuperadas · ${recoveries
            .map(({ route, minutes }) => `${route} tras ${formatDuration(minutes)}`)
            .join(" · ")}`;
    await this.send("✅", text);
  }

  private async send(icon: string, text: string): Promise<void> {
    try {
      await this.notifier.notify(`${icon} [${this.appEnv}] ${text}`);
    } catch (err) {
      logger.warn({ err }, "Admin notification failed");
    }
  }
}

function joinRoutes(routes: string[]): string {
  return routes.length === 1
    ? routes[0]!
    : `${routes.slice(0, -1).join(", ")} y ${routes[routes.length - 1]}`;
}
