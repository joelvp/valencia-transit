import { InlineKeyboard } from "grammy";
import type {
  DirectionView,
  GetStationDeparturesResult,
} from "@/core/application/query/GetStationDepartures";
import type { DepartureView } from "@/core/application/query/DepartureView";
import { encodeCallback } from "@/adapters/in/telegram/callbackData";
import type { getT } from "@/adapters/in/telegram/i18n";
import { lineNumberToEmoji, lineNumberToName } from "@/adapters/in/telegram/lineEmoji";
import { formatClock, formatTime, legendKey, SOURCE_ICON } from "./formatters";

type Translate = ReturnType<typeof getT>;
type BoardResult = Extract<GetStationDeparturesResult, { type: "departures" }>;

/** Soon departures read as a wait ("4 min"); later ones as the clock time. */
function formatDeparture(d: DepartureView): string {
  const when = d.minutesRemaining < 60 ? `${d.minutesRemaining} min` : formatTime(d.time);
  return `${SOURCE_ICON[d.source]} ${when}`;
}

function formatDirection(direction: DirectionView): string {
  const code = direction.line?.id;
  const line = code ? `${lineNumberToEmoji(code)} <b>${lineNumberToName(code)}</b>` : "⚪";
  const headsign = direction.headsign ? ` → ${direction.headsign}` : "";
  return `${line}${headsign}: ${direction.departures.map(formatDeparture).join(" · ")}`;
}

export function stationBoardKeyboard(t: Translate, stationId: string): InlineKeyboard {
  return new InlineKeyboard().text(
    t("refreshButton"),
    encodeCallback({ type: "station_board", stationId, refresh: true }),
  );
}

export function formatStationBoard(t: Translate, data: BoardResult, updatedAt?: Date): string {
  const departures = data.directions.flatMap((d) => d.departures);
  const parts = [
    [
      t("stationBoardTitle", { station: data.station.name }),
      "",
      t("stationBoardWindow", { minutes: data.windowMinutes }),
      ...data.directions.map(formatDirection),
      "",
      t(legendKey(departures)),
    ].join("\n"),
  ];
  if (data.liveDown) parts.push(t("liveDown"));
  if (updatedAt) parts.push(t("updatedAt", { time: formatClock(updatedAt, data.timezone) }));
  return parts.join("\n\n");
}

/** The text for any result, as HTML. */
export function stationBoardText(
  t: Translate,
  result: GetStationDeparturesResult,
  updatedAt?: Date,
): string {
  switch (result.type) {
    case "departures":
      return formatStationBoard(t, result, updatedAt);
    case "no_departures":
      return t("stationBoardEmpty", {
        station: result.station.name,
        minutes: result.windowMinutes,
      });
    case "no_active_service":
      return t("errNoService");
    case "station_not_found":
      return t("errInvalidData");
  }
}
