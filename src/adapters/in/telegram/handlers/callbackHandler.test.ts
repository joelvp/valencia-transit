import { describe, it, expect, mock, beforeAll } from "bun:test";
import { callbackHandler } from "./callbackHandler";
import { LiveRetryScheduler } from "@/adapters/in/telegram/LiveRetryScheduler";
import { makeFavorites, asFavorites } from "./favoritesTestSupport";
import { initI18n } from "@/adapters/in/telegram/i18n";
import type { SearchResult } from "@/core/application/query/SearchNextDepartures";
import type { GetLineStationsResult } from "@/core/application/query/GetLineStations";

const noRetry = {
  scheduler: new LiveRetryScheduler(
    { intervalSeconds: 30, maxAttempts: 4, maxConcurrent: 20 },
    async () => false,
  ),
  stationNameOf: async (id: string) => id,
};
const mockEventBus = { publish: mock(() => Promise.resolve()) };
const mockChangeUserLanguage = { execute: mock(() => Promise.resolve()) };

function makeStation(name: string) {
  return { name: { value: name }, id: { value: name.toLowerCase() } };
}

function makeDeparture(hours: number, minutes: number, lineName: string, minutesRemaining: number) {
  return {
    departureTime: { hours, minutes },
    lineName,
    minutesRemaining,
    headsign: null,
    lineColor: null,
    durationMinutes: null,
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
    line: { id: { value: lineId } } as GetLineStationsResult["line"],
    stations: [
      { id: "ST1", name: "Rafelbunyol", sequence: 1, latitude: 39.59, longitude: -0.34 },
      { id: "ST2", name: "Almàssera", sequence: 2, latitude: 39.52, longitude: -0.35 },
      { id: "ST3", name: "Aeroport", sequence: 3, latitude: 39.48, longitude: -0.43 },
    ],
  };
}

function makeDepartureResult(originName: string, destName: string): SearchResult {
  return {
    type: "departures",
    data: {
      origin: makeStation(originName),
      destination: makeStation(destName),
      departures: [makeDeparture(14, 23, "3", 4)],
      searchedAt: new Date(),
      firstTomorrow: null,
      routeLineName: null,
    },
  } as unknown as SearchResult;
}

function makeNoMoreTodayResult(originName: string, destName: string): SearchResult {
  return {
    type: "no_more_today",
    origin: makeStation(originName),
    destination: makeStation(destName),
    firstTomorrow: {
      departureTime: { hours: 5, minutes: 42 },
      lineName: "3",
      minutesRemaining: 0,
      headsign: null,
      lineColor: null,
      durationMinutes: null,
    },
    routeLineName: null,
  } as unknown as SearchResult;
}

