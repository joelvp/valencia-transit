import { InlineKeyboard } from "grammy";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { GetStationDepartures } from "@/core/application/query/GetStationDepartures";
import type { ResolveStation } from "@/core/application/query/ResolveStation";
import type { StationView } from "@/core/application/query/StationView";
import type { ConversationStore } from "@/adapters/in/telegram/conversation/ConversationStore";
import { encodeCallback, type ActionOf } from "@/adapters/in/telegram/callbackData";
import { getT } from "@/adapters/in/telegram/i18n";
import { usageContext } from "@/adapters/in/telegram/usageContext";
import { logger } from "@/config/logger";
import { editIgnoringNotModified } from "./departureMessage";
import { cancelButton } from "./searchPrompt";
import { stationBoardKeyboard, stationBoardText } from "./stationBoardMessage";

type Translate = ReturnType<typeof getT>;

/** Button that opens a station's board, e.g. under "Where to?" once the origin is known. */
export const allDeparturesButton = (t: Translate, stationId: string): InlineKeyboard =>
  new InlineKeyboard().text(
    t("allDeparturesButton"),
    encodeCallback({ type: "station_board", stationId, refresh: false }),
  );

const candidatesKeyboard = (candidates: StationView[]): InlineKeyboard => {
  const keyboard = new InlineKeyboard();
  for (const c of candidates) {
    keyboard
      .text(c.name, encodeCallback({ type: "station_board", stationId: c.id, refresh: false }))
      .row();
  }
  return keyboard;
};

/** "🔎 Station" menu button: asks for the station. */
export async function startStationFlow(
  ctx: ExtendedContext,
  conversations: ConversationStore,
): Promise<void> {
  const t = getT(ctx.lang);
  conversations.set(ctx.chat?.id ?? 0, { step: "awaiting_station" });
  await ctx.reply(t("askStation"), { reply_markup: cancelButton(t) });
}

/** The station typed after "🔎 Station": shows its board, or asks which one. */
export async function handleStationInput(
  ctx: ExtendedContext,
  text: string,
  resolveStation: ResolveStation,
  getStationDepartures: GetStationDepartures,
  conversations: ConversationStore,
): Promise<void> {
  const t = getT(ctx.lang);
  const input = text.trim();
  const result = await resolveStation.execute(input);
  if (result.type === "not_found") {
    await ctx.reply(t("stationNotFoundInFlow", { name: input }), { reply_markup: cancelButton(t) });
    return;
  }
  if (result.type === "ambiguous") {
    await ctx.reply(t("whichStation"), { reply_markup: candidatesKeyboard(result.candidates) });
    return;
  }
  conversations.clear(ctx.chat?.id ?? 0);
  try {
    const board = await getStationDepartures.execute(result.station.id, new Date(), {
      ...usageContext(ctx),
      mode: "open",
    });
    await ctx.reply(stationBoardText(t, board), {
      parse_mode: "HTML",
      reply_markup: stationBoardKeyboard(t, result.station.id),
    });
  } catch (err) {
    logger.error({ userId: ctx.userId, err }, "Station board — error");
    await ctx.reply(t("errUnknown"));
  }
}

/** Opens (candidate, "all departures") or refreshes a board, editing the message that carried it. */
export async function handleStationBoardCallback(
  ctx: ExtendedContext,
  { stationId, refresh }: ActionOf<"station_board">,
  getStationDepartures: GetStationDepartures,
  conversations: ConversationStore,
  isDebounced: (key: string) => boolean,
): Promise<void> {
  const t = getT(ctx.lang);
  const chatId = ctx.chat?.id ?? 0;
  const messageId = ctx.callbackQuery?.message?.message_id;
  if (refresh && isDebounced(`${chatId}:${messageId}`)) {
    await ctx.answerCallbackQuery();
    return;
  }
  if (!refresh) conversations.clear(chatId);
  try {
    const board = await getStationDepartures.execute(stationId, new Date(), {
      ...usageContext(ctx),
      mode: refresh ? "refresh" : "open",
    });
    await ctx.answerCallbackQuery();
    await editIgnoringNotModified(() =>
      ctx.editMessageText(stationBoardText(t, board, refresh ? new Date() : undefined), {
        parse_mode: "HTML",
        reply_markup: stationBoardKeyboard(t, stationId),
      }),
    );
  } catch (err) {
    logger.error({ userId: ctx.userId, err }, "Station board callback — error");
    await ctx.answerCallbackQuery({ text: t("errUnknown") }).catch(() => undefined);
  }
}
