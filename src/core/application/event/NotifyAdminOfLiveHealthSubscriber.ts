import type { EventSubscriber } from "./EventSubscriber.ts";
import type { PublishableEvent } from "./EventBus.ts";
import type { AdminNotifier } from "./AdminNotifier.ts";
import { LiveDeparturesUnavailable } from "./LiveDeparturesUnavailable.ts";
import { LiveDeparturesRecovered } from "./LiveDeparturesRecovered.ts";
import { LiveRouteSwitched } from "./LiveRouteSwitched.ts";
import { logger } from "@/config/logger";

const ROUTE_LABELS: Record<string, string> = { direct: "directo", proxy: "proxy" };

/** Tells the admin when live departures go down, recover or change route. Never throws. */
export class NotifyAdminOfLiveHealthSubscriber implements EventSubscriber {
  private readonly clock: Intl.DateTimeFormat;

  constructor(
    private readonly notifier: AdminNotifier,
    private readonly appEnv: string,
    timezone: string,
  ) {
    this.clock = new Intl.DateTimeFormat("es-ES", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: timezone,
    });
  }

  async handle(event: PublishableEvent): Promise<void> {
    const message = this.messageFor(event);
    if (message === null) return;
    try {
      await this.notifier.notify(`${message.icon} [${this.appEnv}] ${message.text}`);
    } catch (err) {
      logger.warn({ err, event: event.eventName }, "Admin notification failed");
    }
  }

  private messageFor(event: PublishableEvent): { icon: string; text: string } | null {
    if (event instanceof LiveDeparturesUnavailable) {
      const since = this.clock.format(new Date(event.since));
      return {
        icon: "⚠️",
        text: `FGV en directo caído (${label(event.route)}): ${event.reason} · ${event.failures} fallos desde ${since}`,
      };
    }
    if (event instanceof LiveDeparturesRecovered) {
      return {
        icon: "✅",
        text: `FGV en directo recuperado (${label(event.route)}) tras ${event.downForMinutes} min`,
      };
    }
    if (event instanceof LiveRouteSwitched) {
      return {
        icon: "🔀",
        text: `FGV en directo: ruta ${label(event.from)} → ${label(event.to)} (${event.reason})`,
      };
    }
    return null;
  }
}

function label(route: string): string {
  return ROUTE_LABELS[route] ?? route;
}
