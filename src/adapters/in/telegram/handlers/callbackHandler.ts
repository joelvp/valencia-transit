import { usageContext } from "@/adapters/in/telegram/usageContext";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { GetNextDepartures } from "@/core/application/query/GetNextDepartures";
import type { GetLineStations } from "@/core/application/query/GetLineStations";
import { StationLocationRequested } from "@/core/application/analytics/StationLocationRequested";
import type { SearchMode } from "@/core/application/analytics/SearchMode";
import { getT } from "@/adapters/in/telegram/i18n";
import {
  getConversationState,
  setConversationState,
  clearConversationState,
} from "@/adapters/in/telegram/conversationStore";
import { buildWizardDestinationKeyboard, formatDisambiguation } from "./disambiguation";
import { deliverOutcome, editOutcome } from "./searchOutcome";
import {
  createRefreshDebounce,
  handleRefreshCallback,
  type RefreshSupport,
} from "./refreshHandler";
import { lineNumberToEmoji, lineNumberToHeaderEmoji } from "@/adapters/in/telegram/lineEmoji";
import { logger } from "@/config/logger";
import {
  handleFavoriteCallback,
  handleGoCallback,
  handleListRemoveCallback,
  deliveryDeps,
  type FavoritesSupport,
} from "./favoriteHandler";
import { handleFavoriteEditCallback } from "./favoriteEditHandler";
import { handleLanguageCallback } from "./languageHandler";
import type { Lang } from "@/adapters/in/telegram/i18n";
import type { EventBus } from "@/core/application/event/EventBus";
import type { ChangeUserLanguage } from "@/core/application/command/ChangeUserLanguage";

