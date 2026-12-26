import { describe, it, expect, mock, beforeAll } from "bun:test";
import { InMemoryConversationStore } from "@/adapters/in/telegram/conversation/InMemoryConversationStore";
import { callbackHandler } from "./callbackHandler";
import { LiveRetryScheduler } from "@/adapters/in/telegram/LiveRetryScheduler";
import { makeFavorites, asFavorites } from "./favoritesTestSupport";
import { initI18n } from "@/adapters/in/telegram/i18n";
import type { GetNextDeparturesResult } from "@/core/application/query/GetNextDepartures";
import type { DepartureView } from "@/core/application/query/DepartureView";
import type { GetLineStationsResult } from "@/core/application/query/GetLineStations";

const conversations = new InMemoryConversationStore(60_000);

const noRetry = {
  scheduler: new LiveRetryScheduler(
    {
      intervalSeconds: 30,
      notYetIntervalSeconds: 60,
      firstIntervalSeconds: 30,
      notYetMaxAttempts: 4,
      maxAttempts: 4,
      maxConcurrent: 20,
    },
    async () => false,
  ),
};
const mockEventBus = { publish: mock(() => Promise.resolve()) };
const mockChangeUserLanguage = { execute: mock(() => Promise.resolve()) };

const IDS: Record<string, string> = { Colón: "20", Xàtiva: "194" };

function makeStation(name: string) {
  return { name, id: IDS[name]!, network: "metrovalencia" };
}

function makeDeparture(time: string, line: string, minutesRemaining: number): DepartureView {
  return {
    time,
    line: { id: line, key: `metrovalencia:${line}`, color: null },
    minutesRemaining,
    headsign: null,
    durationMinutes: null,
    source: "scheduled",
  };
}

function makeCtx(data: string | undefined) {
  return {
    chat: { id: 1 },
    callbackQuery: data !== undefined ? { data } : undefined,
    answerCallbackQuery: mock(() => Promise.resolve()),
    editMessageText: mock(() => Promise.resolve()),
    reply: mock(() => Promise.resolve()),
    requestId: "test-request-id",
    userId: TEST_USER_ID,
    lang: "es",
  };
}

function makeNoopGetLineStations() {
  return { execute: mock(() => Promise.resolve(null)) };
}

function makeGetLineStationsResult(lineId: string): GetLineStationsResult {
  return {
    line: {
      id: { code: lineId, value: `metrovalencia:${lineId}` },
    } as GetLineStationsResult["line"],
    stations: [
      { id: "ST1", name: "Rafelbunyol", sequence: 1, latitude: 39.59, longitude: -0.34 },
      { id: "ST2", name: "Almàssera", sequence: 2, latitude: 39.52, longitude: -0.35 },
      { id: "ST3", name: "Aeroport", sequence: 3, latitude: 39.48, longitude: -0.43 },
    ],
  };
}

function makeDepartureResult(originName: string, destName: string): GetNextDeparturesResult {
  return {
    type: "departures",
    origin: makeStation(originName),
    destination: makeStation(destName),
    departures: [makeDeparture("14:23", "3", 4)],
    searchedAt: new Date(),
    liveDown: false,
    liveAnswered: false,
    firstTomorrow: null,
    lineId: null,
    timezone: "Europe/Madrid",
  };
}

function makeNoMoreTodayResult(originName: string, destName: string): GetNextDeparturesResult {
  return {
    type: "no_more_today",
    origin: makeStation(originName),
    destination: makeStation(destName),
    firstTomorrow: makeDeparture("05:42", "3", 0),
    lineId: null,
    timezone: "Europe/Madrid",
  };
}

const TEST_USER_ID = "550e8400-e29b-41d4-a716-446655440000";

