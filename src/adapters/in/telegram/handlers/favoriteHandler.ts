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
import { UserId } from "@/core/domain/user/UserId";
import { getT } from "@/adapters/in/telegram/i18n";
import { clearConversationState } from "@/adapters/in/telegram/conversationStore";
import { usageContext } from "@/adapters/in/telegram/usageContext";
import { logger } from "@/config/logger";
import { editIgnoringNotModified, resultKeyboard, type DeliveryDeps } from "./departureMessage";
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
}

export const goCallbackData = (originId: string, destinationId: string): string =>
  `go|${originId}|${destinationId}`;

export const listRemoveCallbackData = (originId: string, destinationId: string): string =>
  `fvl|r|${originId}|${destinationId}`;

export const editCallbackData = (originId: string, destinationId: string): string =>
  `fve|${originId}|${destinationId}`;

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

/** Parses `<prefix>|<action>|<originId>|<destId>`; null when any id is missing. */
function parseJourneyData(
  data: string,
): { action: string; originId: string; destinationId: string } | null {
  const [, action, originId, destinationId, ...rest] = data.split("|");
  if (!action || !originId || !destinationId || rest.length > 0) return null;
  return { action, originId, destinationId };
}

/** Callback data: fv|s|<originId>|<destId> (save) or fv|r|... (remove), from a result message. */
export async function handleFavoriteCallback(
  ctx: ExtendedContext,
  data: string,
  favorites: FavoritesSupport,
): Promise<void> {
  const t = getT(ctx.lang);
  const parsed = parseJourneyData(data);
  if (!parsed || (parsed.action !== "s" && parsed.action !== "r")) {
    await ctx.answerCallbackQuery({ text: t("errInvalidData") });
    return;
  }
  const { action, originId, destinationId } = parsed;
  const userId = new UserId(ctx.userId);
  const traceId = usageContext(ctx).traceId;

  try {
    if (action === "s") {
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
        reply_markup: resultKeyboard(t, originId, destinationId, action === "s"),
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

export const LIST_EDIT_CALLBACK = "fvl|e";
export const LIST_DONE_CALLBACK = "fvl|v";

// Full-width rows: Telegram truncates button text when two buttons share a row.
export function renderFavorites(
  t: Translate,
  { favorites, recents }: ListSavedJourneysResult,
  editing = false,
) {
  const goButton = (j: JourneyView) =>
    InlineKeyboard.text(journeyLabel(j), goCallbackData(j.originId, j.destinationId));
  if (favorites.length > 0 && editing) {
    const rows = favorites.map((j) => [
      InlineKeyboard.text(`✏️ ${journeyLabel(j)}`, editCallbackData(j.originId, j.destinationId)),
    ]);
    rows.push([InlineKeyboard.text(t("favoritesDoneButton"), LIST_DONE_CALLBACK)]);
    return { text: t("favoritesEditTitle"), reply_markup: new InlineKeyboard(rows) };
  }
  if (favorites.length > 0) {
    const rows = favorites.map((j) => [goButton(j)]);
    rows.push([InlineKeyboard.text(t("favoritesEditButton"), LIST_EDIT_CALLBACK)]);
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
    const view = renderFavorites(t, await favorites.list.execute(new UserId(ctx.userId)));
    await ctx.reply(view.text, { parse_mode: "HTML", reply_markup: view.reply_markup });
  };
}

/** Callback data from the favourites list: fvl|e (edit), fvl|v (done), fvl|r|<o>|<d> (remove). */
export async function handleListRemoveCallback(
  ctx: ExtendedContext,
  data: string,
  favorites: FavoritesSupport,
): Promise<void> {
  const t = getT(ctx.lang);
  if (data === LIST_EDIT_CALLBACK || data === LIST_DONE_CALLBACK) {
    await rerenderList(ctx, t, favorites, data === LIST_EDIT_CALLBACK);
    return;
  }
  const parsed = parseJourneyData(data);
  if (!parsed || parsed.action !== "r") {
    await ctx.answerCallbackQuery({ text: t("errInvalidData") });
    return;
  }
  const userId = new UserId(ctx.userId);
  try {
    await favorites.remove.execute(
      userId,
      parsed.originId,
      parsed.destinationId,
      usageContext(ctx).traceId,
    );
    await ctx.answerCallbackQuery({ text: t("favoriteRemoved") });
    await editList(ctx, t, await favorites.list.execute(userId), true);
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
    await editList(ctx, t, await favorites.list.execute(new UserId(ctx.userId)), editing);
  } catch (err) {
    logger.error({ userId: ctx.userId, err }, "Favourite list render — error");
  }
}

export async function editList(
  ctx: ExtendedContext,
  t: Translate,
  saved: ListSavedJourneysResult,
  editing: boolean,
): Promise<void> {
  const view = renderFavorites(t, saved, editing);
  await editIgnoringNotModified(() =>
    ctx.editMessageText(view.text, { parse_mode: "HTML", reply_markup: view.reply_markup }),
  );
}

/** Callback data: go|<o>|<d> (favourite) or rv|<o>|<d> (reverse); answers in a new message. */
export async function handleGoCallback(
  ctx: ExtendedContext,
  data: string,
  deps: DeliveryDeps,
): Promise<void> {
  const t = getT(ctx.lang);
  const [kind, first, second, ...rest] = data.split("|");
  const isReturn = kind === "rv";
  const [originId, destinationId] = isReturn ? [second, first] : [first, second];
  if (!originId || !destinationId || rest.length > 0) {
    await ctx.answerCallbackQuery({ text: t("errInvalidData") });
    return;
  }
  await ctx.answerCallbackQuery();
  const chatId = ctx.chat?.id ?? 0;
  clearConversationState(chatId);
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
