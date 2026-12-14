import { usageContext } from "@/adapters/in/telegram/usageContext";
import type { EventBus } from "@/core/application/event/EventBus";
import { HelpRequested } from "@/core/application/analytics/HelpRequested";
import { mainKeyboard } from "@/adapters/in/telegram/mainMenu";
import { logger } from "@/config/logger";
import { getT, type Lang } from "@/adapters/in/telegram/i18n";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";

export function helpHandler(eventBus: EventBus) {
  return async (ctx: ExtendedContext): Promise<void> => {
    const t = getT(ctx.lang);
    await ctx.reply(t("helpText"), { parse_mode: "HTML", reply_markup: mainKeyboard(ctx.lang) });

    void eventBus.publish(new HelpRequested(usageContext(ctx)));
  };
}

/** `/start`: the help text plus the main keyboard; also refreshes the chat's command menu. */
export function startHandler(
  eventBus: EventBus,
  setCommandsForChat: (chatId: number, lang: Lang) => Promise<void>,
) {
  const help = helpHandler(eventBus);
  return async (ctx: ExtendedContext): Promise<void> => {
    await help(ctx);
    // Replaces chat menus set before the buttons existed; a failure must not break /start.
    await setCommandsForChat(ctx.chat?.id ?? 0, ctx.lang).catch((err: unknown) => {
      logger.warn({ err }, "Could not refresh the chat command menu");
    });
  };
}
