import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { initI18n } from "@/adapters/in/telegram/i18n";
import type { Update, BotFullInfo } from "grammy/types";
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
import {
  stations,
  routes,
  lines,
  lineStations,
  schedules,
  scheduleExceptions,
  trips,
  passingTimes,
} from "@/adapters/out/persistence/drizzle/schema";
import { METRO } from "tests/helpers/network";

const FEED_ID = "metrovalencia";

function makeCommandUpdate(text: string, chatId = 1, languageCode?: string): Update {
  return {
    update_id: 1,
    message: {
      message_id: 1,
      date: Math.floor(Date.now() / 1000),
      chat: { id: chatId, type: "private", first_name: "Test" },
      from: { id: chatId, is_bot: false, first_name: "Test", language_code: languageCode },
      text,
      entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0]!.length }],
    },
  };
}

function makeCallbackUpdate(data: string, chatId = 1): Update {
  const from = { id: chatId, is_bot: false, first_name: "Test" };
  return {
    update_id: 3,
    callback_query: {
      id: "cb1",
      from,
      chat_instance: "ci",
      data,
      message: {
        message_id: 5,
        date: Math.floor(Date.now() / 1000),
        chat: { id: chatId, type: "private", first_name: "Test" },
        from: { id: 123456789, is_bot: true, first_name: "TestBot" },
        text: "pick",
      },
    },
  };
}

function makeTextUpdate(text: string, chatId = 1): Update {
  return {
    update_id: 2,
    message: {
      message_id: 2,
      date: Math.floor(Date.now() / 1000),
      chat: { id: chatId, type: "private", first_name: "Test" },
      from: { id: chatId, is_bot: false, first_name: "Test" },
      text,
    },
  };
}

const CONVERSATION_TTL_MS = 60_000;

