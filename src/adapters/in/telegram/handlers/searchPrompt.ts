import { InlineKeyboard } from "grammy";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { JourneyView } from "@/core/application/query/ListSavedJourneys";
import { UserId } from "@/core/domain/user/UserId";
import { getT } from "@/adapters/in/telegram/i18n";
import { mainKeyboard } from "@/adapters/in/telegram/mainMenu";
import {
  clearConversationState,
  setConversationState,
} from "@/adapters/in/telegram/conversationStore";
import { logger } from "@/config/logger";
import { goCallbackData, type FavoritesSupport } from "./favoriteHandler";

export const CANCEL_CALLBACK = "cx";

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
): Promise<void> {
  const t = getT(ctx.lang);
  const chatId = ctx.chat?.id ?? 0;
  clearConversationState(chatId);
  setConversationState(chatId, { step: "awaiting_origin" });

  const saved = await savedJourneys(ctx, favorites);
  const button = (icon: string, j: JourneyView) =>
    InlineKeyboard.text(
      `${icon} ${j.originName} → ${j.destinationName}`,
      goCallbackData(j.originId, j.destinationId),
    );
  const rows = [
    ...saved.favorites.map((j) => [button("⭐", j)]),
    ...saved.recents.map((j) => [button("🕘", j)]),
    [InlineKeyboard.text(t("cancelButton"), CANCEL_CALLBACK)],
  ];
  const hasSaved = rows.length > 1;
  await ctx.reply(t(hasSaved ? "askOriginPick" : "askOrigin"), {
    reply_markup: new InlineKeyboard(rows),
  });
}

/** `cx` callback: drops the pending search and hands the main keyboard back. */
export async function handleCancelCallback(ctx: ExtendedContext): Promise<void> {
  const t = getT(ctx.lang);
  clearConversationState(ctx.chat?.id ?? 0);
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(t("cancelledSearch"));
  await ctx.reply(t("menuHint"), { reply_markup: mainKeyboard(ctx.lang) });
}
