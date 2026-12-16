import { usageContext } from "@/adapters/in/telegram/usageContext";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { GetLineStations } from "@/core/application/query/GetLineStations";
import type { EventBus } from "@/core/application/event/EventBus";
import { StationLocationRequested } from "@/core/application/analytics/StationLocationRequested";
import type { ActionOf } from "@/adapters/in/telegram/callbackData";
import { getT } from "@/adapters/in/telegram/i18n";
import { logger } from "@/config/logger";
import { buildLineStationsView } from "./lineStationsMessage";

/** Line button in the lines list: replies with the line's stations. */
export async function handleLineStationsCallback(
  ctx: ExtendedContext,
  { lineId }: ActionOf<"line_stations">,
  getLineStations: GetLineStations,
): Promise<void> {
  const start = Date.now();
  const result = await getLineStations.execute(lineId, usageContext(ctx));
  if (!result) {
    await ctx.answerCallbackQuery({ text: getT(ctx.lang)("errLineNotFound") });
    return;
  }

  await ctx.answerCallbackQuery();
  const view = buildLineStationsView(result);
  await ctx.reply(view.text, { parse_mode: "HTML", reply_markup: view.reply_markup });
  logger.info(
    { userId: ctx.userId, lineId: result.line.id.value, durationMs: Date.now() - start },
    "Line stations viewed",
  );
}

/** Station button under a line: sends the station's location. */
export async function handleLocationCallback(
  ctx: ExtendedContext,
  { stationId, latitude, longitude }: ActionOf<"location">,
  eventBus: EventBus,
): Promise<void> {
  const start = Date.now();
  await ctx.answerCallbackQuery();
  await ctx.replyWithLocation(latitude, longitude);
  void eventBus.publish(new StationLocationRequested(stationId, usageContext(ctx)));
  logger.info(
    { userId: ctx.userId, stationId, durationMs: Date.now() - start },
    "Station location requested",
  );
}