function makeDisambiguationResult(): SearchResult {
  return {
    type: "disambiguation",
    field: "origin",
    candidates: [makeStation("Xàtiva"), makeStation("Xúquer")],
    otherName: "Colón",
  } as unknown as SearchResult;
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

    const ctx = makeCtx("sw|d|Colón|Xàtiva");
    const handler = callbackHandler(
      mockUseCase as never,
      makeNoopGetLineStations() as never,
      mockEventBus,
      mock(() => Promise.resolve()),
      mockChangeUserLanguage as never,
      noRetry,
      asFavorites(makeFavorites()),
    );
    await handler(ctx as never);

    expect(mockUseCase.execute).toHaveBeenCalledWith("Xàtiva", "Colón", expect.any(Date), {
      channel: "telegram",
      userId: TEST_USER_ID,
      traceId: "test-request-id",
      mode: "wizard",
    });
  });

  it("should call execute with originName=parts[2] and destinationName=parts[3] for field 'o'", async () => {
    const mockUseCase = {
      execute: mock(() => Promise.resolve(makeDepartureResult("Xàtiva", "Colón"))),
    };

    const ctx = makeCtx("d|o|Xàtiva|Colón");
    const handler = callbackHandler(
      mockUseCase as never,
      makeNoopGetLineStations() as never,
      mockEventBus,
      mock(() => Promise.resolve()),
      mockChangeUserLanguage as never,
      noRetry,
      asFavorites(makeFavorites()),
    );
    await handler(ctx as never);

    expect(mockUseCase.execute).toHaveBeenCalledWith("Xàtiva", "Colón", expect.any(Date), {
      channel: "telegram",
      userId: TEST_USER_ID,
      traceId: "test-request-id",
      mode: "command",
    });
  });

  it("should call execute with originName=parts[3] and destinationName=parts[2] for field 'd'", async () => {
    const mockUseCase = {
      execute: mock(() => Promise.resolve(makeDepartureResult("Colón", "Xàtiva"))),
    };

    const ctx = makeCtx("d|d|Xàtiva|Colón");
    const handler = callbackHandler(
      mockUseCase as never,
      makeNoopGetLineStations() as never,
      mockEventBus,
      mock(() => Promise.resolve()),
      mockChangeUserLanguage as never,
      noRetry,
      asFavorites(makeFavorites()),
    );
    await handler(ctx as never);

    expect(mockUseCase.execute).toHaveBeenCalledWith("Colón", "Xàtiva", expect.any(Date), {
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

    const ctx = makeCtx("d|o|Xàtiva|Colón");
    const handler = callbackHandler(
      mockUseCase as never,
      makeNoopGetLineStations() as never,
      mockEventBus,
      mock(() => Promise.resolve()),
      mockChangeUserLanguage as never,
      noRetry,
      asFavorites(makeFavorites()),
    );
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

    const ctx = makeCtx("d|o|Xàtiva|Colón");
    const handler = callbackHandler(
      mockUseCase as never,
      makeNoopGetLineStations() as never,
      mockEventBus,
      mock(() => Promise.resolve()),
      mockChangeUserLanguage as never,
      noRetry,
      asFavorites(makeFavorites()),
    );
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

  it("should edit message with new disambiguation keyboard when result is still ambiguous", async () => {
    const mockUseCase = {
      execute: mock(() => Promise.resolve(makeDisambiguationResult())),
    };

    const ctx = makeCtx("d|o|X|Colón");
    const handler = callbackHandler(
      mockUseCase as never,
      makeNoopGetLineStations() as never,
      mockEventBus,
      mock(() => Promise.resolve()),
      mockChangeUserLanguage as never,
      noRetry,
      asFavorites(makeFavorites()),
    );
    await handler(ctx as never);

    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith();
    expect(ctx.editMessageText).toHaveBeenCalledTimes(1);
    const [text, opts] = ctx.editMessageText.mock.calls[0] as unknown as [
      string,
      { parse_mode: string; reply_markup: unknown },
    ];
    expect(text).toContain("Varias estaciones");
    expect(opts.parse_mode).toBe("HTML");
    expect(opts.reply_markup).toBeDefined();
  });

  it("should answerCallbackQuery with errInvalidData and not call execute when callback data is missing", async () => {
    const mockUseCase = { execute: mock(() => Promise.resolve()) };

    const ctx = makeCtx("bad_data");
    const handler = callbackHandler(
      mockUseCase as never,
      makeNoopGetLineStations() as never,
      mockEventBus,
      mock(() => Promise.resolve()),
      mockChangeUserLanguage as never,
      noRetry,
      asFavorites(makeFavorites()),
    );
    await handler(ctx as never);

    expect(mockUseCase.execute).not.toHaveBeenCalled();
    expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1);
    const [opts] = ctx.answerCallbackQuery.mock.calls[0] as unknown as [{ text: string }];
    expect(opts.text).toBeDefined();
  });

  it("should return early without calling execute when callbackQuery data is undefined", async () => {
    const mockUseCase = { execute: mock(() => Promise.resolve()) };

    const ctx = makeCtx(undefined);
    const handler = callbackHandler(
      mockUseCase as never,
      makeNoopGetLineStations() as never,
      mockEventBus,
      mock(() => Promise.resolve()),
      mockChangeUserLanguage as never,
      noRetry,
      asFavorites(makeFavorites()),
    );
    await handler(ctx as never);

    expect(mockUseCase.execute).not.toHaveBeenCalled();
    expect(ctx.answerCallbackQuery).not.toHaveBeenCalled();
    expect(ctx.editMessageText).not.toHaveBeenCalled();
  });

  it("should answerCallbackQuery with errUnknown when use case throws", async () => {
    const mockUseCase = {
      execute: mock(() => Promise.reject(new Error("unexpected failure"))),
    };

    const ctx = makeCtx("d|o|Xàtiva|Colón");
    const handler = callbackHandler(
      mockUseCase as never,
      makeNoopGetLineStations() as never,
      mockEventBus,
      mock(() => Promise.resolve()),
      mockChangeUserLanguage as never,
      noRetry,
      asFavorites(makeFavorites()),
    );
    await handler(ctx as never);

    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith();
    expect(ctx.editMessageText).toHaveBeenCalledTimes(1);
    const [text] = ctx.editMessageText.mock.calls[0] as unknown as [string];
    expect(text).toContain("Error");
  });

  it("should call getLineStations and reply with station list for li|3", async () => {
    const mockUseCase = { execute: mock(() => Promise.resolve()) };
    const mockGetLineStations = {
      execute: mock(() => Promise.resolve(makeGetLineStationsResult("3"))),
    };

    const ctx = makeCtx("li|3");
    const handler = callbackHandler(
      mockUseCase as never,
      mockGetLineStations as never,
      mockEventBus,
      mock(() => Promise.resolve()),
      mockChangeUserLanguage as never,
      noRetry,
      asFavorites(makeFavorites()),
    );
    await handler(ctx as never);

    expect(mockGetLineStations.execute).toHaveBeenCalledWith("3", {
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
    const handler = callbackHandler(
      mockUseCase as never,
      mockGetLineStations as never,
      mockEventBus,
      mock(() => Promise.resolve()),
      mockChangeUserLanguage as never,
      noRetry,
      asFavorites(makeFavorites()),
    );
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
      const ctx = makeRefreshCtx("rf|xàtiva|colón");
      const handler = callbackHandler(
        mockUseCase as never,
        makeNoopGetLineStations() as never,
        mockEventBus,
        mock(() => Promise.resolve()),
        mockChangeUserLanguage as never,
        noRetry,
        asFavorites(makeFavorites()),
      );

      await handler(ctx as never);

      expect(mockUseCase.execute).toHaveBeenCalledWith("xàtiva", "colón", expect.any(Date), {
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
      const handler = callbackHandler(
        mockUseCase as never,
        makeNoopGetLineStations() as never,
        mockEventBus,
        mock(() => Promise.resolve()),
        mockChangeUserLanguage as never,
        noRetry,
        asFavorites(makeFavorites()),
      );
      const first = makeRefreshCtx("rf|xàtiva|colón");
      const second = makeRefreshCtx("rf|xàtiva|colón");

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
      const ctx = makeCtx("sw|d|Colón|Xàtiva");
      const handler = callbackHandler(
        mockUseCase as never,
        makeNoopGetLineStations() as never,
        mockEventBus,
        mock(() => Promise.resolve()),
        mockChangeUserLanguage as never,
        noRetry,
        asFavorites(makeFavorites()),
      );

      await handler(ctx as never);

      const [, extra] = ctx.editMessageText.mock.calls[0] as unknown as [
        string,
        { reply_markup: { inline_keyboard: { callback_data: string }[][] } },
      ];
      expect(extra.reply_markup.inline_keyboard[0]![0]!.callback_data).toBe("rf|xàtiva|colón");
    });
  });
});
