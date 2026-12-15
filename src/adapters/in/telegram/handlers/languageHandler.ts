import type { ChangeUserLanguage } from "@/core/application/command/ChangeUserLanguage";
import type { Lang } from "@/adapters/in/telegram/i18n";
import { getT } from "@/adapters/in/telegram/i18n";
import { mainKeyboard } from "@/adapters/in/telegram/mainMenu";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import { UserId } from "@/core/domain/user/UserId";
import { Language } from "@/core/domain/user/Language";
import { encodeCallback } from "@/adapters/in/telegram/callbackData";
import { logger } from "@/config/logger";

export function languageHandler() {
  return async (ctx: ExtendedContext): Promise<void> => {
    const t = getT(ctx.lang);
    await ctx.reply(t("langPickerText"), {
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "🇪🇸 Castellano",
              callback_data: encodeCallback({ type: "language", lang: "es" }),
            },
            {
              text: "🍊 Valencià",
              callback_data: encodeCallback({ type: "language", lang: "val" }),
            },
            { text: "🇬🇧 English", callback_data: encodeCallback({ type: "language", lang: "en" }) },
          ],
        ],
      },
    });
  };
}

export async function handleLanguageCallback(
  ctx: ExtendedContext,
  lang: Lang,
  setCommandsForChat: (chatId: number, lang: Lang) => Promise<void>,
  changeUserLanguage: ChangeUserLanguage,
): Promise<void> {
  const chatId = ctx.chat?.id ?? 0;
  const result = await changeUserLanguage.execute(
    new UserId(ctx.userId),
    new Language(lang),
    ctx.requestId,
  );
  await ctx.answerCallbackQuery();
  if (result.status === "user-not-found") {
    logger.warn({ userId: ctx.userId }, "Language change — user not found");
    await ctx.editMessageText(getT(ctx.lang)("errUnknown"));
    return;
  }

  ctx.lang = lang;
  await Promise.all([
    ctx.editMessageText(getT(lang)("langChanged")),
    setCommandsForChat(chatId, lang),
  ]);
  // An edited inline message can't carry a reply keyboard, so the new labels need a new message.
  await ctx.reply(getT(lang)("menuHint"), { reply_markup: mainKeyboard(lang) });
}
