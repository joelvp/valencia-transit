import { usageContext } from "@/adapters/in/telegram/usageContext";
import type { ListLines } from "@/core/application/query/ListLines";
import { getT } from "@/adapters/in/telegram/i18n";
import { lineNumberToEmoji } from "@/adapters/in/telegram/lineEmoji";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";

export function lineHandler(listLines: ListLines) {
  return async (ctx: ExtendedContext): Promise<void> => {
    const t = getT(ctx.lang);

    const results = await listLines.execute(usageContext(ctx));

    const buttons = results.map(({ line, terminalFrom, terminalTo }) => {
      const colorEmoji = lineNumberToEmoji(line.id.value);
      const label = `${colorEmoji} L${line.id.value}: ${terminalFrom} → ${terminalTo}`;
      return [{ text: label, callback_data: `li|${line.id.value}` }];
    });

    await ctx.reply(t("linesTitle"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: buttons },
    });
  };
}
