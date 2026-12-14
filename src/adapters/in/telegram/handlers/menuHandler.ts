import { InlineKeyboard } from "grammy";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { EventBus } from "@/core/application/event/EventBus";
import type { ListLines } from "@/core/application/query/ListLines";
import { getT } from "@/adapters/in/telegram/i18n";
import { menuActionOf } from "@/adapters/in/telegram/mainMenu";
import { clearConversationState } from "@/adapters/in/telegram/conversationStore";
import type { LiveRetryScheduler } from "@/adapters/in/telegram/LiveRetryScheduler";
import { favoritesHandler, type FavoritesSupport } from "./favoriteHandler";
import { lineHandler } from "./lineHandler";
import { helpHandler } from "./helpHandler";
import { languageHandler } from "./languageHandler";
import { privacyHandler } from "./privacyHandler";
import { startSearchFlow } from "./searchPrompt";

export interface MenuDeps {
  scheduler: LiveRetryScheduler;
  favorites: FavoritesSupport;
  listLines: ListLines;
  eventBus: EventBus;
  contactEmail: string;
}

async function settingsScreen(ctx: ExtendedContext): Promise<void> {
  const t = getT(ctx.lang);
  await ctx.reply(t("settingsTitle"), {
    parse_mode: "HTML",
    reply_markup: new InlineKeyboard()
      .text(t("settingsLanguage"), "set|lang")
      .text(t("settingsPrivacy"), "set|privacy")
      .text(t("settingsHelp"), "set|help"),
  });
}

/** Reply-keyboard button press: cancels any search in progress, then opens the screen. */
export function menuHandler(deps: MenuDeps) {
  const favorites = favoritesHandler(deps.favorites);
  const lines = lineHandler(deps.listLines);
  return async (ctx: ExtendedContext): Promise<void> => {
    const chatId = ctx.chat?.id ?? 0;
    clearConversationState(chatId);
    deps.scheduler.cancel(chatId);
    switch (menuActionOf(ctx.message?.text)) {
      case "search":
        return startSearchFlow(ctx, deps.favorites);
      case "favorites":
        return favorites(ctx);
      case "lines":
        return lines(ctx);
      case "settings":
        return settingsScreen(ctx);
    }
  };
}

/** Callback data: set|lang, set|privacy or set|help, from the settings screen. */
export function settingsCallbackHandler(eventBus: EventBus, contactEmail: string) {
  const screens: Record<string, (ctx: ExtendedContext) => Promise<void>> = {
    lang: languageHandler(),
    privacy: privacyHandler(contactEmail, eventBus),
    help: helpHandler(eventBus),
  };
  return async (ctx: ExtendedContext): Promise<void> => {
    const screen = screens[ctx.callbackQuery?.data?.split("|")[1] ?? ""];
    if (!screen) {
      await ctx.answerCallbackQuery({ text: getT(ctx.lang)("errInvalidData") });
      return;
    }
    await ctx.answerCallbackQuery();
    await screen(ctx);
  };
}
