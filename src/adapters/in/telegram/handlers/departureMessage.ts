import { InlineKeyboard } from "grammy";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type {
  DepartureResult,
  SearchNextDepartures,
} from "@/core/application/query/SearchNextDepartures";
import { getT } from "@/adapters/in/telegram/i18n";
import { usageContext } from "@/adapters/in/telegram/usageContext";
import type { LiveRetryScheduler } from "@/adapters/in/telegram/LiveRetryScheduler";
import { formatDepartures } from "./formatters";
import { logger } from "@/config/logger";

type Translate = ReturnType<typeof getT>;

const TIMEZONE = "Europe/Madrid";

export interface DepartureView {
  text: string;
  reply_markup: InlineKeyboard;
}

/** Sends the view and returns the id of the message that carries it, when known. */
export type ViewSender = (view: DepartureView) => Promise<number | undefined>;

export interface DeliveryDeps {
  useCase: SearchNextDepartures;
  scheduler: LiveRetryScheduler;
  /** Whether the user saved this journey; absent means never. */
  isFavorite?: (userId: string, originId: string, destinationId: string) => Promise<boolean>;
  /** Records a user search in their history; absent means never. */
  record?: (userId: string, originId: string, destinationId: string) => Promise<SavedState>;
}

export interface SavedState {
  isFavorite: boolean;
  suggestFavorite: boolean;
}

export const returnCallbackData = (originId: string, destinationId: string): string =>
  `rv|${originId}|${destinationId}`;

export const refreshCallbackData = (originId: string, destinationId: string): string =>
  `rf|${originId}|${destinationId}`;

export const favoriteCallbackData = (
  action: "s" | "r",
  originId: string,
  destinationId: string,
): string => `fv|${action}|${originId}|${destinationId}`;

/** Refresh + return, then save/saved; tapping the favourite button toggles it. */
export function resultKeyboard(
  t: Translate,
  originId: string,
  destinationId: string,
  isFavorite: boolean,
): InlineKeyboard {
  return new InlineKeyboard()
    .text(t("refreshButton"), refreshCallbackData(originId, destinationId))
    .text(t("returnButton"), returnCallbackData(originId, destinationId))
    .row()
    .text(
      isFavorite ? t("savedButton") : t("saveButton"),
      favoriteCallbackData(isFavorite ? "r" : "s", originId, destinationId),
    );
}

function formatClock(date: Date): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

function buildView(
  t: Translate,
  data: DepartureResult,
  options: { updatedAt?: Date; waiting: boolean; isFavorite: boolean; suggestFavorite?: boolean },
): DepartureView {
  const parts = [
    formatDepartures(
      t,
      data.origin.name.value,
      data.destination.name.value,
      data.departures,
      data.firstTomorrow,
      data.routeLineName,
    ),
  ];
  if (options.updatedAt) parts.push(t("updatedAt", { time: formatClock(options.updatedAt) }));
  if (options.waiting) parts.push(t("waitingLive"));
  if (options.suggestFavorite) parts.push(t("suggestFavorite"));
  return {
    text: parts.join("\n\n"),
    reply_markup: resultKeyboard(
      t,
      data.origin.id.value,
      data.destination.id.value,
      options.isFavorite,
    ),
  };
}

export function isNotModifiedError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return message.includes("message is not modified");
}

export async function editIgnoringNotModified(edit: () => Promise<unknown>): Promise<void> {
  try {
    await edit();
  } catch (err) {
    if (!isNotModifiedError(err)) throw err;
  }
}

export const replySender =
  (ctx: ExtendedContext): ViewSender =>
  async (view) => {
    const sent = await ctx.reply(view.text, {
      parse_mode: "HTML",
      reply_markup: view.reply_markup,
    });
    return sent?.message_id;
  };

export const editSender =
  (ctx: ExtendedContext): ViewSender =>
  async (view) => {
    await editIgnoringNotModified(() =>
      ctx.editMessageText(view.text, { parse_mode: "HTML", reply_markup: view.reply_markup }),
    );
    return ctx.callbackQuery?.message?.message_id;
  };

/** Sends a departures result and, if it has no live data but could get some, retries in background. */
export async function deliverDepartures(
  ctx: ExtendedContext,
  deps: DeliveryDeps,
  t: Translate,
  data: DepartureResult,
  send: ViewSender,
  updatedAt?: Date,
  saved?: SavedState,
): Promise<void> {
  const chatId = ctx.chat?.id ?? 0;
  const scheduledOnly =
    data.departures.length > 0 && data.departures.every((d) => d.source === "scheduled");
  const waiting = scheduledOnly && (await deps.scheduler.canStart(data.origin.id.value));

  const state = saved ?? {
    isFavorite: await lookUpFavorite(ctx, deps, data),
    suggestFavorite: false,
  };
  const messageId = await send(buildView(t, data, { updatedAt, waiting, ...state }));

  if (waiting && messageId !== undefined) {
    deps.scheduler.start(chatId, (info) => retryOnce(ctx, deps, t, data, messageId, info));
  }
}

/** Awaited so the result shows the saved state; a failure only drops the star and the hint. */
export async function recordSearch(
  ctx: ExtendedContext,
  deps: DeliveryDeps,
  originId: string,
  destinationId: string,
): Promise<SavedState> {
  if (!deps.record) return { isFavorite: false, suggestFavorite: false };
  try {
    return await deps.record(ctx.userId, originId, destinationId);
  } catch (err) {
    logger.warn({ userId: ctx.userId, err }, "Could not record the journey search");
    return { isFavorite: false, suggestFavorite: false };
  }
}

async function lookUpFavorite(
  ctx: ExtendedContext,
  deps: DeliveryDeps,
  data: DepartureResult,
): Promise<boolean> {
  if (!deps.isFavorite) return false;
  try {
    return await deps.isFavorite(ctx.userId, data.origin.id.value, data.destination.id.value);
  } catch (err) {
    logger.warn({ err }, "Favourite lookup failed, showing the result as not saved");
    return false;
  }
}

async function retryOnce(
  ctx: ExtendedContext,
  deps: DeliveryDeps,
  t: Translate,
  previous: DepartureResult,
  messageId: number,
  info: { isLast: boolean; isCancelled: () => boolean },
): Promise<"pending" | "done"> {
  const result = await deps.useCase.execute(
    previous.origin.name.value,
    previous.destination.name.value,
    new Date(),
    { ...usageContext(ctx), mode: "auto_refresh" },
  );
  if (result.type !== "departures" || info.isCancelled()) return "done";

  const { data } = result;
  const hasLive = data.departures.some((d) => d.source === "live");
  const waiting = !hasLive && data.departures.length > 0 && !info.isLast;
  const isFavorite = await lookUpFavorite(ctx, deps, data);
  const view = buildView(t, data, { updatedAt: new Date(), waiting, isFavorite });

  await editIgnoringNotModified(() =>
    ctx.api.editMessageText(ctx.chat?.id ?? 0, messageId, view.text, {
      parse_mode: "HTML",
      reply_markup: view.reply_markup,
    }),
  );
  return waiting ? "pending" : "done";
}
