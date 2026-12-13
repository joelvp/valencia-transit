import { getT } from "@/adapters/in/telegram/i18n";
import { getLang } from "@/adapters/in/telegram/languageStore";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";

export function privacyHandler(contactEmail: string) {
  return async (ctx: ExtendedContext): Promise<void> => {
    const chatId = ctx.chat?.id ?? 0;
    const t = getT(getLang(chatId));
    await ctx.reply(t("privacyText", { email: contactEmail }), { parse_mode: "HTML" });
  };
}
