import { InlineKeyboard } from "grammy";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { AddFavoriteJourney } from "@/core/application/command/AddFavoriteJourney";
import type { RemoveFavoriteJourney } from "@/core/application/command/RemoveFavoriteJourney";
import type { RecordJourneySearch } from "@/core/application/command/RecordJourneySearch";
import type { RenameFavoriteJourney } from "@/core/application/command/RenameFavoriteJourney";
import type { MoveFavoriteJourneyUp } from "@/core/application/command/MoveFavoriteJourneyUp";
import type { IsFavoriteJourney } from "@/core/application/query/IsFavoriteJourney";
import type { GetNextDepartures } from "@/core/application/query/GetNextDepartures";
import type { LiveRetryScheduler } from "@/adapters/in/telegram/LiveRetryScheduler";
import type {
  JourneyView,
  ListSavedJourneys,
  ListSavedJourneysResult,
} from "@/core/application/query/ListSavedJourneys";
import type { StationView } from "@/core/application/query/StationView";
import { UserId } from "@/core/domain/user/UserId";
import { getT } from "@/adapters/in/telegram/i18n";
import type { ConversationStore } from "@/adapters/in/telegram/conversation/ConversationStore";
import { encodeCallback, type ActionOf } from "@/adapters/in/telegram/callbackData";
import { usageContext } from "@/adapters/in/telegram/usageContext";
import { logger } from "@/config/logger";
import { editIgnoringNotModified, resultKeyboard, type DeliveryDeps } from "./departureMessage";
import type { FavoriteStationsSupport } from "./favoriteStationHandler";
import { deliverOutcome, replyOutcome } from "./searchOutcome";

type Translate = ReturnType<typeof getT>;

export interface FavoritesSupport {
  add: AddFavoriteJourney;
  remove: RemoveFavoriteJourney;
  record: RecordJourneySearch;
  isFavorite: IsFavoriteJourney;
  rename: RenameFavoriteJourney;
  moveUp: MoveFavoriteJourneyUp;
  list: ListSavedJourneys;
  stations: FavoriteStationsSupport;
}

/** Everything the favourites list shows. */
export type SavedFavorites = ListSavedJourneysResult & { stations: StationView[] };

export async function loadFavorites(
  favorites: FavoritesSupport,
  userId: UserId,
): Promise<SavedFavorites> {
  const [journeys, stations] = await Promise.all([
    favorites.list.execute(userId),
    favorites.stations.list.execute(userId),
  ]);
  return { ...journeys, stations };
}

export function deliveryDeps(
  useCase: GetNextDepartures,
  scheduler: LiveRetryScheduler,
  favorites: FavoritesSupport,
): DeliveryDeps {
  return {
    useCase,
    scheduler,
    isFavorite: (userId, o, d) => favorites.isFavorite.execute(new UserId(userId), o, d),
    record: (userId, o, d) => favorites.record.execute(new UserId(userId), o, d),
  };
}

/** Save or remove button on a result message. */
export async function handleFavoriteCallback(
  ctx: ExtendedContext,
  { type, originId, destinationId }: ActionOf<"favorite_save" | "favorite_remove">,
  favorites: FavoritesSupport,
): Promise<void> {
  const t = getT(ctx.lang);
  const saving = type === "favorite_save";
  const userId = new UserId(ctx.userId);
  const traceId = usageContext(ctx).traceId;

  try {
    if (saving) {
      const { status } = await favorites.add.execute(userId, originId, destinationId, traceId);
      if (status === "limit_reached") {
        await ctx.answerCallbackQuery({ text: t("favoriteLimit"), show_alert: true });
        return;
      }
      if (status === "station_not_found" || status === "invalid_journey") {
        await ctx.answerCallbackQuery({ text: t("errInvalidData") });
        return;
      }
      await ctx.answerCallbackQuery({ text: t("favoriteSaved") });
    } else {
      await favorites.remove.execute(userId, originId, destinationId, traceId);
      await ctx.answerCallbackQuery({ text: t("favoriteRemoved") });
    }
    await editIgnoringNotModified(() =>
      ctx.editMessageReplyMarkup({
        reply_markup: resultKeyboard(t, originId, destinationId, saving),
      }),
    );
  } catch (err) {
    logger.error({ userId: ctx.userId, err }, "Favourite toggle — error");
    await ctx.answerCallbackQuery({ text: t("errUnknown") }).catch(() => undefined);
  }
}

export const routeLabel = (j: JourneyView): string => `${j.originName} → ${j.destinationName}`;
/** What a favourite shows on buttons: its name when it has one. */
export const journeyLabel = (j: JourneyView): string => j.name ?? routeLabel(j);