export function callbackHandler(
  getNextDepartures: GetNextDepartures,
  getLineStations: GetLineStations,
  eventBus: EventBus,
  setCommandsForChat: (chatId: number, lang: Lang) => Promise<void>,
  changeUserLanguage: ChangeUserLanguage,
  refresh: RefreshSupport,
  favorites: FavoritesSupport,
) {
  const deps = deliveryDeps(getNextDepartures, refresh.scheduler, favorites);
  const isDebounced = createRefreshDebounce();
  return async (ctx: ExtendedContext): Promise<void> => {
    const chatId = ctx.chat?.id ?? 0;
    const t = getT(ctx.lang);
    const data = ctx.callbackQuery?.data;
    if (!data) return;

    const userId = ctx.userId;
    const start = Date.now();
    logger.info({ userId, callback: data.split("|")[0] }, "Callback received");

    if (data.startsWith("rf|")) {
      await handleRefreshCallback(ctx, data, deps, isDebounced);
      return;
    }

    if (data.startsWith("fv|")) {
      await handleFavoriteCallback(ctx, data, favorites);
      return;
    }
    if (data.startsWith("fve|") || data.startsWith("fvu|") || data.startsWith("fvn|")) {
      await handleFavoriteEditCallback(ctx, data, favorites);
      return;
    }
    if (data.startsWith("fvl|")) {
      await handleListRemoveCallback(ctx, data, favorites);
      return;
    }
    if (data.startsWith("go|") || data.startsWith("rv|")) {
      await handleGoCallback(ctx, data, deps);
      return;
    }

    // Handle language callback
    if (data.startsWith("lang|")) {
      const lang = data.split("|")[1] as Lang;
      if (lang !== "es" && lang !== "val" && lang !== "en") {
        await ctx.answerCallbackQuery({ text: t("errInvalidData") });
        return;
      }
      await handleLanguageCallback(ctx, lang, setCommandsForChat, changeUserLanguage);
      return;
    }

    // Handle line stations callback
    if (data.startsWith("li|")) {
      const parts = data.split("|");
      const lineId = parts[1];
      if (!lineId) {
        await ctx.answerCallbackQuery({ text: t("errInvalidData") });
        return;
      }

      const result = await getLineStations.execute(lineId, usageContext(ctx));
      if (!result) {
        await ctx.answerCallbackQuery({ text: t("errLineNotFound") });
        return;
      }

      await ctx.answerCallbackQuery();
      const transportEmoji = lineNumberToHeaderEmoji(result.line.id.value);
      const colorEmoji = lineNumberToEmoji(result.line.id.value);
      const from = result.stations[0]?.name ?? "";
      const to = result.stations[result.stations.length - 1]?.name ?? "";
      const header = `${transportEmoji} ${colorEmoji} <b>L${result.line.id.value}: ${from} → ${to}</b>`;
      const locationButtons = result.stations.map((s, i) => [
        {
          text: `${i + 1}. ${s.name}`,
          callback_data: `loc|${s.id}|${s.latitude.toFixed(6)}|${s.longitude.toFixed(6)}`,
        },
      ]);

      await ctx.reply(header, {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: locationButtons },
      });
      logger.info(
        { userId, lineId: result.line.id.value, durationMs: Date.now() - start },
        "Line stations viewed",
      );
      return;
    }

    // Handle location callback
    if (data.startsWith("loc|")) {
      const parts = data.split("|");
      const stationId = parts[1] ?? "";
      const lat = parseFloat(parts[2] ?? "");
      const lon = parseFloat(parts[3] ?? "");
      if (!stationId || isNaN(lat) || isNaN(lon)) {
        await ctx.answerCallbackQuery({ text: t("errInvalidData") });
        return;
      }
      await ctx.answerCallbackQuery();
      await ctx.replyWithLocation(lat, lon);
      void eventBus.publish(new StationLocationRequested(stationId, usageContext(ctx)));
      logger.info(
        { userId, stationId, durationMs: Date.now() - start },
        "Station location requested",
      );
      return;
    }

    // Handle salida wizard callbacks
    if (data.startsWith("sw|")) {
      const parts = data.split("|");
      const subType = parts[1];

      if (subType === "o") {
        // sw|o|<originId> — origin resolved, ask for destination
        const originId = parts[2];
        if (!originId) {
          await ctx.answerCallbackQuery({ text: t("errInvalidData") });
          return;
        }
        const pending = getConversationState(chatId);
        await ctx.answerCallbackQuery();
        if (pending?.step === "choosing_origin") {
          clearConversationState(chatId);
          await ctx.editMessageText(formatDisambiguation(t, "destination"), {
            parse_mode: "HTML",
            reply_markup: buildWizardDestinationKeyboard(pending.destinationCandidates, originId),
          });
          return;
        }
        setConversationState(chatId, { step: "awaiting_destination", originId });
        await ctx.editMessageText(t("askDestination"));
        return;
      }

      if (subType === "d") {
        // sw|d|<destinationId>|<originId> — destination resolved, execute search
        const destinationId = parts[2];
        const originId = parts[3];
        if (!destinationId || !originId) {
          await ctx.answerCallbackQuery({ text: t("errInvalidData") });
          return;
        }
        clearConversationState(chatId);
        await searchFromCallback(originId, destinationId, "wizard");
        return;
      }

      await ctx.answerCallbackQuery({ text: t("errInvalidData") });
      return;
    }

    const parsed = parseCallbackData(data);
    if (!parsed) {
      await ctx.answerCallbackQuery({ text: t("errInvalidData") });
      return;
    }

    // The original mode is not in the callback data (64-byte limit); assume a /salida command.
    await searchFromCallback(parsed.originId, parsed.destinationId, "command");

    async function searchFromCallback(
      originId: string,
      destinationId: string,
      mode: SearchMode,
    ): Promise<void> {
      refresh.scheduler.cancel(chatId);
      try {
        const result = await getNextDepartures.execute(originId, destinationId, new Date(), {
          ...usageContext(ctx),
          mode,
        });
        await ctx.answerCallbackQuery();
        await deliverOutcome(ctx, deps, t, result, editOutcome(ctx), { record: true });
        logger.info(
          { userId, durationMs: Date.now() - start, outcome: result.type },
          "Callback departure search — done",
        );
      } catch (err) {
        logger.error({ userId, err }, "Callback departure search — error");
        await ctx.answerCallbackQuery();
        await ctx.editMessageText(t("errUnknown"));
      }
    }
  };
}

function parseCallbackData(data: string): { originId: string; destinationId: string } | null {
  // Format: d|o|<candidateId>|<destinationId> or d|d|<candidateId>|<originId>
  const parts = data.split("|");
  if (parts.length !== 4 || parts[0] !== "d" || !parts[2] || !parts[3]) return null;

  if (parts[1] === "o") return { originId: parts[2], destinationId: parts[3] };
  if (parts[1] === "d") return { originId: parts[3], destinationId: parts[2] };
  return null;
}
