import { logger } from "@/config/logger";
import type { LiveRoute } from "@/config/environments";
import { ApplicationEventType } from "@/core/application/event/ApplicationEventType";
import type { SystemEventRepository } from "@/core/application/event/SystemEventRepository";
import type { LiveHealthMonitor } from "./LiveHealthMonitor";
import type { FgvFailureReason } from "./FgvFailure";

/** After a restart, re-enters routes whose last stored transition was "unavailable" as down, silently,
 *  so the admin isn't alerted again for an outage they already know about. Routes that recovered
 *  keep their last outage as "last failure", so `/fgv` doesn't say "never" after a deploy. */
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
      if (!latest) continue;
      const outage =
        latest.type === ApplicationEventType.LIVE_DEPARTURES_UNAVAILABLE
          ? latest
          : await events.findLatestBySubjectId(route, [
              ApplicationEventType.LIVE_DEPARTURES_UNAVAILABLE,
            ]);
      if (outage?.type !== ApplicationEventType.LIVE_DEPARTURES_UNAVAILABLE) continue;

      const lastFailure = {
        at: outage.occurredOn,
        reason: String(outage.body.reason) as FgvFailureReason,
      };
      if (outage !== latest) {
        monitor.restoreLastFailure(route, lastFailure);
        continue;
      }

      const since = new Date(String(outage.body.since));
      if (Number.isNaN(since.getTime())) continue;
      monitor.restoreDown(route, { since, ...lastFailure });
      logger.info({ route, since }, "Live route restored as down from stored events");
    } catch (err) {
      logger.warn({ err, route }, "Could not restore live route health, starting fresh");
    }
  }
}
