import { ServiceCalendar } from "@/core/domain/time/ServiceCalendar";
import type { ServiceDate } from "@/core/domain/time/ServiceDate";

/** The next instant after `now` when the wall clock in `timezone` reads `dailyAt` ("HH:MM"). */
export function nextDailyRun(now: Date, dailyAt: string, timezone: string): Date {
  const [hour, minute] = dailyAt.split(":").map(Number) as [number, number];
  let day = new ServiceCalendar(timezone).serviceDateOf(now);
  for (;;) {
    const candidate = wallClockInstant(day, hour, minute, timezone);
    if (candidate > now) return candidate;
    day = day.next();
  }
}

function wallClockInstant(day: ServiceDate, hour: number, minute: number, timezone: string): Date {
  const [year, month, date] = day.value.split("-").map(Number) as [number, number, number];
  const asUtc = Date.UTC(year, month - 1, date, hour, minute);
  // Re-check the offset at the result: it differs from the first guess on DST change days.
  const first = asUtc - offsetMs(new Date(asUtc), timezone);
  return new Date(asUtc - offsetMs(new Date(first), timezone));
}

/** How far `timezone`'s wall clock is ahead of UTC at `instant`. */
function offsetMs(instant: Date, timezone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(instant)
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<string, number>;
  const wallClock = Date.UTC(
    parts["year"]!,
    parts["month"]! - 1,
    parts["day"]!,
    parts["hour"]!,
    parts["minute"]!,
  );
  return wallClock - Math.floor(instant.getTime() / 60_000) * 60_000;
}
