import { InlineKeyboard } from "grammy";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import { UserId } from "@/core/domain/user/UserId";
import { getT } from "@/adapters/in/telegram/i18n";
import {
  clearConversationState,
  setConversationState,
} from "@/adapters/in/telegram/conversationStore";
import { logger } from "@/config/logger";
import { editIgnoringNotModified } from "./departureMessage";
import {
  LIST_EDIT_CALLBACK,
  editList,
  journeyLabel,
  listRemoveCallbackData,
  renderFavorites,
  routeLabel,
  type FavoritesSupport,
} from "./favoriteHandler";
import { CANCEL_CALLBACK } from "./searchPrompt";

export const moveUpCallbackData = (o: string, d: string): string => `fvu|${o}|${d}`;
export const renameCallbackData = (o: string, d: string): string => `fvn|${o}|${d}`;

const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Parses `<prefix>|<originId>|<destId>`. */
function parseIds(data: string): { originId: string; destinationId: string } | null {
  const [, originId, destinationId, ...rest] = data.split("|");
  if (!originId || !destinationId || rest.length > 0) return null;
  return { originId, destinationId };
}

/** Callback data: fve|<o>|<d> (submenu), fvu|<o>|<d> (move up), fvn|<o>|<d> (rename prompt). */
export async function handleFavoriteEditCallback(
  ctx: ExtendedContext,
  data: string,
  favorites: FavoritesSupport,
): Promise<void> {
  const t = getT(ctx.lang);
  const ids = parseIds(data);
  if (!ids) {
    await ctx.answerCallbackQuery({ text: t("errInvalidData") });
    return;
  }
  const { originId, destinationId } = ids;
  const userId = new UserId(ctx.userId);
  try {
    await ctx.answerCallbackQuery();
    if (data.startsWith("fvu|")) {
      await favorites.moveUp.execute(userId, originId, destinationId);
      await editList(ctx, t, await favorites.list.execute(userId), true);
    } else if (data.startsWith("fvn|")) {
      setConversationState(ctx.chat?.id ?? 0, {
        step: "awaiting_favorite_name",
        originId,
        destinationId,
      });
      await editIgnoringNotModified(() =>
        ctx.editMessageText(t("askFavoriteName"), {
          reply_markup: new InlineKeyboard().text(t("cancelButton"), CANCEL_CALLBACK),
        }),
      );
    } else {
      await showSubmenu(ctx, favorites, originId, destinationId);
    }
  } catch (err) {
    logger.error({ userId: ctx.userId, err }, "Favourite edit — error");
  }
}

async function showSubmenu(
  ctx: ExtendedContext,
  favorites: FavoritesSupport,
  originId: string,
  destinationId: string,
): Promise<void> {
  const t = getT(ctx.lang);
  const saved = await favorites.list.execute(new UserId(ctx.userId));
  const index = saved.favorites.findIndex(
    (j) => j.originId === originId && j.destinationId === destinationId,
  );
  const journey = saved.favorites[index];
  if (!journey) {
    await editList(ctx, t, saved, true);
    return;
  }
  const keyboard = new InlineKeyboard()
    .text(t("renameButton"), renameCallbackData(originId, destinationId))
    .row();
  if (index > 0)
    keyboard.text(t("moveUpButton"), moveUpCallbackData(originId, destinationId)).row();
  keyboard
    .text(t("removeFavoriteButton"), listRemoveCallbackData(originId, destinationId))
    .row()
    .text(t("backButton"), LIST_EDIT_CALLBACK);
  const text = `✏️ <b>${escapeHtml(journeyLabel(journey))}</b>\n${routeLabel(journey)}`;
  await editIgnoringNotModified(() =>
    ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: keyboard }),
  );
}

/** Next text message after "Rename": saves it as the favourite's name. */
export async function handleFavoriteNameInput(
  ctx: ExtendedContext,
  favorites: FavoritesSupport,
  originId: string,
  destinationId: string,
  text: string,
): Promise<void> {
  const t = getT(ctx.lang);
  const chatId = ctx.chat?.id ?? 0;
  const userId = new UserId(ctx.userId);
  try {
    const { status } = await favorites.rename.execute(userId, originId, destinationId, text);
    if (status === "invalid_name") {
      await ctx.reply(t("favoriteNameInvalid"), {
        reply_markup: new InlineKeyboard().text(t("cancelButton"), CANCEL_CALLBACK),
      });
      return;
    }
    clearConversationState(chatId);
    if (status === "not_saved") {
      await ctx.reply(t("errInvalidData"));
      return;
    }
    await ctx.reply(t("favoriteRenamed"));
    const view = renderFavorites(t, await favorites.list.execute(userId));
    await ctx.reply(view.text, { parse_mode: "HTML", reply_markup: view.reply_markup });
  } catch (err) {
    clearConversationState(chatId);
    logger.error({ userId: ctx.userId, err }, "Favourite rename — error");
    await ctx.reply(t("errUnknown"));
  }
}
