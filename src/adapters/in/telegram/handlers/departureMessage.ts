import { InlineKeyboard } from "grammy";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type {
  GetNextDepartures,
  GetNextDeparturesResult,
} from "@/core/application/query/GetNextDepartures";
import { getT } from "@/adapters/in/telegram/i18n";
import { usageContext } from "@/adapters/in/telegram/usageContext";
import type {
  LiveRetryScheduler,
  RetryAttemptInfo,
} from "@/adapters/in/telegram/LiveRetryScheduler";
import { encodeCallback } from "@/adapters/in/telegram/callbackData";
import { formatDepartures } from "./formatters";
import { logger } from "@/config/logger";

type Translate = ReturnType<typeof getT>;

export type DeparturesResult = Extract<GetNextDeparturesResult, { type: "departures" }>;

export interface MessageView {
  text: string;
  reply_markup: InlineKeyboard;
}

/** Sends the view and returns the id of the message that carries it, when known. */
export type ViewSender = (view: MessageView) => Promise<number | undefined>;

export interface DeliveryDeps {
  useCase: GetNextDepartures;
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

/** Refresh + return, then save/saved; tapping the favourite button toggles it. */
export function resultKeyboard(
  t: Translate,
  originId: string,
  destinationId: string,
  isFavorite: boolean,
): InlineKeyboard {
  return new InlineKeyboard()
    .text(t("refreshButton"), encodeCallback({ type: "refresh", originId, destinationId }))
    .text(t("returnButton"), encodeCallback({ type: "return", originId, destinationId }))
    .row()
    .text(
      isFavorite ? t("savedButton") : t("saveButton"),
      encodeCallback({
        type: isFavorite ? "favorite_remove" : "favorite_save",
        originId,
        destinationId,
      }),
    );
}

/** The clock the user reads is the network's own. */
function formatClock(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

function buildView(
  t: Translate,
  data: DeparturesResult,
  options: { updatedAt?: Date; waiting: boolean; isFavorite: boolean; suggestFavorite?: boolean },
): MessageView {
  const parts = [
    formatDepartures(
      t,
      data.origin.name,
      data.destination.name,
      data.departures,
      data.firstTomorrow,
      data.lineId,
    ),
  ];
  if (data.liveDown) parts.push(t("liveDown"));
  if (options.updatedAt)
    parts.push(t("updatedAt", { time: formatClock(options.updatedAt, data.timezone) }));
  if (options.waiting) parts.push(t("waitingLive"));
  if (options.suggestFavorite) parts.push(t("suggestFavorite"));
  return {
    text: parts.join("\n\n"),
    reply_markup: resultKeyboard(t, data.origin.id, data.destination.id, options.isFavorite),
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

/** Sends a departures result and, if it has no live data but could get some, retries in background.
 *  No retry while the live source is confirmed down: the message says so instead. */
export async function deliverDepartures(
  ctx: ExtendedContext,
  deps: DeliveryDeps,
  t: Translate,
  data: DeparturesResult,
  send: ViewSender,
  updatedAt?: Date,
  saved?: SavedState,
): Promise<void> {
  const chatId = ctx.chat?.id ?? 0;
  const scheduledOnly =
    !data.liveDown &&
    data.departures.length > 0 &&
    data.departures.every((d) => d.source === "scheduled");
  const waiting = scheduledOnly && (await deps.scheduler.canStart(data.origin.id));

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
  data: DeparturesResult,
): Promise<boolean> {
  if (!deps.isFavorite) return false;
  try {
    return await deps.isFavorite(ctx.userId, data.origin.id, data.destination.id);
  } catch (err) {
    logger.warn({ err }, "Favourite lookup failed, showing the result as not saved");
    return false;
  }
}

async function retryOnce(
  ctx: ExtendedContext,
  deps: DeliveryDeps,
  t: Translate,
  previous: DeparturesResult,
  messageId: number,
  info: RetryAttemptInfo,
): Promise<"pending" | "done"> {
  const result = await deps.useCase.execute(
    previous.origin.id,
    previous.destination.id,
    new Date(),
    { ...usageContext(ctx), mode: "auto_refresh" },
  );
  if (result.type !== "departures" || info.isCancelled()) return "done";

  const hasLive = result.departures.some((d) => d.source === "live");
  const waiting = !hasLive && !result.liveDown && result.departures.length > 0 && !info.isLast;
  if (hasLive) {
    logger.info(
      { originId: previous.origin.id, attempt: info.attempt },
      "Live retry recovered live departures",
    );
  } else if (result.liveDown) {
    logger.info(
      { originId: previous.origin.id, attempt: info.attempt },
      "Live retry stopped: live source is down",
    );
  } else if (!waiting) {
    logger.info({ originId: previous.origin.id, attempt: info.attempt }, "Live retry gave up");
  }
  const isFavorite = await lookUpFavorite(ctx, deps, result);
  const view = buildView(t, result, { updatedAt: new Date(), waiting, isFavorite });

  await editIgnoringNotModified(() =>
    ctx.api.editMessageText(ctx.chat?.id ?? 0, messageId, view.text, {
      parse_mode: "HTML",
      reply_markup: view.reply_markup,
    }),
  );
  return waiting ? "pending" : "done";
}
