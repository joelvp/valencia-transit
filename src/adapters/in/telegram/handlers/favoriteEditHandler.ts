import { InlineKeyboard } from "grammy";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import { UserId } from "@/core/domain/user/UserId";
import { getT } from "@/adapters/in/telegram/i18n";
import type { ConversationStore } from "@/adapters/in/telegram/conversation/ConversationStore";
import { encodeCallback, type ActionOf } from "@/adapters/in/telegram/callbackData";
import { logger } from "@/config/logger";
import { editIgnoringNotModified } from "./departureMessage";
import {
  editList,
  journeyLabel,
  loadFavorites,
  renderFavorites,
  routeLabel,
  type FavoritesSupport,
} from "./favoriteHandler";
import { cancelButton } from "./searchPrompt";

const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Edit submenu, move up and rename prompt of one favourite. */
export async function handleFavoriteEditCallback(
  ctx: ExtendedContext,
  action: ActionOf<"favorite_edit" | "favorite_move_up" | "favorite_rename">,
  favorites: FavoritesSupport,
  conversations: ConversationStore,
): Promise<void> {
  const t = getT(ctx.lang);
  const { originId, destinationId } = action;
  const userId = new UserId(ctx.userId);
  try {
    await ctx.answerCallbackQuery();
    if (action.type === "favorite_move_up") {
      await favorites.moveUp.execute(userId, originId, destinationId);
      await editList(ctx, t, await loadFavorites(favorites, userId), true);
    } else if (action.type === "favorite_rename") {
      conversations.set(ctx.chat?.id ?? 0, {
        step: "awaiting_favorite_name",
        originId,
        destinationId,
      });
      await editIgnoringNotModified(() =>
        ctx.editMessageText(t("askFavoriteName"), {
          reply_markup: cancelButton(t),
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
  const saved = await loadFavorites(favorites, new UserId(ctx.userId));
  const index = saved.favorites.findIndex(
    (j) => j.originId === originId && j.destinationId === destinationId,
  );
  const journey = saved.favorites[index];
  if (!journey) {
    await editList(ctx, t, saved, true);
    return;
  }
  const keyboard = new InlineKeyboard()
    .text(t("renameButton"), encodeCallback({ type: "favorite_rename", originId, destinationId }))
    .row();
  if (index > 0) {
    keyboard
      .text(
        t("moveUpButton"),
        encodeCallback({ type: "favorite_move_up", originId, destinationId }),
      )
      .row();
  }
  keyboard
    .text(
      t("removeFavoriteButton"),
      encodeCallback({ type: "list_remove", originId, destinationId }),
    )
    .row()
    .text(t("backButton"), encodeCallback({ type: "list_edit" }));
  const text = `✏️ <b>${escapeHtml(journeyLabel(journey))}</b>\n${routeLabel(journey)}`;
  await editIgnoringNotModified(() =>
    ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: keyboard }),
  );
}

/** Next text message after "Rename": saves it as the favourite's name. */
export async function handleFavoriteNameInput(
  ctx: ExtendedContext,
  favorites: FavoritesSupport,
  conversations: ConversationStore,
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
        reply_markup: cancelButton(t),
      });
      return;
    }
    conversations.clear(chatId);
    if (status === "not_saved") {
      await ctx.reply(t("errInvalidData"));
      return;
    }
    await ctx.reply(t("favoriteRenamed"));
    const view = renderFavorites(t, await loadFavorites(favorites, userId));
    await ctx.reply(view.text, { parse_mode: "HTML", reply_markup: view.reply_markup });
  } catch (err) {
    conversations.clear(chatId);
    logger.error({ userId: ctx.userId, err }, "Favourite rename — error");
    await ctx.reply(t("errUnknown"));
  }
}
