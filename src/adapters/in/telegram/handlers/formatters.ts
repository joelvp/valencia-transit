import type { DepartureView } from "@/core/application/query/DepartureView";
import { getT } from "@/adapters/in/telegram/i18n";
import {
  lineNumberToEmoji,
  lineNumberToName,
  lineNumberToHeaderEmoji,
} from "@/adapters/in/telegram/lineEmoji";

/** "HH:MM" where HH may be 24+ for post-midnight service-day times. */
export function formatTime(time: string): string {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return `${String(hours % 24).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function formatWait(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}min`;
}

function formatHeader(
  origin: string,
  destination: string,
  routeLineName: string | null,
  durationMinutes?: number | null,
): string {
  const emoji = lineNumberToHeaderEmoji(routeLineName);
  const duration = durationMinutes != null ? `  (~${durationMinutes} min)` : "";
  return `${emoji} <b>${origin} → ${destination}</b>${duration}`;
}

/** The clock the user reads is the network's own. */
export function formatClock(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

export const SOURCE_ICON: Record<DepartureView["source"], string> = { live: "📡", scheduled: "🕒" };

export function legendKey(
  departures: DepartureView[],
): "legendLive" | "legendMixed" | "legendScheduled" {
  const live = departures.filter((d) => d.source === "live").length;
  if (live === 0) return "legendScheduled";
  return live === departures.length ? "legendLive" : "legendMixed";
}

export function formatDepartures(
  t: ReturnType<typeof getT>,
  origin: string,
  destination: string,
  departures: DepartureView[],
  firstTomorrow: DepartureView | null = null,
  routeLineName: string | null = null,
): string {
  const duration = departures.find((d) => d.durationMinutes !== null)?.durationMinutes;
  const header = formatHeader(origin, destination, routeLineName, duration);
  const lines = departures.map((d) => {
    const time = `<b>${formatTime(d.time)}</b>`;
    const headsign = d.headsign ? ` → ${d.headsign}` : "";
    const lineName = d.line?.id ?? null;
    const lineInfo = lineName
      ? ` — ${lineNumberToEmoji(lineName)}<b>${lineNumberToName(lineName)}</b>`
      : "";
    return `${SOURCE_ICON[d.source]} ${time} (${formatWait(d.minutesRemaining)})${lineInfo}${headsign}`;
  });

  const tomorrowLine = firstTomorrow
    ? [
        t("firstTomorrow", {
          time: formatTime(firstTomorrow.time),
        }),
      ]
    : [];

  return [
    header,
    "",
    t("nextDepartures"),
    ...lines,
    ...(tomorrowLine.length ? ["", ...tomorrowLine] : []),
    "",
    t(legendKey(departures)),
  ].join("\n");
}

export function formatNoMoreToday(
  t: ReturnType<typeof getT>,
  origin: string,
  destination: string,
  firstTomorrow: DepartureView | null,
  routeLineName: string | null = null,
): string {
  const header = formatHeader(origin, destination, routeLineName);
  const noMore = `\n${t("noMoreToday", { origin, destination })}`;

  if (firstTomorrow) {
    const time = formatTime(firstTomorrow.time);
    return `${header}${noMore}\n\n${t("firstTomorrow", { time })}`;
  }

  return `${header}${noMore}`;
}