describe("callbackHandler", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it("should search in wizard mode when the destination is picked in the wizard", async () => {
    const mockUseCase = {
      execute: mock(() => Promise.resolve(makeDepartureResult("Xàtiva", "Colón"))),
    };

    const ctx = makeCtx("sw|d|20|194");
    const handler = callbackHandler({
      getNextDepartures: mockUseCase as never,
      getLineStations: makeNoopGetLineStations() as never,
      getStationDepartures: {} as never,
      eventBus: mockEventBus,
      setCommandsForChat: mock(() => Promise.resolve()),
      changeUserLanguage: mockChangeUserLanguage as never,
      refresh: noRetry,
      favorites: asFavorites(makeFavorites()),
      conversations,
      contactEmail: "privacy@example.com",
    });
    await handler(ctx as never);

    expect(mockUseCase.execute).toHaveBeenCalledWith("194", "20", expect.any(Date), {
      channel: "telegram",
      userId: TEST_USER_ID,
      traceId: "test-request-id",
      mode: "wizard",
    });
  });

  it("should search from the picked candidate to the carried destination id for field 'o'", async () => {
    const mockUseCase = {
      execute: mock(() => Promise.resolve(makeDepartureResult("Xàtiva", "Colón"))),
    };

    const ctx = makeCtx("d|o|194|20");
    const handler = callbackHandler({
      getNextDepartures: mockUseCase as never,
      getLineStations: makeNoopGetLineStations() as never,
      getStationDepartures: {} as never,
      eventBus: mockEventBus,
      setCommandsForChat: mock(() => Promise.resolve()),
      changeUserLanguage: mockChangeUserLanguage as never,
      refresh: noRetry,
      favorites: asFavorites(makeFavorites()),
      conversations,
      contactEmail: "privacy@example.com",
    });
    await handler(ctx as never);

    expect(mockUseCase.execute).toHaveBeenCalledWith("194", "20", expect.any(Date), {
      channel: "telegram",
      userId: TEST_USER_ID,
      traceId: "test-request-id",
      mode: "command",
    });
  });

  it("should search from the carried origin id to the picked candidate for field 'd'", async () => {
    const mockUseCase = {
      execute: mock(() => Promise.resolve(makeDepartureResult("Colón", "Xàtiva"))),
    };

    const ctx = makeCtx("d|d|194|20");
    const handler = callbackHandler({
      getNextDepartures: mockUseCase as never,
      getLineStations: makeNoopGetLineStations() as never,
      getStationDepartures: {} as never,
      eventBus: mockEventBus,
      setCommandsForChat: mock(() => Promise.resolve()),
      changeUserLanguage: mockChangeUserLanguage as never,
      refresh: noRetry,
      favorites: asFavorites(makeFavorites()),
      conversations,
      contactEmail: "privacy@example.com",
    });
    await handler(ctx as never);

    expect(mockUseCase.execute).toHaveBeenCalledWith("20", "194", expect.any(Date), {
      channel: "telegram",
      userId: TEST_USER_ID,
      traceId: "test-request-id",
      mode: "command",
    });
  });

  it("should edit message with formatted departures on happy path", async () => {
    const mockUseCase = {
      execute: mock(() => Promise.resolve(makeDepartureResult("Xàtiva", "Colón"))),
    };

    const ctx = makeCtx("d|o|194|20");
    const handler = callbackHandler({
      getNextDepartures: mockUseCase as never,
      getLineStations: makeNoopGetLineStations() as never,
      getStationDepartures: {} as never,
      eventBus: mockEventBus,
      setCommandsForChat: mock(() => Promise.resolve()),
      changeUserLanguage: mockChangeUserLanguage as never,
      refresh: noRetry,
      favorites: asFavorites(makeFavorites()),
      conversations,
      contactEmail: "privacy@example.com",
    });
    await handler(ctx as never);

    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith();
    expect(ctx.editMessageText).toHaveBeenCalledTimes(1);
    const [text, opts] = ctx.editMessageText.mock.calls[0] as unknown as [
      string,
      { parse_mode: string },
    ];
    expect(text).toContain("Xàtiva");
    expect(text).toContain("Colón");
    expect(opts.parse_mode).toBe("HTML");
  });

  it("should edit message with no more today format when result is no_more_today", async () => {
    const mockUseCase = {
      execute: mock(() => Promise.resolve(makeNoMoreTodayResult("Xàtiva", "Colón"))),
    };

    const ctx = makeCtx("d|o|194|20");
    const handler = callbackHandler({
      getNextDepartures: mockUseCase as never,
      getLineStations: makeNoopGetLineStations() as never,
      getStationDepartures: {} as never,
      eventBus: mockEventBus,
      setCommandsForChat: mock(() => Promise.resolve()),
      changeUserLanguage: mockChangeUserLanguage as never,
      refresh: noRetry,
      favorites: asFavorites(makeFavorites()),
      conversations,
      contactEmail: "privacy@example.com",
    });
    await handler(ctx as never);

    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith();
    expect(ctx.editMessageText).toHaveBeenCalledTimes(1);
    const [text, opts] = ctx.editMessageText.mock.calls[0] as unknown as [
      string,
      { parse_mode: string },
    ];
    expect(text).toContain("No hay más salidas hoy");
    expect(opts.parse_mode).toBe("HTML");
  });

  it("should edit the message with the no-connection text when the stations are not connected", async () => {
    const mockUseCase = {
      execute: mock(() =>
        Promise.resolve({
          type: "not_connected",
          origin: makeStation("Xàtiva"),
          destination: makeStation("Colón"),
        }),
      ),
    };

    const ctx = makeCtx("d|o|194|20");
    const handler = callbackHandler({
      getNextDepartures: mockUseCase as never,
      getLineStations: makeNoopGetLineStations() as never,
      getStationDepartures: {} as never,
      eventBus: mockEventBus,
      setCommandsForChat: mock(() => Promise.resolve()),
      changeUserLanguage: mockChangeUserLanguage as never,
      refresh: noRetry,
      favorites: asFavorites(makeFavorites()),
      conversations,
      contactEmail: "privacy@example.com",
    });
    await handler(ctx as never);

    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith();
    const [text] = ctx.editMessageText.mock.calls[0] as unknown as [string];
    expect(text).toContain("Xàtiva");
    expect(text).toContain("Colón");
  });

  it("should remember the picked origin id and ask for the destination for sw|o", async () => {
    const mockUseCase = { execute: mock(() => Promise.resolve()) };
    const ctx = makeCtx("sw|o|194");
    const handler = callbackHandler({
      getNextDepartures: mockUseCase as never,
      getLineStations: makeNoopGetLineStations() as never,
      getStationDepartures: {} as never,
      eventBus: mockEventBus,
      setCommandsForChat: mock(() => Promise.resolve()),
      changeUserLanguage: mockChangeUserLanguage as never,
      refresh: noRetry,
      favorites: asFavorites(makeFavorites()),
      conversations,
      contactEmail: "privacy@example.com",
    });
    await handler(ctx as never);

    expect(conversations.get(1)).toEqual({ step: "awaiting_destination", originId: "194" });
    expect(mockUseCase.execute).not.toHaveBeenCalled();
    expect(ctx.editMessageText).toHaveBeenCalledTimes(1);
  });

  it("should offer the pending destination candidates after sw|o when both names were ambiguous", async () => {
    const mockUseCase = { execute: mock(() => Promise.resolve()) };
    conversations.set(1, {
      step: "choosing_origin",
      destinationCandidates: [
        { id: "10", network: "metrovalencia", name: "Colón" },
        { id: "11", network: "metrovalencia", name: "Colón Sud" },
      ],
    });
    const ctx = makeCtx("sw|o|194");
    const handler = callbackHandler({
      getNextDepartures: mockUseCase as never,
      getLineStations: makeNoopGetLineStations() as never,
      getStationDepartures: {} as never,
      eventBus: mockEventBus,
      setCommandsForChat: mock(() => Promise.resolve()),
      changeUserLanguage: mockChangeUserLanguage as never,
      refresh: noRetry,
      favorites: asFavorites(makeFavorites()),
      conversations,
      contactEmail: "privacy@example.com",
    });
    await handler(ctx as never);

    expect(conversations.get(1)).toBeUndefined();
    expect(mockUseCase.execute).not.toHaveBeenCalled();
    const [, options] = ctx.editMessageText.mock.calls[0] as unknown as [
      string,
      { reply_markup: { inline_keyboard: { callback_data: string }[][] } },
    ];
    expect(options.reply_markup.inline_keyboard.flat().map((b) => b.callback_data)).toEqual([
      "sw|d|10|194",
      "sw|d|11|194",
    ]);
  });

  it("should answerCallbackQuery with errInvalidData and not call execute when callback data is missing", async () => {
    const mockUseCase = { execute: mock(() => Promise.resolve()) };

    const ctx = makeCtx("bad_data");
    const handler = callbackHandler({
      getNextDepartures: mockUseCase as never,
      getLineStations: makeNoopGetLineStations() as never,
      getStationDepartures: {} as never,
      eventBus: mockEventBus,
      setCommandsForChat: mock(() => Promise.resolve()),
      changeUserLanguage: mockChangeUserLanguage as never,
      refresh: noRetry,
      favorites: asFavorites(makeFavorites()),
      conversations,
      contactEmail: "privacy@example.com",
    });
    await handler(ctx as never);

    expect(mockUseCase.execute).not.toHaveBeenCalled();
    expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1);
    const [opts] = ctx.answerCallbackQuery.mock.calls[0] as unknown as [{ text: string }];
    expect(opts.text).toBeDefined();
  });

  it("should return early without calling execute when callbackQuery data is undefined", async () => {
    const mockUseCase = { execute: mock(() => Promise.resolve()) };

    const ctx = makeCtx(undefined);
    const handler = callbackHandler({
      getNextDepartures: mockUseCase as never,
      getLineStations: makeNoopGetLineStations() as never,
      getStationDepartures: {} as never,
      eventBus: mockEventBus,
      setCommandsForChat: mock(() => Promise.resolve()),
      changeUserLanguage: mockChangeUserLanguage as never,
      refresh: noRetry,
      favorites: asFavorites(makeFavorites()),
      conversations,
      contactEmail: "privacy@example.com",
    });
    await handler(ctx as never);

    expect(mockUseCase.execute).not.toHaveBeenCalled();
    expect(ctx.answerCallbackQuery).not.toHaveBeenCalled();
    expect(ctx.editMessageText).not.toHaveBeenCalled();
  });

  it("should answerCallbackQuery with errUnknown when use case throws", async () => {
    const mockUseCase = {
      execute: mock(() => Promise.reject(new Error("unexpected failure"))),
    };

    const ctx = makeCtx("d|o|194|20");
    const handler = callbackHandler({
      getNextDepartures: mockUseCase as never,
      getLineStations: makeNoopGetLineStations() as never,
      getStationDepartures: {} as never,
      eventBus: mockEventBus,
      setCommandsForChat: mock(() => Promise.resolve()),
      changeUserLanguage: mockChangeUserLanguage as never,
      refresh: noRetry,
      favorites: asFavorites(makeFavorites()),
      conversations,
      contactEmail: "privacy@example.com",
    });
    await handler(ctx as never);

    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith();
    expect(ctx.editMessageText).toHaveBeenCalledTimes(1);
    const [text] = ctx.editMessageText.mock.calls[0] as unknown as [string];
    expect(text).toContain("Error");
  });

  it("should call getLineStations and reply with station list for li|metrovalencia:3", async () => {
    const mockUseCase = { execute: mock(() => Promise.resolve()) };
    const mockGetLineStations = {
      execute: mock(() => Promise.resolve(makeGetLineStationsResult("3"))),
    };

    const ctx = makeCtx("li|metrovalencia:3");
    const handler = callbackHandler({
      getNextDepartures: mockUseCase as never,
      getLineStations: mockGetLineStations as never,
      getStationDepartures: {} as never,
      eventBus: mockEventBus,
      setCommandsForChat: mock(() => Promise.resolve()),
      changeUserLanguage: mockChangeUserLanguage as never,
      refresh: noRetry,
      favorites: asFavorites(makeFavorites()),
      conversations,
      contactEmail: "privacy@example.com",
    });
    await handler(ctx as never);

    expect(mockGetLineStations.execute).toHaveBeenCalledWith("metrovalencia:3", {
      channel: "telegram",
      userId: TEST_USER_ID,
      traceId: "test-request-id",
    });
    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith();
    expect(ctx.reply).toHaveBeenCalledTimes(1);
    const [text, opts] = ctx.reply.mock.calls[0] as unknown as [string, { parse_mode: string }];
    expect(text).toContain("L3");
    expect(text).toContain("Rafelbunyol");
    expect(text).toContain("Aeroport");
    expect(opts.parse_mode).toBe("HTML");
  });

  it("should answerCallbackQuery with errLineNotFound when getLineStations returns null", async () => {
    const mockUseCase = { execute: mock(() => Promise.resolve()) };
    const mockGetLineStations = {
      execute: mock(() => Promise.resolve(null)),
    };

    const ctx = makeCtx("li|unknown");
    const handler = callbackHandler({
      getNextDepartures: mockUseCase as never,
      getLineStations: mockGetLineStations as never,
      getStationDepartures: {} as never,
      eventBus: mockEventBus,
      setCommandsForChat: mock(() => Promise.resolve()),
      changeUserLanguage: mockChangeUserLanguage as never,
      refresh: noRetry,
      favorites: asFavorites(makeFavorites()),
      conversations,
      contactEmail: "privacy@example.com",
    });
    await handler(ctx as never);

    expect(mockGetLineStations.execute).toHaveBeenCalledWith("unknown", {
      channel: "telegram",
      userId: TEST_USER_ID,
      traceId: "test-request-id",
    });
    expect(ctx.reply).not.toHaveBeenCalled();
    expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1);
    const [opts] = ctx.answerCallbackQuery.mock.calls[0] as unknown as [{ text: string }];
    expect(opts.text).toBeDefined();
  });
  describe("refresh button", () => {
    function makeRefreshCtx(data: string) {
      return {
        ...makeCtx(data),
        callbackQuery: { data, message: { message_id: 9 } },
      };
    }

    it("should route rf| callbacks to a refresh that edits the pressed message", async () => {
      const mockUseCase = {
        execute: mock(() => Promise.resolve(makeDepartureResult("Xàtiva", "Colón"))),
      };
      const ctx = makeRefreshCtx("rf|194|20");
      const handler = callbackHandler({
        getNextDepartures: mockUseCase as never,
        getLineStations: makeNoopGetLineStations() as never,
        getStationDepartures: {} as never,
        eventBus: mockEventBus,
        setCommandsForChat: mock(() => Promise.resolve()),
        changeUserLanguage: mockChangeUserLanguage as never,
        refresh: noRetry,
        favorites: asFavorites(makeFavorites()),
        conversations,
        contactEmail: "privacy@example.com",
      });

      await handler(ctx as never);

      expect(mockUseCase.execute).toHaveBeenCalledWith("194", "20", expect.any(Date), {
        channel: "telegram",
        userId: TEST_USER_ID,
        traceId: "test-request-id",
        mode: "refresh",
      });
      expect(ctx.editMessageText).toHaveBeenCalledTimes(1);
    });

    it("should ignore a second press on the same message within 5 seconds", async () => {
      const mockUseCase = {
        execute: mock(() => Promise.resolve(makeDepartureResult("Xàtiva", "Colón"))),
      };
      const handler = callbackHandler({
        getNextDepartures: mockUseCase as never,
        getLineStations: makeNoopGetLineStations() as never,
        getStationDepartures: {} as never,
        eventBus: mockEventBus,
        setCommandsForChat: mock(() => Promise.resolve()),
        changeUserLanguage: mockChangeUserLanguage as never,
        refresh: noRetry,
        favorites: asFavorites(makeFavorites()),
        conversations,
        contactEmail: "privacy@example.com",
      });
      const first = makeRefreshCtx("rf|194|20");
      const second = makeRefreshCtx("rf|194|20");

      await handler(first as never);
      await handler(second as never);

      expect(mockUseCase.execute).toHaveBeenCalledTimes(1);
      expect(second.editMessageText).not.toHaveBeenCalled();
      expect(second.answerCallbackQuery).toHaveBeenCalledTimes(1);
    });

    it("should add the refresh button to results rendered from callbacks", async () => {
      const mockUseCase = {
        execute: mock(() => Promise.resolve(makeDepartureResult("Xàtiva", "Colón"))),
      };
      const ctx = makeCtx("sw|d|20|194");
      const handler = callbackHandler({
        getNextDepartures: mockUseCase as never,
        getLineStations: makeNoopGetLineStations() as never,
        getStationDepartures: {} as never,
        eventBus: mockEventBus,
        setCommandsForChat: mock(() => Promise.resolve()),
        changeUserLanguage: mockChangeUserLanguage as never,
        refresh: noRetry,
        favorites: asFavorites(makeFavorites()),
        conversations,
        contactEmail: "privacy@example.com",
      });

      await handler(ctx as never);

      const [, extra] = ctx.editMessageText.mock.calls[0] as unknown as [
        string,
        { reply_markup: { inline_keyboard: { callback_data: string }[][] } },
      ];
      expect(extra.reply_markup.inline_keyboard[0]![0]!.callback_data).toBe("rf|194|20");
    });
  });

  describe("routing of former dedicated registrations", () => {
    const makeHandler = () =>
      callbackHandler({
        getNextDepartures: { execute: mock(() => Promise.resolve()) } as never,
        getLineStations: makeNoopGetLineStations() as never,
        getStationDepartures: {} as never,
        eventBus: mockEventBus,
        setCommandsForChat: mock(() => Promise.resolve()),
        changeUserLanguage: mockChangeUserLanguage as never,
        refresh: noRetry,
        favorites: asFavorites(makeFavorites()),
        conversations,
        contactEmail: "privacy@example.com",
      });

    it("should drop the pending conversation on the cancel button", async () => {
      conversations.set(1, { step: "awaiting_origin" });
      const ctx = { ...makeCtx("cx"), editMessageText: mock(() => Promise.resolve()) };

      await makeHandler()(ctx as never);

      expect(conversations.get(1)).toBeUndefined();
      expect(ctx.reply).toHaveBeenCalledTimes(1);
    });

    it("should open the settings screen picked", async () => {
      const ctx = makeCtx("set|lang");

      await makeHandler()(ctx as never);

      expect((ctx.reply.mock.calls[0] as unknown as [string])[0]).toContain("idioma");
    });

    it("should reject an unknown language", async () => {
      const ctx = makeCtx("lang|fr");

      await makeHandler()(ctx as never);

      expect(mockChangeUserLanguage.execute).not.toHaveBeenCalled();
      expect(ctx.answerCallbackQuery).toHaveBeenCalledWith({ text: "Datos inválidos" });
    });
  });
});
