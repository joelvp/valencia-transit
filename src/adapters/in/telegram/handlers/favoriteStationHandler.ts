import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { AddFavoriteStation } from "@/core/application/command/AddFavoriteStation";
import type { RemoveFavoriteStation } from "@/core/application/command/RemoveFavoriteStation";
import type { IsFavoriteStation } from "@/core/application/query/IsFavoriteStation";
import type { ListFavoriteStations } from "@/core/application/query/ListFavoriteStations";
import { UserId } from "@/core/domain/user/UserId";
import type { ActionOf } from "@/adapters/in/telegram/callbackData";
import { getT } from "@/adapters/in/telegram/i18n";
import { logger } from "@/config/logger";
import { editIgnoringNotModified } from "./departureMessage";
import { editList, loadFavorites, type FavoritesSupport } from "./favoriteHandler";
import { stationBoardKeyboard } from "./stationBoardMessage";

export interface FavoriteStationsSupport {
  add: AddFavoriteStation;
  remove: RemoveFavoriteStation;
  isFavorite: IsFavoriteStation;
  list: ListFavoriteStations;
}

/** Save or remove button on a station board. */
export async function handleStationFavoriteCallback(
  ctx: ExtendedContext,
  { type, stationId }: ActionOf<"station_save" | "station_unsave">,
  favorites: FavoriteStationsSupport,
): Promise<void> {
  const t = getT(ctx.lang);
  const saving = type === "station_save";
  const userId = new UserId(ctx.userId);
  try {
    if (saving) {
      const { status } = await favorites.add.execute(userId, stationId);
      if (status === "limit_reached") {
        await ctx.answerCallbackQuery({ text: t("favoriteStationLimit"), show_alert: true });
        return;
      }
      if (status === "station_not_found") {
        await ctx.answerCallbackQuery({ text: t("errInvalidData") });
        return;
      }
    } else {
      await favorites.remove.execute(userId, stationId);
    }
    await ctx.answerCallbackQuery({ text: t(saving ? "favoriteSaved" : "favoriteRemoved") });
    await editIgnoringNotModified(() =>
      ctx.editMessageReplyMarkup({ reply_markup: stationBoardKeyboard(t, stationId, saving) }),
    );
  } catch (err) {
    logger.error({ userId: ctx.userId, err }, "Favourite station toggle — error");
    await ctx.answerCallbackQuery({ text: t("errUnknown") }).catch(() => undefined);
  }
}

/** Station row of the favourites list in edit mode: removes it and shows the list again. */
export async function handleStationListRemove(
  ctx: ExtendedContext,
  { stationId }: ActionOf<"station_list_remove">,
  favorites: FavoritesSupport,
): Promise<void> {
  const t = getT(ctx.lang);
  const userId = new UserId(ctx.userId);
  try {
    await favorites.stations.remove.execute(userId, stationId);
    await ctx.answerCallbackQuery({ text: t("favoriteRemoved") });
    await editList(ctx, t, await loadFavorites(favorites, userId), true);
  } catch (err) {
    logger.error({ userId: ctx.userId, err }, "Favourite station list remove — error");
    await ctx.answerCallbackQuery({ text: t("errUnknown") }).catch(() => undefined);
  }
}
