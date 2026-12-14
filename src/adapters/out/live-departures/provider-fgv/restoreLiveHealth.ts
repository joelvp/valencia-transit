import { logger } from "@/config/logger";
import type { LiveRoute } from "@/config/environments";
import { ApplicationEventType } from "@/core/application/event/ApplicationEventType";
import type { SystemEventRepository } from "@/core/application/event/SystemEventRepository";
import type { LiveHealthMonitor } from "./LiveHealthMonitor";
import type { FgvFailureReason } from "./FgvFailure";

/** After a restart, re-enters routes whose last stored transition was "unavailable" as down, silently,
 *  so the admin isn't alerted again for an outage they already know about. */
export async function restoreLiveHealth(
  monitor: LiveHealthMonitor,
  events: SystemEventRepository,
  routes: LiveRoute[],
): Promise<void> {
  for (const route of routes) {
    try {
      const latest = await events.findLatestBySubjectId(route, [
        ApplicationEventType.LIVE_DEPARTURES_UNAVAILABLE,
        ApplicationEventType.LIVE_DEPARTURES_RECOVERED,
      ]);
      if (latest?.type !== ApplicationEventType.LIVE_DEPARTURES_UNAVAILABLE) continue;

      const since = new Date(String(latest.body.since));
      if (Number.isNaN(since.getTime())) continue;
      monitor.restoreDown(route, {
        since,
        reason: String(latest.body.reason) as FgvFailureReason,
        lastFailureAt: latest.occurredOn,
      });
      logger.info({ route, since }, "Live route restored as down from stored events");
    } catch (err) {
      logger.warn({ err, route }, "Could not restore live route health, starting fresh");
    }
  }
}
