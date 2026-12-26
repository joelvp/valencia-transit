import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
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
import { LiveDepartureProviderFgv } from "@/adapters/out/live-departures/provider-fgv/LiveDepartureProviderFgv";
import {
  FgvApiClient,
  type FgvFetch,
} from "@/adapters/out/live-departures/provider-fgv/FgvApiClient";
import { clearDatabase } from "../helpers/db";
import {
  stations,
  routes,
  lines,
  lineStations,
  schedules,
  scheduleExceptions,
  trips,
  passingTimes,
  fgvStationIds,
} from "@/adapters/out/persistence/drizzle/schema";
import { METRO } from "tests/helpers/network";

const FEED_ID = "metrovalencia";
const LINK_FEED_ID = "metrovalencia";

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

describe("TelegramBot live-departures fail-safe E2E", () => {
  let container: Container;
  let bot: TelegramBot;
  let replies: string[];
  let fgvFetch: FgvFetch;
  let fgvCalls: number;

  beforeAll(async () => {
    await initI18n();
    container = createContainer();

    const provider = new LiveDepartureProviderFgv(
      METRO,
      container.liveStationLinkRepository,
      new FgvApiClient(
        (url, init) => {
          fgvCalls++;
          return fgvFetch(url, init);
        },
        "https://fgv.test/api",
        50,
      ),
      50,
    );
    const getNextDepartures = new GetNextDepartures(
      container.stationDirectory,
      container.lineCatalog,
      container.timetableQuery,
      container.networkCatalog,
      container.eventBus,
      provider,
    );
    const fakeBotInfo = {
      id: 123456789,
      is_bot: true,
      first_name: "TestBot",
      username: "testbot",
      can_join_groups: true,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
    } as UserFromGetMe;

    bot = new TelegramBot({
      token: "fake-token-for-testing",
      useCases: {
        resolveStation: new ResolveStation(container.stationDirectory, container.eventBus),
        getNextDepartures,
        getStationDepartures: new GetStationDepartures(
          container.stationDirectory,
          container.lineCatalog,
          container.timetableQuery,
          container.networkCatalog,
          container.eventBus,
          provider,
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

    bot["bot"].api.config.use((_prev, method, payload) => {
      if (method === "sendMessage") {
        replies.push((payload as { text: string }).text);
      }
      return Promise.resolve({ ok: true, result: true } as never);
    });
  });

  beforeEach(async () => {
    await clearDatabase(container.db);
    replies = [];
    fgvCalls = 0;

    await container.db.insert(stations).values([
      {
        id: "ST1",
        feedId: FEED_ID,
        name: "Colón",
        latitude: 39.4682,
        longitude: -0.3765,
        transportTypes: ["metro"],
      },
      {
        id: "ST2",
        feedId: FEED_ID,
        name: "Xàtiva",
        latitude: 39.4676,
        longitude: -0.3789,
        transportTypes: ["metro"],
      },
    ]);
    await container.db
      .insert(lines)
      .values([
        { id: "1", feedId: FEED_ID, name: "Línia 1", transportType: "metro", color: "FEC601" },
      ]);
    await container.db
      .insert(routes)
      .values([{ id: "R1", feedId: FEED_ID, transportType: "metro", lineId: "1" }]);
    await container.db.insert(lineStations).values([
      { lineId: "1", stationId: "ST1", feedId: FEED_ID, sequence: 1 },
      { lineId: "1", stationId: "ST2", feedId: FEED_ID, sequence: 2 },
    ]);
    await container.db.insert(schedules).values([
      {
        id: "WD",
        feedId: FEED_ID,
        monday: true,
        tuesday: true,
        wednesday: true,
        thursday: true,
        friday: true,
        saturday: true,
        sunday: true,
        startDate: "2024-01-01",
        endDate: "2099-12-31",
      },
    ]);
    const today = container.networkCatalog.find(METRO)!.calendar().serviceDateOf(new Date()).value;
    await container.db
      .insert(scheduleExceptions)
      .values([{ scheduleId: "WD", feedId: FEED_ID, date: today, isActive: true }]);
    await container.db
      .insert(trips)
      .values([{ id: "T1", feedId: FEED_ID, routeId: "R1", scheduleId: "WD", headsign: "Xàtiva" }]);
    // GTFS next-day notation (25:xx) so the departure is always upcoming
    await container.db.insert(passingTimes).values([
      {
        tripId: "T1",
        stationId: "ST1",
        feedId: FEED_ID,
        arrivalTime: "25:00:00",
        departureTime: "25:00:00",
        sequence: 1,
      },
      {
        tripId: "T1",
        stationId: "ST2",
        feedId: FEED_ID,
        arrivalTime: "25:05:00",
        departureTime: "25:05:00",
        sequence: 2,
      },
    ]);
    await container.db
      .insert(fgvStationIds)
      .values([{ stationId: "ST1", feedId: LINK_FEED_ID, fgvStationId: 42 }]);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  const failures: Array<[string, () => FgvFetch]> = [
    ["HTTP 500", () => () => Promise.resolve(new Response("boom", { status: 500 }))],
    ["network error", () => () => Promise.reject(new TypeError("fetch failed"))],
    [
      "hung request",
      () => (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    ],
  ];

  for (const [label, makeFetch] of failures) {
    it(`should reply with the normal scheduled reply when FGV fails (${label})`, async () => {
      fgvFetch = makeFetch();

      await bot.handleUpdate(makeCommandUpdate("/salida Colón - Xàtiva"));

      expect(fgvCalls).toBeGreaterThan(0);
      expect(replies).toHaveLength(1);
      const reply = replies[0]!;
      expect(reply).toContain("🚇 <b>Colón → Xàtiva</b>");
      expect(reply).toContain("🕒 <b>01:00</b>");
      expect(reply).toContain("→ Xàtiva");
      expect(reply).not.toContain("📡");
      expect(reply).not.toContain("❌");
    });
  }
});
