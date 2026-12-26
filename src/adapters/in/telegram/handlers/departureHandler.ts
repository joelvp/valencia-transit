import { usageContext } from "@/adapters/in/telegram/usageContext";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { GetNextDepartures } from "@/core/application/query/GetNextDepartures";
import type { ResolveStation } from "@/core/application/query/ResolveStation";
import type { GetStationDepartures } from "@/core/application/query/GetStationDepartures";
import type { SearchMode } from "@/core/application/analytics/SearchMode";
import { getT } from "@/adapters/in/telegram/i18n";
import type { ConversationStore } from "@/adapters/in/telegram/conversation/ConversationStore";
import { mainKeyboard } from "@/adapters/in/telegram/mainMenu";
import { cancelButton, startSearchFlow } from "./searchPrompt";
import type { DeliveryDeps } from "./departureMessage";
import { deliverOutcome, replyOutcome } from "./searchOutcome";
import type { LiveRetryScheduler } from "@/adapters/in/telegram/LiveRetryScheduler";
import { deliveryDeps, type FavoritesSupport } from "./favoriteHandler";
import { handleFavoriteNameInput } from "./favoriteEditHandler";
import { allDeparturesButton, handleStationInput } from "./stationBoardHandler";
import { logger } from "@/config/logger";
import {
  formatDisambiguation,
  buildDisambiguationKeyboard,
  buildWizardDestinationKeyboard,
  buildWizardOriginKeyboard,
} from "./disambiguation";

export function departureHandler(
  resolveStation: ResolveStation,
  getNextDepartures: GetNextDepartures,
  scheduler: LiveRetryScheduler,
  favorites: FavoritesSupport,
  conversations: ConversationStore,
  getStationDepartures: GetStationDepartures,
) {
  const deps = deliveryDeps(getNextDepartures, scheduler, favorites);
  return async (ctx: ExtendedContext): Promise<void> => {
    const chatId = ctx.chat?.id ?? 0;
    const t = getT(ctx.lang);
    const text = ctx.message?.text ?? "";
    const isCommand = text.startsWith("/");
    const args = text.trim().replace(/^\/\S+\s*/, "");

    // No-args command invocation → start conversational flow
    if (isCommand && !args) {
      await startSearchFlow(ctx, favorites, conversations);
      return;
    }

    // Free text: check for active conversation state first
    if (!isCommand) {
      const state = conversations.get(chatId);

      if (state?.step === "awaiting_favorite_name") {
        await handleFavoriteNameInput(
          ctx,
          favorites,
          conversations,
          state.originId,
          state.destinationId,
          text,
        );
        return;
      }

      if (state?.step === "awaiting_station") {
        await handleStationInput(
          ctx,
          text,
          resolveStation,
          getStationDepartures,
          conversations,
          favorites.stations,
        );
        return;
      }

      if (state?.step === "awaiting_origin") {
        const input = text.trim();
        const result = await resolveStation.execute(input);

        if (result.type === "not_found") {
          await replyStationNotFoundInFlow(ctx, t, input);
          return;
        }

        if (result.type === "ambiguous") {
          await ctx.reply(t("whichStation"), {
            reply_markup: buildWizardOriginKeyboard(result.candidates),
          });
          return;
        }

        conversations.set(chatId, {
          step: "awaiting_destination",
          originId: result.station.id,
        });
        await ctx.reply(t("askDestination"), {
          reply_markup: allDeparturesButton(t, result.station.id),
        });
        return;
      }

      if (state?.step === "awaiting_destination") {
        const input = text.trim();
        const result = await resolveStation.execute(input);

        if (result.type === "not_found") {
          await replyStationNotFoundInFlow(ctx, t, input);
          return;
        }

        if (result.type === "ambiguous") {
          await ctx.reply(t("whichStation"), {
            reply_markup: buildWizardDestinationKeyboard(result.candidates, state.originId),
          });
          return;
        }

        conversations.clear(chatId);
        await executeSearch(ctx, deps, t, state.originId, result.station.id, "wizard");
        return;
      }

      // No active state and no command — show help for unrecognized text
      const separators = t("separators", { returnObjects: true }) as string[];
      const parsed = parseStations(text, separators);
      if (!parsed) {
        await ctx.reply(t("helpText"), {
          parse_mode: "HTML",
          reply_markup: mainKeyboard(ctx.lang),
        });
        return;
      }

      await searchByNames(ctx, resolveStation, deps, conversations, t, parsed, "text");
      return;
    }

    // Command with arguments
    const separators = t("separators", { returnObjects: true }) as string[];
    const parsed = parseStations(args, separators);
    if (!parsed) {
      await ctx.reply(t("helpText"), { parse_mode: "HTML", reply_markup: mainKeyboard(ctx.lang) });
      return;
    }

    await searchByNames(ctx, resolveStation, deps, conversations, t, parsed, "command");
  };
}

