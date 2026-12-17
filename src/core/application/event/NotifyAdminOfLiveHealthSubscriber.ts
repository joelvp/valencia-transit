import type { EventSubscriber } from "./EventSubscriber.ts";
import type { PublishableEvent } from "./EventBus.ts";
import type { AdminNotifier } from "./AdminNotifier.ts";
import { LiveDeparturesUnavailable } from "./LiveDeparturesUnavailable.ts";
import { LiveDeparturesRecovered } from "./LiveDeparturesRecovered.ts";
import { LiveRouteSwitched } from "./LiveRouteSwitched.ts";
import { logger } from "@/config/logger";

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
        text: `FGV: ruta ${event.route} caída (${event.reason}) · ${event.failures} fallos desde ${since}`,
      };
    }
    if (event instanceof LiveDeparturesRecovered) {
      return {
        icon: "✅",
        text: `FGV: ruta ${event.route} recuperada tras ${formatDuration(event.downForMinutes)}`,
      };
    }
    if (event instanceof LiveRouteSwitched) {
      return {
        icon: "🔀",
        text: `FGV: cambio de ruta ${event.from} → ${event.to} (${event.reason})`,
      };
    }
    return null;
  }
}

/** "45 min", "2 h 5 min", "3 d 6 h": an outage can last days (e.g. a route refused since a deploy). */
function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} d ${hours % 24} h` : `${days} d`;
}
