import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { GetNextDepartures } from "@/core/application/query/GetNextDepartures";
import type { GetLineStations } from "@/core/application/query/GetLineStations";
import type { GetStationDepartures } from "@/core/application/query/GetStationDepartures";
import type { EventBus } from "@/core/application/event/EventBus";
import type { ChangeUserLanguage } from "@/core/application/command/ChangeUserLanguage";
import { assertNever, decodeCallback } from "@/adapters/in/telegram/callbackData";
import type { ConversationStore } from "@/adapters/in/telegram/conversation/ConversationStore";
import { getT, type Lang } from "@/adapters/in/telegram/i18n";
import { logger } from "@/config/logger";
import {
  createRefreshDebounce,
  handleRefreshCallback,
  type RefreshSupport,
} from "./refreshHandler";
import {
  deliveryDeps,
  handleFavoriteCallback,
  handleGoCallback,
  handleListCallback,
  type FavoritesSupport,
} from "./favoriteHandler";
import { handleFavoriteEditCallback } from "./favoriteEditHandler";
import { handleLanguageCallback } from "./languageHandler";
import { handleLineStationsCallback, handleLocationCallback } from "./lineStationsHandler";
import { settingsCallbackHandler } from "./menuHandler";
import { handleStationBoardCallback, handleStationGoCallback } from "./stationBoardHandler";
import { handleStationFavoriteCallback, handleStationListRemove } from "./favoriteStationHandler";
import { handleCancelCallback } from "./searchPrompt";
import {
  handlePickCallback,
  handleWizardDestinationCallback,
  handleWizardOriginCallback,
} from "./searchCallbackHandler";

export interface CallbackDeps {
  getNextDepartures: GetNextDepartures;
  getLineStations: GetLineStations;
  getStationDepartures: GetStationDepartures;
  eventBus: EventBus;
  changeUserLanguage: ChangeUserLanguage;
  setCommandsForChat: (chatId: number, lang: Lang) => Promise<void>;
  refresh: RefreshSupport;
  favorites: FavoritesSupport;
  conversations: ConversationStore;
  contactEmail: string;
}

/** Decodes the button data and hands the action to its handler. */
export function callbackHandler(deps: CallbackDeps) {
  const delivery = deliveryDeps(deps.getNextDepartures, deps.refresh.scheduler, deps.favorites);
  const isDebounced = createRefreshDebounce();
  const settings = settingsCallbackHandler(deps.eventBus, deps.contactEmail);
  return async (ctx: ExtendedContext): Promise<void> => {
    const data = ctx.callbackQuery?.data;
    if (!data) return;

    const action = decodeCallback(data);
    if (!action) {
      await ctx.answerCallbackQuery({ text: getT(ctx.lang)("errInvalidData") });
      return;
    }
    logger.info({ userId: ctx.userId, callback: action.type }, "Callback received");

    switch (action.type) {
      case "refresh":
        return handleRefreshCallback(ctx, action, delivery, isDebounced);
      case "favorite_save":
      case "favorite_remove":
        return handleFavoriteCallback(ctx, action, deps.favorites);
      case "favorite_edit":
      case "favorite_move_up":
      case "favorite_rename":
        return handleFavoriteEditCallback(ctx, action, deps.favorites, deps.conversations);
      case "list_edit":
      case "list_done":
      case "list_remove":
        return handleListCallback(ctx, action, deps.favorites);
      case "go":
      case "return":
        return handleGoCallback(ctx, action, delivery, deps.conversations);
      case "language":
        return handleLanguageCallback(
          ctx,
          action.lang,
          deps.setCommandsForChat,
          deps.changeUserLanguage,
        );
      case "line_stations":
        return handleLineStationsCallback(ctx, action, deps.getLineStations);
      case "location":
        return handleLocationCallback(ctx, action, deps.eventBus);
      case "wizard_origin":
        return handleWizardOriginCallback(ctx, action, deps.conversations);
      case "wizard_destination":
        return handleWizardDestinationCallback(ctx, action, delivery, deps.conversations);
      case "pick_origin":
      case "pick_destination":
        return handlePickCallback(ctx, action, delivery);
      case "station_board":
        return handleStationBoardCallback(
          ctx,
          action,
          deps.getStationDepartures,
          deps.conversations,
          deps.favorites.stations,
          isDebounced,
        );
      case "station_go":
        return handleStationGoCallback(
          ctx,
          action,
          deps.getStationDepartures,
          deps.conversations,
          deps.favorites.stations,
        );
      case "station_save":
      case "station_unsave":
        return handleStationFavoriteCallback(ctx, action, deps.favorites.stations);
      case "station_list_remove":
        return handleStationListRemove(ctx, action, deps.favorites);
      case "settings":
        return settings(ctx, action);
      case "cancel":
        return handleCancelCallback(ctx, deps.conversations);
      default:
        return assertNever(action);
    }
  };
}
