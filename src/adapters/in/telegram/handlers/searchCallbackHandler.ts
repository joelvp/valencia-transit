import { usageContext } from "@/adapters/in/telegram/usageContext";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { SearchMode } from "@/core/application/analytics/SearchMode";
import type { ConversationStore } from "@/adapters/in/telegram/conversation/ConversationStore";
import type { ActionOf } from "@/adapters/in/telegram/callbackData";
import { getT } from "@/adapters/in/telegram/i18n";
import { logger } from "@/config/logger";
import type { DeliveryDeps } from "./departureMessage";
import { buildWizardDestinationKeyboard, formatDisambiguation } from "./disambiguation";
import { deliverOutcome, editOutcome } from "./searchOutcome";
import { allDeparturesButton } from "./stationBoardHandler";

/** Runs a search from a button and edits the message that carried it. */
async function searchFromCallback(
  ctx: ExtendedContext,
  deps: DeliveryDeps,
  originId: string,
  destinationId: string,
  mode: SearchMode,
): Promise<void> {
  const t = getT(ctx.lang);
  const start = Date.now();
  deps.scheduler.cancel(ctx.chat?.id ?? 0);
  try {
    const result = await deps.useCase.execute(originId, destinationId, new Date(), {
      ...usageContext(ctx),
      mode,
    });
    await ctx.answerCallbackQuery();
    await deliverOutcome(ctx, deps, t, result, editOutcome(ctx), { record: true });
    logger.info(
      { userId: ctx.userId, durationMs: Date.now() - start, outcome: result.type },
      "Callback departure search — done",
    );
  } catch (err) {
    logger.error({ userId: ctx.userId, err }, "Callback departure search — error");
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(t("errUnknown"));
  }
}

/** Candidate picked from a disambiguation list; the other station was already known. */
export async function handlePickCallback(
  ctx: ExtendedContext,
  { originId, destinationId }: ActionOf<"pick_origin" | "pick_destination">,
  deps: DeliveryDeps,
): Promise<void> {
  // The original mode is not in the callback data (64-byte limit); assume a /salida command.
  await searchFromCallback(ctx, deps, originId, destinationId, "command");
}

/** Origin picked in the search flow: ask for the destination, or list its candidates. */
export async function handleWizardOriginCallback(
  ctx: ExtendedContext,
  { originId }: ActionOf<"wizard_origin">,
  conversations: ConversationStore,
): Promise<void> {
  const t = getT(ctx.lang);
  const chatId = ctx.chat?.id ?? 0;
  const pending = conversations.get(chatId);
  await ctx.answerCallbackQuery();
  if (pending?.step === "choosing_origin") {
    conversations.clear(chatId);
    await ctx.editMessageText(formatDisambiguation(t, "destination"), {
      parse_mode: "HTML",
      reply_markup: buildWizardDestinationKeyboard(pending.destinationCandidates, originId),
    });
    return;
  }
  conversations.set(chatId, { step: "awaiting_destination", originId });
  await ctx.editMessageText(t("askDestination"), {
    reply_markup: allDeparturesButton(t, originId),
  });
}

/** Destination picked in the search flow: the journey is complete, search. */
export async function handleWizardDestinationCallback(
  ctx: ExtendedContext,
  { originId, destinationId }: ActionOf<"wizard_destination">,
  deps: DeliveryDeps,
  conversations: ConversationStore,
): Promise<void> {
  conversations.clear(ctx.chat?.id ?? 0);
  await searchFromCallback(ctx, deps, originId, destinationId, "wizard");
}
