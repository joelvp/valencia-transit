import type { EventBus } from "@/core/domain/event/EventBus";
import { HelpRequested } from "@/core/domain/event/HelpRequested";
import { getT } from "@/adapters/in/telegram/i18n";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";

export function helpHandler(eventBus: EventBus) {
  return async (ctx: ExtendedContext): Promise<void> => {
    const t = getT(ctx.lang);
    await ctx.reply(t("helpText"), { parse_mode: "HTML" });

    void eventBus.publish(new HelpRequested(ctx.userId, ctx.requestId));
  };
}
