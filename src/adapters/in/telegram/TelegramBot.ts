import { Bot } from "grammy";
import { limit } from "@grammyjs/ratelimiter";
import type { Update, UserFromGetMe } from "grammy/types";
import type { ResolveStation } from "@/core/application/query/ResolveStation";
import type { GetNextDepartures } from "@/core/application/query/GetNextDepartures";
import type { GetStationDepartures } from "@/core/application/query/GetStationDepartures";
import type { ListLines } from "@/core/application/query/ListLines";
import type { GetLineStations } from "@/core/application/query/GetLineStations";
import type { ChangeUserLanguage } from "@/core/application/command/ChangeUserLanguage";
import type { EventBus } from "@/core/application/event/EventBus";
import { Language } from "@/core/domain/user/Language";
import type { IdentifyUser } from "@/core/application/command/IdentifyUser";
import { departureHandler } from "@/adapters/in/telegram/handlers/departureHandler";
import { startHandler, helpHandler } from "@/adapters/in/telegram/handlers/helpHandler";
import { callbackHandler } from "@/adapters/in/telegram/handlers/callbackHandler";
import { languageHandler } from "@/adapters/in/telegram/handlers/languageHandler";
import { privacyHandler } from "@/adapters/in/telegram/handlers/privacyHandler";
import { lineHandler } from "@/adapters/in/telegram/handlers/lineHandler";
import {
  createUserMiddleware,
  type ExtendedContext,
} from "@/adapters/in/telegram/middleware/userMiddleware";
import { getT, type Lang } from "./i18n";
import { LANG_COMMANDS, DEPARTURE_COMMANDS, CANCEL_COMMANDS } from "./commands";
import type { ConversationStore } from "./conversation/ConversationStore";
import { fgvHandler } from "@/adapters/in/telegram/handlers/fgvHandler";
import type { LiveRouteControl } from "@/adapters/out/live-departures/provider-fgv/LiveRouteControl";
import type { RefreshSupport } from "@/adapters/in/telegram/handlers/refreshHandler";
import {
  favoritesHandler,
  type FavoritesSupport,
} from "@/adapters/in/telegram/handlers/favoriteHandler";
import { mainKeyboard, menuActionOf } from "./mainMenu";
import { menuHandler } from "@/adapters/in/telegram/handlers/menuHandler";
import { logger } from "@/config/logger";

export interface AdminOptions {
  chatId: string | undefined;
  /** Undefined when live departures are disabled. */
  liveRoute: LiveRouteControl | undefined;
  timezone: string;
}

export interface TelegramBotOptions {
  /** Pre-set bot info to skip the `getMe` network call. Useful in tests. */
  botInfo?: UserFromGetMe;
  /** Disable rate limiting. Useful in tests. */
  disableRateLimit?: boolean;
}

export interface TelegramBotUseCases {
  resolveStation: ResolveStation;
  getNextDepartures: GetNextDepartures;
  getStationDepartures: GetStationDepartures;
  listLines: ListLines;
  getLineStations: GetLineStations;
  identifyUser: IdentifyUser;
  changeUserLanguage: ChangeUserLanguage;
}

export interface TelegramBotDeps {
  /** Undefined only where the bot never starts polling (tests, scripts). */
  token: string | undefined;
  useCases: TelegramBotUseCases;
  /** Shared state and services the handlers use besides use cases. */
  support: { refresh: RefreshSupport; favorites: FavoritesSupport };
  conversations: ConversationStore;
  eventBus: EventBus;
  contactEmail: string;
  admin: AdminOptions;
  options?: TelegramBotOptions;
}

export class TelegramBot {
  private readonly bot: Bot<ExtendedContext>;
  private readonly token: string | undefined;
  private readonly refresh: RefreshSupport;
  private readonly admin: AdminOptions;

