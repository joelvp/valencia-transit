import type { GetLineStationsResult } from "@/core/application/query/GetLineStations";
import { encodeCallback } from "@/adapters/in/telegram/callbackData";
import { lineNumberToEmoji, lineNumberToHeaderEmoji } from "@/adapters/in/telegram/lineEmoji";

/** Header plus one "show on map" button per station, in line order. */
export function buildLineStationsView(result: GetLineStationsResult) {
  const code = result.line.id.code;
  const from = result.stations[0]?.name ?? "";
  const to = result.stations[result.stations.length - 1]?.name ?? "";
  const text = `${lineNumberToHeaderEmoji(code)} ${lineNumberToEmoji(code)} <b>L${code}: ${from} → ${to}</b>`;
  const inline_keyboard = result.stations.map((s, i) => [
    {
      text: `${i + 1}. ${s.name}`,
      callback_data: encodeCallback({
        type: "location",
        stationId: s.id,
        latitude: s.latitude,
        longitude: s.longitude,
      }),
    },
  ]);
  return { text, reply_markup: { inline_keyboard } };
}