describe("TelegramBot E2E", () => {
  const clock = { now: Date.now() };
  let container: Container;
  let bot: TelegramBot;
  let replies: string[];
  let apiCalls: { method: string; payload: unknown }[];

  beforeAll(async () => {
    await initI18n();
    container = createContainer();

    const getNextDepartures = new GetNextDepartures(
      container.stationDirectory,
      container.lineCatalog,
      container.timetableQuery,
      container.networkCatalog,
      container.eventBus,
    );
    const getStationDepartures = new GetStationDepartures(
      container.stationDirectory,
      container.lineCatalog,
      container.timetableQuery,
      container.networkCatalog,
      container.eventBus,
    );
    const resolveStation = new ResolveStation(container.stationDirectory, container.eventBus);
    const listLines = new ListLines(
      container.lineCatalog,
      container.stationDirectory,
      container.eventBus,
    );
    const getLineStations = new GetLineStations(
      container.lineCatalog,
      container.stationDirectory,
      container.eventBus,
    );
    const fakeBotInfo = {
      id: 123456789,
      is_bot: true,
      first_name: "TestBot",
      username: "testbot",
      can_join_groups: true,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
    } as BotFullInfo;

    const changeUserLanguage = new ChangeUserLanguage(
      container.userRepository,
      container.transactionManager,
      container.eventBus,
    );

    bot = new TelegramBot({
      token: "fake-token-for-testing",
      useCases: {
        resolveStation,
        getNextDepartures,
        getStationDepartures,
        listLines,
        getLineStations,
        identifyUser: new IdentifyUser(
          container.userRepository,
          container.transactionManager,
          container.eventBus,
        ),
        changeUserLanguage,
      },
      support: {
        refresh: {
          scheduler: new LiveRetryScheduler(container.publicConfig.liveRetry, async () => false),
        },
        favorites: createFavorites(container),
      },
      conversations: new InMemoryConversationStore(CONVERSATION_TTL_MS, () => clock.now),
      eventBus: container.eventBus,
      contactEmail: container.publicConfig.contactEmail,
      admin: { chatId: "999", liveRoute: undefined, timezone: "Europe/Madrid" },
      options: { botInfo: fakeBotInfo, disableRateLimit: true },
    });

    replies = [];
    bot["bot"].api.config.use((_prev, method, payload) => {
      apiCalls.push({ method, payload });
      if (method === "sendMessage") {
        replies.push((payload as { text: string }).text);
      }
      return Promise.resolve({ ok: true, result: true } as never);
    });
  });

  beforeEach(async () => {
    await clearDatabase(container.db);
    replies = [];
    apiCalls = [];
    clock.now = Date.now();

    // Stations: ST1 "Colón", ST2 "Xàtiva", ST3 "Àngel Guimerà"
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
      {
        id: "ST3",
        feedId: FEED_ID,
        name: "Àngel Guimerà",
        latitude: 39.4661,
        longitude: -0.381,
        transportTypes: ["metro"],
      },
    ]);

    // Lines (commercial): one commercial line, two operational routes (one per direction)
    await container.db
      .insert(lines)
      .values([
        { id: "1", feedId: FEED_ID, name: "Línia 1", transportType: "metro", color: "FEC601" },
      ]);

    // Routes (operational): one per direction, linked to commercial line "1"
    await container.db.insert(routes).values([
      { id: "R1", feedId: FEED_ID, transportType: "metro", lineId: "1" },
      { id: "R2", feedId: FEED_ID, transportType: "metro", lineId: "1" },
    ]);

    await container.db.insert(lineStations).values([
      { lineId: "1", stationId: "ST2", feedId: FEED_ID, sequence: 1 },
      { lineId: "1", stationId: "ST1", feedId: FEED_ID, sequence: 2 },
    ]);

    // Schedule: active every day, wide date range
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

    // Madrid civil date, same as departureHandler — the UTC day would flake near midnight.
    const today = container.networkCatalog.find(METRO)!.calendar().serviceDateOf(new Date()).value;
    await container.db
      .insert(scheduleExceptions)
      .values([{ scheduleId: "WD", feedId: FEED_ID, date: today, isActive: true }]);

    // Trips: T1 on route R1 (Xàtiva→Colón), T2 on route R2 (Colón→Xàtiva)
    await container.db.insert(trips).values([
      { id: "T1", feedId: FEED_ID, routeId: "R1", scheduleId: "WD", headsign: "Colón" },
      { id: "T2", feedId: FEED_ID, routeId: "R2", scheduleId: "WD", headsign: "Xàtiva" },
    ]);

    // Passing times using GTFS next-day notation (25:xx) so they are always "next"
    await container.db.insert(passingTimes).values([
      {
        tripId: "T1",
        stationId: "ST2",
        feedId: FEED_ID,
        arrivalTime: "25:00:00",
        departureTime: "25:00:00",
        sequence: 1,
      },
      {
        tripId: "T1",
        stationId: "ST1",
        feedId: FEED_ID,
        arrivalTime: "25:05:00",
        departureTime: "25:05:00",
        sequence: 2,
      },
      {
        tripId: "T2",
        stationId: "ST1",
        feedId: FEED_ID,
        arrivalTime: "25:10:00",
        departureTime: "25:10:00",
        sequence: 1,
      },
      {
        tripId: "T2",
        stationId: "ST2",
        feedId: FEED_ID,
        arrivalTime: "25:15:00",
        departureTime: "25:15:00",
        sequence: 2,
      },
    ]);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  it("should reply with formatted departures for /salida Xàtiva Colón", async () => {
    await bot.handleUpdate(makeCommandUpdate("/salida Xàtiva - Colón"));

    expect(replies).toHaveLength(1);
    const reply = replies[0]!;

    // Header with origin → destination and duration
    expect(reply).toContain("🚇 <b>Xàtiva → Colón</b>");
    expect(reply).toContain("(~5 min)");

    // Próximas salidas label
    expect(reply).toContain("Próximas salidas:");

    // Departure row: time, line color emoji, line name, headsign
    expect(reply).toContain("01:00");
    expect(reply).toContain("🟡");
    expect(reply).toContain("→ Colón");
  });

  it("should attach a refresh button that edits the same message with the update time", async () => {
    await bot.handleUpdate(makeCommandUpdate("/salida Xàtiva - Colón"));
    const sent = apiCalls.find((c) => c.method === "sendMessage")!.payload as {
      reply_markup: { inline_keyboard: { text: string; callback_data: string }[][] };
    };
    const button = sent.reply_markup.inline_keyboard[0]![0]!;

    await bot.handleUpdate(makeCallbackUpdate(button.callback_data));

    expect(button.text).toBe("🔄 Actualizar");
    expect(button.callback_data).toBe("rf|metrovalencia:ST2|metrovalencia:ST1");
    const edit = apiCalls.find((c) => c.method === "editMessageText")!.payload as { text: string };
    expect(edit.text).toContain("Xàtiva → Colón");
    expect(edit.text).toMatch(/🔄 Actualizado \d{2}:\d{2}/);
  });

  it("should save a searched journey as favourite, list it in /favoritos and reopen it", async () => {
    type Markup = { inline_keyboard: { text: string; callback_data: string }[][] };
    await bot.handleUpdate(makeCommandUpdate("/salida Xàtiva - Colón"));
    const sent = apiCalls.find((c) => c.method === "sendMessage")!.payload as {
      reply_markup: Markup;
    };
    const save = sent.reply_markup.inline_keyboard[1]![0]!;
    expect(save.text).toContain("⭐");
    expect(save.callback_data).toBe("fv|s|metrovalencia:ST2|metrovalencia:ST1");

    await bot.handleUpdate(makeCallbackUpdate(save.callback_data));
    const edit = apiCalls.find((c) => c.method === "editMessageReplyMarkup")!.payload as {
      reply_markup: Markup;
    };
    const saved = edit.reply_markup.inline_keyboard[1]![0]!;
    expect(saved.text).toContain("✅");
    expect(saved.callback_data).toBe("fv|r|metrovalencia:ST2|metrovalencia:ST1");

    apiCalls = [];
    await bot.handleUpdate(makeCommandUpdate("/favoritos"));
    const list = apiCalls.find((c) => c.method === "sendMessage")!.payload as {
      text: string;
      reply_markup: Markup;
    };
    expect(list.text).toContain("Tus favoritos");
    const go = list.reply_markup.inline_keyboard[0]![0]!;
    expect(go.text).toBe("Xàtiva → Colón");
    expect(go.callback_data).toBe("go|metrovalencia:ST2|metrovalencia:ST1");

    apiCalls = [];
    await bot.handleUpdate(makeCallbackUpdate(go.callback_data));
    const reply = apiCalls.find((c) => c.method === "sendMessage")!.payload as { text: string };
    expect(reply.text).toContain("🚇 <b>Xàtiva → Colón</b>");
    expect(reply.text).toContain("01:00");
  });

  describe("favourites v2", () => {
    type Markup = { inline_keyboard: { text: string; callback_data: string }[][] };
    type Sent = { text: string; reply_markup?: Markup };

    const sentMessages = (): Sent[] =>
      apiCalls.filter((c) => c.method === "sendMessage").map((c) => c.payload as Sent);
    const lastEdit = (): Sent =>
      apiCalls.filter((c) => c.method === "editMessageText").at(-1)!.payload as Sent;
    const buttons = (m: Sent) => m.reply_markup!.inline_keyboard.flat();

    async function saveFavorite(origin: string, destination: string, text: string) {
      await bot.handleUpdate(makeTextUpdate(text));
      await bot.handleUpdate(makeCallbackUpdate(`fv|s|${origin}|${destination}`));
    }

    it("should suggest saving on the 3rd search of the same journey, once", async () => {
      for (let i = 0; i < 4; i++) await bot.handleUpdate(makeTextUpdate("Xàtiva - Colón"));

      const msgs = sentMessages();
      expect(msgs).toHaveLength(4);
      expect(msgs[1]!.text).not.toContain("💡");
      expect(msgs[2]!.text).toContain("💡");
      expect(msgs[3]!.text).not.toContain("💡");
    });

    it("should answer the return button with the reverse journey in a new message", async () => {
      await bot.handleUpdate(makeTextUpdate("Xàtiva - Colón"));
      const back = buttons(sentMessages()[0]!).find((b) => b.callback_data.startsWith("rv|"))!;
      expect(back.callback_data).toBe("rv|metrovalencia:ST2|metrovalencia:ST1");

      apiCalls = [];
      await bot.handleUpdate(makeCallbackUpdate(back.callback_data));

      const msgs = sentMessages();
      expect(msgs).toHaveLength(1);
      expect(msgs[0]!.text).toContain("🚇 <b>Colón → Xàtiva</b>");
    });

    it("should rename a favourite via the edit submenu and show it in the list and Buscar", async () => {
      await saveFavorite("metrovalencia:ST2", "metrovalencia:ST1", "Xàtiva - Colón");

      await bot.handleUpdate(makeCallbackUpdate("fvl|e"));
      await bot.handleUpdate(makeCallbackUpdate("fve|metrovalencia:ST2|metrovalencia:ST1"));
      await bot.handleUpdate(makeCallbackUpdate("fvn|metrovalencia:ST2|metrovalencia:ST1"));
      apiCalls = [];
      await bot.handleUpdate(makeTextUpdate("Casa"));

      await bot.handleUpdate(makeCommandUpdate("/favoritos"));
      const list = sentMessages().at(-1)!;
      expect(buttons(list).map((b) => b.text)).toContain("Casa");

      apiCalls = [];
      await bot.handleUpdate(makeTextUpdate("🔎 Buscar"));
      const search = sentMessages().at(-1)!;
      const go = buttons(search).find((b) => b.text === "⭐ Casa")!;
      expect(go.callback_data).toBe("go|metrovalencia:ST2|metrovalencia:ST1");
    });

    it("should move the second favourite first with the move-up button", async () => {
      await saveFavorite("metrovalencia:ST2", "metrovalencia:ST1", "Xàtiva - Colón");
      await saveFavorite("metrovalencia:ST1", "metrovalencia:ST2", "Colón - Xàtiva");

      await bot.handleUpdate(makeCallbackUpdate("fvl|e"));
      const before = buttons(lastEdit()).map((b) => b.text);
      expect(before[0]).toContain("Xàtiva → Colón");

      await bot.handleUpdate(makeCallbackUpdate("fvu|metrovalencia:ST1|metrovalencia:ST2"));

      const after = buttons(lastEdit()).map((b) => b.text);
      expect(after[0]).toContain("Colón → Xàtiva");
      expect(after[1]).toContain("Xàtiva → Colón");
    });
  });

  it("should reply with station not found for /salida Desconocida Colón", async () => {
    await bot.handleUpdate(makeCommandUpdate("/salida Desconocida - Colón"));

    expect(replies).toHaveLength(1);
    expect(replies[0]!).toContain("❌ Estación no encontrada");
  });

  it("should reply with usage hint for /salida with no args", async () => {
    await bot.handleUpdate(makeCommandUpdate("/salida"));

    expect(replies).toHaveLength(1);
    expect(replies[0]!).toContain("Desde dónde");
  });

  describe("conversation TTL", () => {
    it("should treat a journey typed after the TTL as a fresh message, not as the origin step", async () => {
      await bot.handleUpdate(makeTextUpdate("🔎 Search"));
      expect(replies[0]!).toContain("Desde dónde");
      replies = [];

      clock.now += CONVERSATION_TTL_MS;
      await bot.handleUpdate(makeTextUpdate("Xàtiva - Colón"));

      expect(replies).toHaveLength(1);
      expect(replies[0]!).toContain("🚇 <b>Xàtiva → Colón</b>");
      expect(replies[0]!).not.toContain("Hasta dónde");
    });

    it("should still use the pending step just before the TTL", async () => {
      await bot.handleUpdate(makeTextUpdate("🔎 Search"));
      replies = [];

      clock.now += CONVERSATION_TTL_MS - 1;
      await bot.handleUpdate(makeTextUpdate("Xàtiva"));

      expect(replies).toHaveLength(1);
      expect(replies[0]!).toContain("Hasta dónde");
      expect(replies[0]!).not.toContain("Próximas salidas");
    });

    it("should not take a journey typed after the TTL as the favourite name", async () => {
      await bot.handleUpdate(makeTextUpdate("Xàtiva - Colón"));
      await bot.handleUpdate(makeCallbackUpdate("fv|s|metrovalencia:ST2|metrovalencia:ST1"));
      await bot.handleUpdate(makeCallbackUpdate("fve|metrovalencia:ST2|metrovalencia:ST1"));
      await bot.handleUpdate(makeCallbackUpdate("fvn|metrovalencia:ST2|metrovalencia:ST1"));
      replies = [];

      clock.now += CONVERSATION_TTL_MS;
      await bot.handleUpdate(makeTextUpdate("Xàtiva - Colón"));

      expect(replies).toHaveLength(1);
      expect(replies[0]!).toContain("Próximas salidas");
    });
  });

  it("should start the search flow when the Buscar button is pressed in any language", async () => {
    await bot.handleUpdate(makeTextUpdate("🔎 Search"));

    expect(replies).toHaveLength(1);
    expect(replies[0]!).toContain("Desde dónde");
  });

  describe("station board", () => {
    type Sent = {
      text: string;
      reply_markup?: { inline_keyboard: { text: string; callback_data: string }[][] };
    };
    const sent = (): Sent[] =>
      apiCalls.filter((c) => c.method === "sendMessage").map((c) => c.payload as Sent);

    it("should ask for a station and show its board from the Estación button", async () => {
      await bot.handleUpdate(makeTextUpdate("🔎 Estación"));
      expect(replies[0]!).toContain("¿Qué estación?");

      await bot.handleUpdate(makeTextUpdate("xativa"));

      const board = sent().at(-1)!;
      expect(board.text).toContain("🚉 <b>Xàtiva</b>");
      expect(board.reply_markup!.inline_keyboard.flat().map((b) => b.callback_data)).toEqual([
        "sb|r|metrovalencia:ST2",
        "fs|s|metrovalencia:ST2",
      ]);
    });

    it("should offer all departures of the origin while asking for the destination", async () => {
      await bot.handleUpdate(makeTextUpdate("🧭 Trayecto"));
      await bot.handleUpdate(makeTextUpdate("Colón"));

      const ask = sent().at(-1)!;
      expect(ask.text).toContain("¿Hasta dónde?");
      expect(ask.reply_markup!.inline_keyboard.flat().map((b) => b.callback_data)).toEqual([
        "sb|o|metrovalencia:ST1",
      ]);
    });

    it("should open the board from a button, replacing the message", async () => {
      await bot.handleUpdate(makeCallbackUpdate("sb|o|metrovalencia:ST1"));

      const edit = apiCalls.find((c) => c.method === "editMessageText")!.payload as Sent;
      expect(edit.text).toContain("🚉 <b>Colón</b>");
    });

    it("should save a station and open it in one tap from Estación and Favoritos", async () => {
      const buttons = (m: Sent) => m.reply_markup!.inline_keyboard.flat();
      const lastEdit = () =>
        apiCalls.filter((c) => c.method === "editMessageText").at(-1)!.payload as Sent;

      await bot.handleUpdate(makeCallbackUpdate("fs|s|metrovalencia:ST2"));
      const toggled = apiCalls.find((c) => c.method === "editMessageReplyMarkup")!.payload as Sent;
      expect(buttons(toggled)[1]).toEqual({
        text: "✅ Guardado",
        callback_data: "fs|r|metrovalencia:ST2",
      });

      await bot.handleUpdate(makeTextUpdate("🔎 Estación"));
      expect(buttons(sent().at(-1)!)[0]).toEqual({
        text: "⭐ Xàtiva",
        callback_data: "sb|o|metrovalencia:ST2",
      });
      await bot.handleUpdate(makeCallbackUpdate("sb|o|metrovalencia:ST2"));
      expect(buttons(lastEdit()).map((b) => b.callback_data)).toContain("fs|r|metrovalencia:ST2");

      await bot.handleUpdate(makeCommandUpdate("/favoritos"));
      expect(buttons(sent().at(-1)!)[0]).toEqual({
        text: "🚉 Xàtiva",
        callback_data: "sg|metrovalencia:ST2",
      });
      await bot.handleUpdate(makeCallbackUpdate("sg|metrovalencia:ST2"));
      expect(sent().at(-1)!.text).toContain("🚉 <b>Xàtiva</b>");

      await bot.handleUpdate(makeCallbackUpdate("fs|l|metrovalencia:ST2"));
      expect(lastEdit().text).toContain("Aún no tienes favoritos");
    });
  });

  it("should open the settings screen from the Ajustes button", async () => {
    await bot.handleUpdate(makeTextUpdate("⚙️ Ajustes"));

    expect(replies).toHaveLength(1);
    expect(replies[0]!).toContain("Ajustes");
  });

  it("should reply with help text for /help", async () => {
    await bot.handleUpdate(makeCommandUpdate("/help"));

    expect(replies).toHaveLength(1);
    const reply = replies[0]!;
    expect(reply).toContain("Trayecto");
    expect(reply).toContain("Nou d'Octubre a Xàtiva");
  });

  it("should reply with same departures for free-text 'Xàtiva - Colón' as for /salida command", async () => {
    await bot.handleUpdate(makeCommandUpdate("/salida Xàtiva - Colón"));
    const commandReply = replies[0]!;
    replies = [];

    await bot.handleUpdate(makeTextUpdate("Xàtiva - Colón"));
    const freeTextReply = replies[0]!;

    expect(replies).toHaveLength(1);
    expect(freeTextReply).toContain("🚇 <b>Xàtiva → Colón</b>");
    expect(freeTextReply).toContain("Próximas salidas:");
    expect(freeTextReply).toContain("01:00");
    expect(freeTextReply).toContain("🟡");
    expect(freeTextReply).toBe(commandReply);
  });

  it("should answer /help in English to a new user whose client language is en", async () => {
    await bot.handleUpdate(makeCommandUpdate("/help", 1, "en"));

    expect(replies[0]!).toContain("Or use the buttons below");
  });

  it("should answer /help in Spanish to a new user with an unsupported client language", async () => {
    await bot.handleUpdate(makeCommandUpdate("/help", 1, "fr"));

    expect(replies[0]!).toContain("O usa los botones de abajo");
    expect(replies[0]!).not.toContain("Or use the buttons below");
  });

  it("should keep the language chosen via the picker for the next replies", async () => {
    await bot.handleUpdate(makeCommandUpdate("/help", 1, "es"));
    await bot.handleUpdate(makeCallbackUpdate("lang|en"));
    replies = [];

    await bot.handleUpdate(makeCommandUpdate("/help", 1, "es"));

    expect(replies[0]!).toContain("Or use the buttons below");
  });
});