  constructor(deps: TelegramBotDeps) {
    const { useCases, support, conversations, eventBus, contactEmail } = deps;
    const { resolveStation, getNextDepartures, getStationDepartures, listLines } = useCases;
    const { favorites } = support;
    const options = deps.options ?? {};
    this.token = deps.token;
    this.refresh = support.refresh;
    this.admin = deps.admin;
    this.bot = new Bot<ExtendedContext>(deps.token ?? "fake-token", { botInfo: options.botInfo });

    if (!options.disableRateLimit) {
      this.bot.use(
        limit({
          timeFrame: 2000,
          limit: 3,
          onLimitExceeded: async (ctx) => {
            // Runs before the user middleware: no DB lookup, so guess from the client locale.
            const t = getT(Language.fromLocale(ctx.from?.language_code).value);
            await ctx.reply(t("rateLimitExceeded"));
          },
        }),
      );
    }

    // User middleware: upsert user, attach requestId + userId to context
    this.bot.use(createUserMiddleware(useCases.identifyUser));

    this.bot.use(async (ctx, next) => {
      const start = Date.now();
      await next();
      const updateType = Object.keys(ctx.update).find((k) => k !== "update_id") ?? "unknown";
      logger.info(
        { durationMs: Date.now() - start, updateType, chatId: ctx.chat?.id },
        "Request handled",
      );
    });

    this.bot.catch((err) => {
      logger.error({ err: err.error }, "Unhandled bot error");
    });

    // Clear conversation state when any non-departure command is used
    this.bot.use(async (ctx, next) => {
      if (ctx.message?.text?.startsWith("/") && ctx.chat) {
        const cmd = ctx.message.text.split(" ")[0]?.split("@")[0];
        if (!DEPARTURE_COMMANDS.has(cmd ?? "") && !CANCEL_COMMANDS.has(cmd ?? "")) {
          conversations.clear(ctx.chat.id);
        }
      }
      await next();
    });

    const allDepartures = Object.values(LANG_COMMANDS).map((c) => c.departure);
    const allAliases = Object.values(LANG_COMMANDS).map((c) => c.alias);
    const allLines = Object.values(LANG_COMMANDS).map((c) => c.lines);
    const allFavorites = Object.values(LANG_COMMANDS).map((c) => c.favorites);
    const allCancels = Object.values(LANG_COMMANDS).map((c) => c.cancel);
    const allLanguages = [...new Set(Object.values(LANG_COMMANDS).map((c) => c.language))];
    const allPrivacies = [...new Set(Object.values(LANG_COMMANDS).map((c) => c.privacy))];
    const allHelps = [...new Set(Object.values(LANG_COMMANDS).map((c) => c.help))];

    this.bot.command(
      allDepartures,
      departureHandler(
        resolveStation,
        getNextDepartures,
        this.refresh.scheduler,
        favorites,
        conversations,
        getStationDepartures,
      ),
    );
    this.bot.command(
      allAliases,
      departureHandler(
        resolveStation,
        getNextDepartures,
        this.refresh.scheduler,
        favorites,
        conversations,
        getStationDepartures,
      ),
    );
    this.bot.command(allCancels, async (ctx) => {
      const chatId = ctx.chat?.id ?? 0;
      const t = getT(ctx.lang);
      if (!conversations.get(chatId)) {
        await ctx.reply(t("nothingToCancel"));
        return;
      }
      conversations.clear(chatId);
      await ctx.reply(t("cancelledSearch"), { reply_markup: mainKeyboard(ctx.lang) });
    });
    // Admin-only and unlisted in menus; handled here so it never reaches the text handler.
    this.bot.command(
      "fgv",
      fgvHandler(deps.admin.liveRoute, deps.admin.chatId, deps.admin.timezone),
    );
    // Hidden alias: deliberately left out of buildCommands (menu).
    this.bot.command(allFavorites, favoritesHandler(favorites));
    this.bot.command(allLines, lineHandler(listLines));
    this.bot.command(allHelps, helpHandler(eventBus));
    this.bot.command(allPrivacies, privacyHandler(contactEmail, eventBus));
    this.bot.command("start", startHandler(eventBus, this.setCommandsForChat.bind(this)));
    this.bot.command(allLanguages, languageHandler());
    this.bot.filter(
      (ctx) => menuActionOf(ctx.message?.text) !== undefined,
      menuHandler({
        scheduler: this.refresh.scheduler,
        favorites,
        listLines,
        eventBus,
        contactEmail,
        conversations,
      }),
    );
    this.bot.on(
      "callback_query:data",
      callbackHandler({
        getNextDepartures,
        getLineStations: useCases.getLineStations,
        getStationDepartures,
        eventBus,
        changeUserLanguage: useCases.changeUserLanguage,
        setCommandsForChat: this.setCommandsForChat.bind(this),
        refresh: this.refresh,
        favorites,
        conversations,
        contactEmail,
      }),
    );
    this.bot.on(
      "message:text",
      departureHandler(
        resolveStation,
        getNextDepartures,
        this.refresh.scheduler,
        favorites,
        conversations,
        getStationDepartures,
      ),
    );
  }

