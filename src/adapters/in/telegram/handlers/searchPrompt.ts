import { InlineKeyboard } from "grammy";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { JourneyView } from "@/core/application/query/ListSavedJourneys";
import { UserId } from "@/core/domain/user/UserId";
import { getT } from "@/adapters/in/telegram/i18n";
import { mainKeyboard } from "@/adapters/in/telegram/mainMenu";
import type { ConversationStore } from "@/adapters/in/telegram/conversation/ConversationStore";
import { encodeCallback } from "@/adapters/in/telegram/callbackData";
import { logger } from "@/config/logger";
import { journeyLabel, type FavoritesSupport } from "./favoriteHandler";

/** One-button keyboard that drops the pending search. */
export const cancelButton = (t: ReturnType<typeof getT>): InlineKeyboard =>
  new InlineKeyboard().text(t("cancelButton"), encodeCallback({ type: "cancel" }));

async function savedJourneys(ctx: ExtendedContext, favorites: FavoritesSupport) {
  try {
    return await favorites.list.execute(new UserId(ctx.userId));
  } catch (err) {
    logger.warn({ userId: ctx.userId, err }, "Could not list saved journeys for the search prompt");
    return { favorites: [], recents: [] };
  }
}

/** Starts the "origin → destination" flow, offering favourites and recents as one-tap buttons. */
export async function startSearchFlow(
  ctx: ExtendedContext,
  favorites: FavoritesSupport,
  conversations: ConversationStore,
): Promise<void> {
  const t = getT(ctx.lang);
  const chatId = ctx.chat?.id ?? 0;
  conversations.set(chatId, { step: "awaiting_origin" });

  const saved = await savedJourneys(ctx, favorites);
  const button = (icon: string, j: JourneyView) =>
    InlineKeyboard.text(
      `${icon} ${journeyLabel(j)}`,
      encodeCallback({ type: "go", originId: j.originId, destinationId: j.destinationId }),
    );
  const rows = [
    ...saved.favorites.map((j) => [button("⭐", j)]),
    ...saved.recents.map((j) => [button("🕘", j)]),
    [InlineKeyboard.text(t("cancelButton"), encodeCallback({ type: "cancel" }))],
  ];
  const hasSaved = rows.length > 1;
  await ctx.reply(t(hasSaved ? "askOriginPick" : "askOrigin"), {
    reply_markup: new InlineKeyboard(rows),
  });
}

/** Cancel button: drops the pending search and hands the main keyboard back. */
export async function handleCancelCallback(
  ctx: ExtendedContext,
  conversations: ConversationStore,
): Promise<void> {
  const t = getT(ctx.lang);
  conversations.clear(ctx.chat?.id ?? 0);
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(t("cancelledSearch"));
  await ctx.reply(t("menuHint"), { reply_markup: mainKeyboard(ctx.lang) });
}
