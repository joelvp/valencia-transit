import { usageContext } from "@/adapters/in/telegram/usageContext";
import type { EventBus } from "@/core/application/event/EventBus";
import { PrivacyViewed } from "@/core/application/analytics/PrivacyViewed";
import { getT } from "@/adapters/in/telegram/i18n";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";

export function privacyHandler(contactEmail: string, eventBus: EventBus) {
  return async (ctx: ExtendedContext): Promise<void> => {
    const t = getT(ctx.lang);
    const notice = t("privacyText", { email: contactEmail });
    // The internal UUID lets a deletion request by email be matched to this user.
    const text = `${notice}\n\n${t("privacyCode", { code: ctx.userId })}`;
    await ctx.reply(text, { parse_mode: "HTML" });

    void eventBus.publish(new PrivacyViewed(usageContext(ctx)));
  };
}
