import type { Context } from "grammy";
import type { ChangeUserLanguage } from "@/core/application/command/ChangeUserLanguage";
import type { Lang } from "@/adapters/in/telegram/i18n";
import { getT } from "@/adapters/in/telegram/i18n";
import { setLang, getLang } from "@/adapters/in/telegram/languageStore";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import { UserId } from "@/core/domain/user/UserId";
import { Language } from "@/core/domain/user/Language";
import { logger } from "@/config/logger";

export function languageHandler() {
  return async (ctx: Context): Promise<void> => {
    const chatId = ctx.chat?.id ?? 0;
    const t = getT(getLang(chatId));
    await ctx.reply(t("langPickerText"), {
      reply_markup: {
        inline_keyboard: [
          [
            { text: "🇪🇸 Castellano", callback_data: "lang|es" },
            { text: "🍊 Valencià", callback_data: "lang|val" },
            { text: "🇬🇧 English", callback_data: "lang|en" },
          ],
        ],
      },
    });
  };
}

export async function handleLanguageCallback(
  ctx: Context,
  lang: Lang,
  setCommandsForChat: (chatId: number, lang: Lang) => Promise<void>,
  changeUserLanguage: ChangeUserLanguage,
): Promise<void> {
  const chatId = ctx.chat?.id ?? 0;
  setLang(chatId, lang);
  const t = getT(lang);
  await ctx.answerCallbackQuery();
  await Promise.all([ctx.editMessageText(t("langChanged")), setCommandsForChat(chatId, lang)]);

  const result = await changeUserLanguage.execute(
    new UserId((ctx as ExtendedContext).userId),
    new Language(lang),
    (ctx as ExtendedContext).requestId,
  );
  if (result.status === "user-not-found") {
    logger.warn({ userId: (ctx as ExtendedContext).userId }, "Language change — user not found");
  }
}
