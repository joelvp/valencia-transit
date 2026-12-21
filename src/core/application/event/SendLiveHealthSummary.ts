import type { AdminNotifier } from "./AdminNotifier.ts";
import { ApplicationEventType } from "./ApplicationEventType.ts";
import type { StoredSystemEvent } from "./StoredSystemEvent.ts";
import type { SystemEventRepository } from "./SystemEventRepository.ts";
import { formatDuration } from "./formatDuration.ts";
import { logger } from "@/config/logger";

const DAY_MS = 24 * 60 * 60_000;
const TYPES = [
  ApplicationEventType.LIVE_DEPARTURES_UNAVAILABLE,
  ApplicationEventType.LIVE_DEPARTURES_RECOVERED,
  ApplicationEventType.LIVE_ROUTE_SWITCHED,
  ApplicationEventType.LIVE_SLOW_CHECK_COMPLETED,
];

export type SendLiveHealthSummaryResult = { type: "sent" } | { type: "nothing_to_report" };

/** Sends the admin one message about the live-departure outages of the last 24 h, short ones
 *  included (they aren't alerted on their own). Silent on a day without outages. */
export class SendLiveHealthSummary {
  private readonly clockFormat: Intl.DateTimeFormat;

  constructor(
    private readonly events: SystemEventRepository,
    private readonly notifier: AdminNotifier,
    private readonly appEnv: string,
    timezone: string,
  ) {
    this.clockFormat = new Intl.DateTimeFormat("es-ES", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: timezone,
    });
  }

  async execute(now: Date): Promise<SendLiveHealthSummaryResult> {
    const events = await this.events.findByTypesSince(TYPES, new Date(now.getTime() - DAY_MS));
    const routes = [...new Set(events.filter(isOutageEvent).map((e) => e.subjectId!))].sort();
    if (routes.length === 0) return { type: "nothing_to_report" };

    const lines = [
      `📊 [${this.appEnv}] FGV, cortes de las últimas 24 h`,
      ...routes.map((route) => this.routeLine(route, events)),
    ];
    const switches = events.filter((e) => e.type === ApplicationEventType.LIVE_ROUTE_SWITCHED);
    if (switches.length > 0) lines.push(`Cambios de ruta: ${switches.length}`);
    const slowChecks = events.filter(
      (e) => e.type === ApplicationEventType.LIVE_SLOW_CHECK_COMPLETED,
    );
    if (slowChecks.length > 0) lines.push(slowCheckLine(slowChecks));

    try {
      await this.notifier.notify(lines.join("\n"));
    } catch (err) {
      logger.warn({ err }, "Live health summary could not be sent");
    }
    return { type: "sent" };
  }

  private routeLine(route: string, events: StoredSystemEvent[]): string {
    const own = events.filter((e) => e.subjectId === route && isOutageEvent(e));
    const durations = own
      .filter((e) => e.type === ApplicationEventType.LIVE_DEPARTURES_RECOVERED)
      .map((e) => Number(e.body.downForMinutes));
    const parts: string[] = [];
    if (durations.length > 0) {
      const total = durations.reduce((sum, minutes) => sum + minutes, 0);
      const count = durations.length === 1 ? "1 corte" : `${durations.length} cortes`;
      parts.push(
        `${count}, ${formatDuration(total)} en total (el más largo, ${formatDuration(Math.max(...durations))})`,
      );
    }
    const last = own[own.length - 1]!;
    if (last.type === ApplicationEventType.LIVE_DEPARTURES_UNAVAILABLE) {
      parts.push(`sigue caída desde ${this.clockFormat.format(new Date(String(last.body.since)))}`);
    }
    return `${route}: ${parts.join(" · ")}`;
  }
}

function isOutageEvent(event: StoredSystemEvent): boolean {
  return (
    event.subjectId !== null &&
    (event.type === ApplicationEventType.LIVE_DEPARTURES_UNAVAILABLE ||
      event.type === ApplicationEventType.LIVE_DEPARTURES_RECOVERED)
  );
}

/** How the lookups that timed out did with a long deadline: answered late, or not at all. */
function slowCheckLine(checks: StoredSystemEvent[]): string {
  const answered = checks
    .map((e) => e.body.answeredInMs)
    .filter((ms): ms is number => typeof ms === "number")
    .sort((a, b) => a - b);
  const timeoutS = seconds(Number(checks[checks.length - 1]!.body.timeoutMs));
  const base = `Timeouts repetidos con ${timeoutS} s de espera: contestaron ${answered.length} de ${checks.length}`;
  if (answered.length === 0) return base;
  const median = answered[Math.floor((answered.length - 1) / 2)]!;
  return `${base} (mediana ${seconds(median)} s)`;
}

function seconds(ms: number): string {
  return (ms / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 });
}