type Translate = ReturnType<typeof getT>;

async function replyStationNotFoundInFlow(
  ctx: ExtendedContext,
  t: Translate,
  name: string,
): Promise<void> {
  await ctx.reply(t("stationNotFoundInFlow", { name }), {
    reply_markup: cancelButton(t),
  });
}

/** Resolves both names; replies itself when one is unknown or ambiguous, otherwise searches. */
async function searchByNames(
  ctx: ExtendedContext,
  resolveStation: ResolveStation,
  deps: DeliveryDeps,
  conversations: ConversationStore,
  t: Translate,
  names: { originName: string; destinationName: string },
  mode: SearchMode,
): Promise<void> {
  const { userId } = ctx;
  const context = usageContext(ctx);
  deps.scheduler.cancel(ctx.chat?.id ?? 0);

  const origin = await resolveStation.execute(names.originName, {
    ...context,
    role: "origin",
    mode,
  });
  if (origin.type === "not_found") {
    logger.warn({ userId, stationName: names.originName }, "Departure search — station not found");
    await ctx.reply(t("errNotFound", { name: names.originName }));
    return;
  }

  if (origin.type === "ambiguous") {
    // The destination is checked quietly so the buttons can carry its id.
    const destination = await resolveStation.execute(names.destinationName);
    if (destination.type === "not_found") {
      await ctx.reply(t("errNotFound", { name: names.destinationName }));
      return;
    }
    if (destination.type === "ambiguous") {
      conversations.set(ctx.chat?.id ?? 0, {
        step: "choosing_origin",
        destinationCandidates: destination.candidates,
      });
    }
    await ctx.reply(formatDisambiguation(t, "origin"), {
      parse_mode: "HTML",
      reply_markup:
        destination.type === "found"
          ? buildDisambiguationKeyboard("origin", origin.candidates, destination.station.id)
          : buildWizardOriginKeyboard(origin.candidates),
    });
    return;
  }

  const destination = await resolveStation.execute(names.destinationName, {
    ...context,
    role: "destination",
    mode,
    otherStationId: origin.station.id,
  });
  if (destination.type === "not_found") {
    logger.warn(
      { userId, stationName: names.destinationName },
      "Departure search — station not found",
    );
    await ctx.reply(t("errNotFound", { name: names.destinationName }));
    return;
  }
  if (destination.type === "ambiguous") {
    await ctx.reply(formatDisambiguation(t, "destination"), {
      parse_mode: "HTML",
      reply_markup: buildDisambiguationKeyboard(
        "destination",
        destination.candidates,
        origin.station.id,
      ),
    });
    return;
  }

  await executeSearch(ctx, deps, t, origin.station.id, destination.station.id, mode);
}

async function executeSearch(
  ctx: ExtendedContext,
  deps: DeliveryDeps,
  t: Translate,
  originId: string,
  destinationId: string,
  mode: SearchMode,
): Promise<void> {
  const { userId } = ctx;
  logger.info({ userId, origin: originId, dest: destinationId }, "Departure search");
  const start = Date.now();
  deps.scheduler.cancel(ctx.chat?.id ?? 0);

  try {
    const result = await deps.useCase.execute(originId, destinationId, new Date(), {
      ...usageContext(ctx),
      mode,
    });
    logger.info(
      { userId, durationMs: Date.now() - start, outcome: result.type },
      "Departure search — done",
    );
    await deliverOutcome(ctx, deps, t, result, replyOutcome(ctx), { record: true });
  } catch (err) {
    logger.error({ userId, err }, "Departure search — unexpected error");
    await ctx.reply(t("errUnknown"));
  }
}

function parseStations(
  args: string,
  separators: string[],
): { originName: string; destinationName: string } | null {
  for (const sep of separators) {
    const idx = args.indexOf(sep);
    if (idx !== -1) {
      const origin = args.slice(0, idx).trim();
      const dest = args.slice(idx + sep.length).trim();
      if (origin && dest) return { originName: origin, destinationName: dest };
    }
  }
  return null;
}
