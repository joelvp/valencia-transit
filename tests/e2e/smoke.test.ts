import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import { initI18n } from "@/adapters/in/telegram/i18n";
import type { Update, UserFromGetMe } from "grammy/types";
import { createFavorites } from "tests/helpers/favorites";
import { createContainer, type Container } from "@/adapters/container";
import { GetNextDepartures } from "@/core/application/query/GetNextDepartures";
import { GetStationDepartures } from "@/core/application/query/GetStationDepartures";
import { ResolveStation } from "@/core/application/query/ResolveStation";
import { ListLines } from "@/core/application/query/ListLines";
import { GetLineStations } from "@/core/application/query/GetLineStations";
import { ChangeUserLanguage } from "@/core/application/command/ChangeUserLanguage";
import { IdentifyUser } from "@/core/application/command/IdentifyUser";
import { LiveRetryScheduler } from "@/adapters/in/telegram/LiveRetryScheduler";
import { TelegramBot } from "@/adapters/in/telegram/TelegramBot";
import { InMemoryConversationStore } from "@/adapters/in/telegram/conversation/InMemoryConversationStore";
import { clearDatabase } from "../helpers/db";

function makeCommandUpdate(text: string, chatId = 1): Update {
  return {
    update_id: 1,
    message: {
      message_id: 1,
      date: Math.floor(Date.now() / 1000),
      chat: { id: chatId, type: "private", first_name: "Test" },
      from: { id: chatId, is_bot: false, first_name: "Test" },
      text,
      entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0]!.length }],
    },
  };
}

describe("Smoke test", () => {
  it("should pass", () => {
    expect(true).toBe(true);
  });
});

describe("TelegramBot smoke — crossover midnight logic", () => {
  let container: Container;
  let bot: TelegramBot;
  let replies: string[];

  beforeAll(async () => {
    await initI18n();
    container = createContainer();

    const fakeBotInfo = {
      id: 999,
      is_bot: true,
      first_name: "SmokeBot",
      username: "smokebot",
      can_join_groups: true,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
    } as UserFromGetMe;

    bot = new TelegramBot({
      token: "fake-token-smoke",
      useCases: {
        resolveStation: new ResolveStation(container.stationDirectory, container.eventBus),
        getNextDepartures: new GetNextDepartures(
          container.stationDirectory,
          container.lineCatalog,
          container.timetableQuery,
          container.networkCatalog,
          container.eventBus,
        ),
        getStationDepartures: new GetStationDepartures(
          container.stationDirectory,
          container.lineCatalog,
          container.timetableQuery,
          container.networkCatalog,
          container.eventBus,
        ),
        listLines: new ListLines(
          container.lineCatalog,
          container.stationDirectory,
          container.eventBus,
        ),
        getLineStations: new GetLineStations(
          container.lineCatalog,
          container.stationDirectory,
          container.eventBus,
        ),
        identifyUser: new IdentifyUser(
          container.userRepository,
          container.transactionManager,
          container.eventBus,
        ),
        changeUserLanguage: new ChangeUserLanguage(
          container.userRepository,
          container.transactionManager,
          container.eventBus,
        ),
      },
      support: {
        refresh: {
          scheduler: new LiveRetryScheduler(container.publicConfig.liveRetry, async () => false),
        },
        favorites: createFavorites(container),
      },
      conversations: new InMemoryConversationStore(60_000),
      eventBus: container.eventBus,
      contactEmail: container.publicConfig.contactEmail,
      admin: { chatId: "999", liveRoute: undefined, timezone: "Europe/Madrid" },
      options: { botInfo: fakeBotInfo, disableRateLimit: true },
    });

    replies = [];
    bot["bot"].api.config.use((_prev, method, payload) => {
      if (method === "sendMessage") {
        replies.push((payload as { text: string }).text);
      }
      return Promise.resolve({ ok: true, result: true } as never);
    });
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  it("should start without errors and respond to /start", async () => {
    await bot.handleUpdate(makeCommandUpdate("/start"));
    expect(replies).toHaveLength(1);
    expect(replies[0]).toBeDefined();
    expect(replies[0]!.length).toBeGreaterThan(0);
  });
});