// Full-width rows: Telegram truncates button text when two buttons share a row.
export function renderFavorites(
  t: Translate,
  { favorites, recents, stations }: SavedFavorites,
  editing = false,
) {
  const goButton = (j: JourneyView) =>
    InlineKeyboard.text(
      journeyLabel(j),
      encodeCallback({ type: "go", originId: j.originId, destinationId: j.destinationId }),
    );
  const hasFavorites = favorites.length + stations.length > 0;
  if (hasFavorites && editing) {
    const rows = favorites.map((j) => [
      InlineKeyboard.text(
        `✏️ ${journeyLabel(j)}`,
        encodeCallback({
          type: "favorite_edit",
          originId: j.originId,
          destinationId: j.destinationId,
        }),
      ),
    ]);
    for (const s of stations) {
      const data = encodeCallback({ type: "station_list_remove", stationId: s.id });
      rows.push([InlineKeyboard.text(`✖️ ${s.name}`, data)]);
    }
    rows.push([
      InlineKeyboard.text(t("favoritesDoneButton"), encodeCallback({ type: "list_done" })),
    ]);
    return { text: t("favoritesEditTitle"), reply_markup: new InlineKeyboard(rows) };
  }
  if (hasFavorites) {
    const rows = favorites.map((j) => [goButton(j)]);
    for (const s of stations) {
      const data = encodeCallback({ type: "station_go", stationId: s.id });
      rows.push([InlineKeyboard.text(`🚉 ${s.name}`, data)]);
    }
    rows.push([
      InlineKeyboard.text(t("favoritesEditButton"), encodeCallback({ type: "list_edit" })),
    ]);
    return { text: t("favoritesTitle"), reply_markup: new InlineKeyboard(rows) };
  }
  const parts = [t("favoritesEmpty")];
  if (recents.length > 0) parts.push(t("recentsTitle"));
  return {
    text: parts.join("\n\n"),
    reply_markup: new InlineKeyboard(recents.map((j) => [goButton(j)])),
  };
}

/** Hidden `/favoritos` command: lists favourites (or a hint plus recents). */
export function favoritesHandler(favorites: FavoritesSupport) {
  return async (ctx: ExtendedContext): Promise<void> => {
    const t = getT(ctx.lang);
    const view = renderFavorites(t, await loadFavorites(favorites, new UserId(ctx.userId)));
    await ctx.reply(view.text, { parse_mode: "HTML", reply_markup: view.reply_markup });
  };
}

/** Buttons of the favourites list: edit mode on/off and remove. */
export async function handleListCallback(
  ctx: ExtendedContext,
  action: ActionOf<"list_edit" | "list_done" | "list_remove">,
  favorites: FavoritesSupport,
): Promise<void> {
  const t = getT(ctx.lang);
  if (action.type !== "list_remove") {
    await rerenderList(ctx, t, favorites, action.type === "list_edit");
    return;
  }
  const userId = new UserId(ctx.userId);
  try {
    await favorites.remove.execute(
      userId,
      action.originId,
      action.destinationId,
      usageContext(ctx).traceId,
    );
    await ctx.answerCallbackQuery({ text: t("favoriteRemoved") });
    await editList(ctx, t, await loadFavorites(favorites, userId), true);
  } catch (err) {
    logger.error({ userId: ctx.userId, err }, "Favourite list remove — error");
    await ctx.answerCallbackQuery({ text: t("errUnknown") }).catch(() => undefined);
  }
}

async function rerenderList(
  ctx: ExtendedContext,
  t: Translate,
  favorites: FavoritesSupport,
  editing: boolean,
): Promise<void> {
  try {
    await ctx.answerCallbackQuery();
    await editList(ctx, t, await loadFavorites(favorites, new UserId(ctx.userId)), editing);
  } catch (err) {
    logger.error({ userId: ctx.userId, err }, "Favourite list render — error");
  }
}

export async function editList(
  ctx: ExtendedContext,
  t: Translate,
  saved: SavedFavorites,
  editing: boolean,
): Promise<void> {
  const view = renderFavorites(t, saved, editing);
  await editIgnoringNotModified(() =>
    ctx.editMessageText(view.text, { parse_mode: "HTML", reply_markup: view.reply_markup }),
  );
}

/** A saved journey (`go`) or the reverse of the one shown (`return`); answers in a new message. */
export async function handleGoCallback(
  ctx: ExtendedContext,
  action: ActionOf<"go" | "return">,
  deps: DeliveryDeps,
  conversations: ConversationStore,
): Promise<void> {
  const t = getT(ctx.lang);
  const isReturn = action.type === "return";
  const [originId, destinationId] = isReturn
    ? [action.destinationId, action.originId]
    : [action.originId, action.destinationId];
  await ctx.answerCallbackQuery();
  const chatId = ctx.chat?.id ?? 0;
  conversations.clear(chatId);
  deps.scheduler.cancel(chatId);

  try {
    const result = await deps.useCase.execute(originId, destinationId, new Date(), {
      ...usageContext(ctx),
      mode: isReturn ? "return" : "favorite",
    });
    await deliverOutcome(ctx, deps, t, result, replyOutcome(ctx), { record: true });
  } catch (err) {
    logger.error({ userId: ctx.userId, err }, "Favourite search — error");
    await ctx.reply(t("errUnknown"));
  }
}
