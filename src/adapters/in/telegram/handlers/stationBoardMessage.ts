import { InlineKeyboard } from "grammy";
import type { GetStationDeparturesResult } from "@/core/application/query/GetStationDepartures";
import type { DepartureView } from "@/core/application/query/DepartureView";
import { encodeCallback } from "@/adapters/in/telegram/callbackData";
import type { getT } from "@/adapters/in/telegram/i18n";
import { lineNumberToEmoji, lineNumberToName } from "@/adapters/in/telegram/lineEmoji";
import { formatClock, formatTime, legendKey, SOURCE_ICON } from "./formatters";

type Translate = ReturnType<typeof getT>;
type BoardResult = Extract<GetStationDeparturesResult, { type: "departures" }>;

/** Soon departures read as a wait ("4 min"); later ones as the clock time. */
function formatWhen(d: DepartureView): string {
  return d.minutesRemaining < 60 ? `${d.minutesRemaining} min` : formatTime(d.time);
}

/** One row per train, like the panel at the stop: line, destination, wait. */
function formatRow(d: DepartureView): string {
  const code = d.line?.id;
  const line = code ? `${lineNumberToEmoji(code)} <b>${lineNumberToName(code)}</b>` : "⚪";
  const destination = d.headsign ? ` ${d.headsign}` : "";
  return `${line}${destination} — <b>${formatWhen(d)}</b> ${SOURCE_ICON[d.source]}`;
}

/** Refresh, then save/saved; tapping the favourite button toggles it. */
export function stationBoardKeyboard(
  t: Translate,
  stationId: string,
  isFavorite: boolean,
): InlineKeyboard {
  return new InlineKeyboard()
    .text(t("refreshButton"), encodeCallback({ type: "station_board", stationId, refresh: true }))
    .row()
    .text(
      isFavorite ? t("savedButton") : t("saveButton"),
      encodeCallback({ type: isFavorite ? "station_unsave" : "station_save", stationId }),
    );
}

export function formatStationBoard(t: Translate, data: BoardResult, updatedAt?: Date): string {
  const parts = [
    [
      t("stationBoardTitle", { station: data.station.name }),
      "",
      t("nextDepartures"),
      ...data.departures.map(formatRow),
      "",
      t(legendKey(data.departures)),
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
