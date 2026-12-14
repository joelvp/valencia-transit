import { usageContext } from "@/adapters/in/telegram/usageContext";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { SearchNextDepartures } from "@/core/application/query/SearchNextDepartures";
import type { GetLineStations } from "@/core/application/query/GetLineStations";
import { StationLocationRequested } from "@/core/application/analytics/StationLocationRequested";
import { StationNotFoundError } from "@/core/domain/error/StationNotFoundError";
import { StationsNotConnectedError } from "@/core/domain/error/StationsNotConnectedError";
import { NoServiceError } from "@/core/domain/error/NoServiceError";
import { NoActiveServiceError } from "@/core/domain/error/NoActiveServiceError";
import { getT } from "@/adapters/in/telegram/i18n";
import {
  setConversationState,
  clearConversationState,
} from "@/adapters/in/telegram/conversationStore";
import { formatNoMoreToday } from "./formatters";
import { deliverDepartures, editSender, recordSearch } from "./departureMessage";
import {
  createRefreshDebounce,
  handleRefreshCallback,
  type RefreshSupport,
} from "./refreshHandler";
import { formatDisambiguation, buildDisambiguationKeyboard } from "./disambiguation";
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
  useCase: SearchNextDepartures,
  getLineStations: GetLineStations,
  eventBus: EventBus,
  setCommandsForChat: (chatId: number, lang: Lang) => Promise<void>,
  changeUserLanguage: ChangeUserLanguage,
  refresh: RefreshSupport,
  favorites: FavoritesSupport,
) {
  const deps = deliveryDeps(useCase, refresh.scheduler, favorites);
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
      await handleRefreshCallback(ctx, data, deps, refresh, isDebounced);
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
      await handleGoCallback(ctx, data, deps, refresh);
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
        // sw|o|StationName — origin resolved, ask for destination
        const stationName = parts[2];
        if (!stationName) {
          await ctx.answerCallbackQuery({ text: t("errInvalidData") });
          return;
        }
        setConversationState(chatId, { step: "awaiting_destination", originName: stationName });
        await ctx.answerCallbackQuery();
        await ctx.editMessageText(t("askDestination"));
        return;
      }

      if (subType === "d") {
        // sw|d|StationName|OriginName — destination resolved, execute search
        const destinationName = parts[2];
        const originName = parts[3];
        if (!destinationName || !originName) {
          await ctx.answerCallbackQuery({ text: t("errInvalidData") });
          return;
        }
        clearConversationState(chatId);
        refresh.scheduler.cancel(chatId);
        try {
          const result = await useCase.execute(originName, destinationName, new Date(), {
            ...usageContext(ctx),
            mode: "wizard",
          });

          if (result.type === "disambiguation") {
            await ctx.answerCallbackQuery();
            await ctx.editMessageText(formatDisambiguation(t, result.field), {
              parse_mode: "HTML",
              reply_markup: buildDisambiguationKeyboard(
                result.field,
                result.candidates,
                result.otherName,
              ),
            });
            return;
          }

          if (result.type === "no_more_today") {
            await recordSearch(ctx, deps, result.origin.id.value, result.destination.id.value);
            await ctx.answerCallbackQuery();
            await ctx.editMessageText(
              formatNoMoreToday(
                t,
                result.origin.name.value,
                result.destination.name.value,
                result.firstTomorrow,
                result.routeLineName,
              ),
              { parse_mode: "HTML" },
            );
            return;
          }

          const saved = await recordSearch(
            ctx,
            deps,
            result.data.origin.id.value,
            result.data.destination.id.value,
          );
          await ctx.answerCallbackQuery();
          await deliverDepartures(ctx, deps, t, result.data, editSender(ctx), undefined, saved);
          logger.info(
            { userId, durationMs: Date.now() - start, results: result.data.departures.length },
            "Wizard callback departure search — success",
          );
        } catch (err) {
          logger.error({ userId, err }, "Wizard callback departure search — error");
          await answerWithError(ctx, err, t, originName, destinationName);
        }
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

    const { originName, destinationName } = parsed;
    refresh.scheduler.cancel(chatId);

    try {
      const result = await useCase.execute(
        originName,
        destinationName,
        new Date(),
        // The original mode is not in the callback data (64-byte limit); assume a /salida command.
        { ...usageContext(ctx), mode: "command" },
      );

      if (result.type === "disambiguation") {
        await ctx.answerCallbackQuery();
        await ctx.editMessageText(formatDisambiguation(t, result.field), {
          parse_mode: "HTML",
          reply_markup: buildDisambiguationKeyboard(
            result.field,
            result.candidates,
            result.otherName,
          ),
        });
        return;
      }

      if (result.type === "no_more_today") {
        await recordSearch(ctx, deps, result.origin.id.value, result.destination.id.value);
        await ctx.answerCallbackQuery();
        await ctx.editMessageText(
          formatNoMoreToday(
            t,
            result.origin.name.value,
            result.destination.name.value,
            result.firstTomorrow,
            result.routeLineName,
          ),
          { parse_mode: "HTML" },
        );
        return;
      }

      const saved = await recordSearch(
        ctx,
        deps,
        result.data.origin.id.value,
        result.data.destination.id.value,
      );
      await ctx.answerCallbackQuery();
      await deliverDepartures(ctx, deps, t, result.data, editSender(ctx), undefined, saved);
      logger.info(
        { userId, durationMs: Date.now() - start, results: result.data.departures.length },
        "Callback departure search — success",
      );
    } catch (err) {
      logger.error({ userId, err }, "Callback departure search — error");
      await answerWithError(ctx, err, t, originName, destinationName);
    }
  };
}

async function answerWithError(
  ctx: ExtendedContext,
  err: unknown,
  t: ReturnType<typeof getT>,
  originName: string,
  destinationName: string,
): Promise<void> {
  let text: string;
  if (err instanceof StationNotFoundError) {
    const match = /^Station not found: "(.+)"$/.exec((err as Error).message);
    const name = match ? match[1]! : "unknown";
    text = t("errNotFound", { name });
  } else if (err instanceof StationsNotConnectedError) {
    text = t("errNoConn", { origin: originName, destination: destinationName });
  } else if (err instanceof NoServiceError || err instanceof NoActiveServiceError) {
    text = t("errNoService");
  } else {
    text = t("errUnknown");
  }
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(text);
}

function parseCallbackData(data: string): { originName: string; destinationName: string } | null {
  // Format: d|o|StationName|OtherName or d|d|OtherName|StationName
  const parts = data.split("|");
  if (parts.length !== 4 || parts[0] !== "d") return null;

  const field = parts[1];
  if (field === "o") {
    return { originName: parts[2]!, destinationName: parts[3]! };
  } else if (field === "d") {
    return { originName: parts[3]!, destinationName: parts[2]! };
  }

  return null;
}
