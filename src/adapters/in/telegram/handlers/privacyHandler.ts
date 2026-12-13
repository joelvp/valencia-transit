import { getT } from "@/adapters/in/telegram/i18n";
import { getLang } from "@/adapters/in/telegram/languageStore";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";

export function privacyHandler(contactEmail: string) {
  return async (ctx: ExtendedContext): Promise<void> => {
    const chatId = ctx.chat?.id ?? 0;
    const t = getT(getLang(chatId));
    const notice = t("privacyText", { email: contactEmail });
    // The internal UUID lets a deletion request by email be matched to this user.
    const text = ctx.userId ? `${notice}\n\n${t("privacyCode", { code: ctx.userId })}` : notice;
    await ctx.reply(text, { parse_mode: "HTML" });
  };
}