  async handleUpdate(update: Update): Promise<void> {
    await this.bot.handleUpdate(update);
  }

  async start(): Promise<void> {
    if (!this.token) {
      throw new Error("BOT_TOKEN is required to start the Telegram bot");
    }

    await this.setDefaultCommands();
    await this.ensureAdminCommands();
    logger.info("Bot started");
    await this.bot.start();
  }

  async stop(): Promise<void> {
    this.refresh.scheduler.stop();
    await this.bot.stop();
  }

  isPolling(): boolean {
    return this.bot.isRunning();
  }

  // Menu by client language until the user picks one (chat-scoped menus take precedence).
  async setDefaultCommands(): Promise<void> {
    await Promise.all([
      this.bot.api.setMyCommands(this.buildCommands("es")),
      this.bot.api.setMyCommands(this.buildCommands("en"), { language_code: "en" }),
      this.bot.api.setMyCommands(this.buildCommands("val"), { language_code: "ca" }),
    ]);
  }

  async setCommandsForChat(chatId: number, lang: Lang): Promise<void> {
    const commands = this.buildCommands(lang);
    if (this.isAdminChat(chatId)) commands.push(this.fgvCommand(lang));
    await this.bot.api.setMyCommands(commands, { scope: { type: "chat", chat_id: chatId } });
  }

  // Makes the admin chat's menu start + fgv, keeping the language they already chose.
  async ensureAdminCommands(): Promise<void> {
    const raw = this.admin.chatId;
    if (raw === undefined || String(raw).trim() === "") return;
    const chatId = Number(String(raw).trim());
    try {
      const scope = { type: "chat", chat_id: chatId } as const;
      const current = await this.bot.api.getMyCommands({ scope });
      const lang = this.langOfMenu(current);
      const commands = [...this.buildCommands(lang), this.fgvCommand(lang)];
      const unchanged =
        current.length === commands.length &&
        current.every((c, i) => c.command === commands[i]!.command);
      if (!unchanged) await this.bot.api.setMyCommands(commands, { scope });
    } catch (err) {
      logger.warn({ err }, "Could not set the admin chat menu");
    }
  }

  private langOfMenu(current: { command: string; description: string }[]): Lang {
    const langs = Object.keys(LANG_COMMANDS) as Lang[];
    const byOldCommand = langs.find((l) =>
      current.some((c) => c.command === LANG_COMMANDS[l].departure),
    );
    const byStartText = langs.find((l) =>
      current.some((c) => c.command === "start" && c.description === getT(l)("cmdStart")),
    );
    return byOldCommand ?? byStartText ?? "es";
  }

  private isAdminChat(chatId: number): boolean {
    const raw = this.admin.chatId;
    return raw !== undefined && String(chatId) === String(raw).trim();
  }

  private fgvCommand(lang: Lang) {
    return { command: "fgv", description: getT(lang)("cmdFgv") };
  }

  private buildCommands(lang: Lang) {
    return [{ command: "start", description: getT(lang)("cmdStart") }];
  }
}
