import { InlineKeyboard } from "grammy";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { EventBus } from "@/core/application/event/EventBus";
import type { ListLines } from "@/core/application/query/ListLines";
import { getT } from "@/adapters/in/telegram/i18n";
import { menuActionOf } from "@/adapters/in/telegram/mainMenu";
import type { ConversationStore } from "@/adapters/in/telegram/conversation/ConversationStore";
import { encodeCallback, type ActionOf } from "@/adapters/in/telegram/callbackData";
import type { LiveRetryScheduler } from "@/adapters/in/telegram/LiveRetryScheduler";
import { favoritesHandler, type FavoritesSupport } from "./favoriteHandler";
import { lineHandler } from "./lineHandler";
import { helpHandler } from "./helpHandler";
import { languageHandler } from "./languageHandler";
import { privacyHandler } from "./privacyHandler";
import { startSearchFlow } from "./searchPrompt";
import { startStationFlow } from "./stationBoardHandler";

export interface MenuDeps {
  scheduler: LiveRetryScheduler;
  favorites: FavoritesSupport;
  listLines: ListLines;
  eventBus: EventBus;
  contactEmail: string;
  conversations: ConversationStore;
}

async function settingsScreen(ctx: ExtendedContext): Promise<void> {
  const t = getT(ctx.lang);
  await ctx.reply(t("settingsTitle"), {
    parse_mode: "HTML",
    reply_markup: new InlineKeyboard()
      .text(t("settingsLanguage"), encodeCallback({ type: "settings", screen: "lang" }))
      .text(t("settingsPrivacy"), encodeCallback({ type: "settings", screen: "privacy" }))
      .text(t("settingsHelp"), encodeCallback({ type: "settings", screen: "help" })),
  });
}

/** Reply-keyboard button press: cancels any search in progress, then opens the screen. */
export function menuHandler(deps: MenuDeps) {
  const favorites = favoritesHandler(deps.favorites);
  const lines = lineHandler(deps.listLines);
  return async (ctx: ExtendedContext): Promise<void> => {
    const chatId = ctx.chat?.id ?? 0;
    deps.conversations.clear(chatId);
    deps.scheduler.cancel(chatId);
    switch (menuActionOf(ctx.message?.text)) {
      case "station":
        return startStationFlow(ctx, deps.favorites.stations, deps.conversations);
      case "search":
        return startSearchFlow(ctx, deps.favorites, deps.conversations);
      case "favorites":
        return favorites(ctx);
      case "lines":
        return lines(ctx);
      case "settings":
        return settingsScreen(ctx);
    }
  };
}

/** Buttons of the settings screen. */
export function settingsCallbackHandler(eventBus: EventBus, contactEmail: string) {
  const screens: Record<ActionOf<"settings">["screen"], (ctx: ExtendedContext) => Promise<void>> = {
    lang: languageHandler(),
    privacy: privacyHandler(contactEmail, eventBus),
    help: helpHandler(eventBus),
  };
  return async (ctx: ExtendedContext, { screen }: ActionOf<"settings">): Promise<void> => {
    await ctx.answerCallbackQuery();
    await screens[screen](ctx);
  };
}
