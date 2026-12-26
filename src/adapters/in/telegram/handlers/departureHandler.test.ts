import { describe, it, expect, mock, beforeEach, beforeAll } from "bun:test";
import { InMemoryConversationStore } from "@/adapters/in/telegram/conversation/InMemoryConversationStore";
import { departureHandler } from "./departureHandler";
import type { GetNextDeparturesResult } from "@/core/application/query/GetNextDepartures";
import type { ResolveStationResult } from "@/core/application/query/ResolveStation";
import type { DepartureView } from "@/core/application/query/DepartureView";
import { LiveRetryScheduler } from "@/adapters/in/telegram/LiveRetryScheduler";
import { makeFavorites, asFavorites } from "./favoritesTestSupport";
import { initI18n } from "@/adapters/in/telegram/i18n";

const conversations = new InMemoryConversationStore(60_000);

const noRetry = new LiveRetryScheduler(
  {
    intervalSeconds: 30,
    notYetIntervalSeconds: 60,
    firstIntervalSeconds: 30,
    notYetMaxAttempts: 4,
    maxAttempts: 4,
    maxConcurrent: 20,
  },
  async () => false,
);

const STATION_IDS: Record<string, string> = {
  Xàtiva: "194",
  Colón: "20",
  "Àngel Guimerà": "7",
  Xúquer: "301",
};

const stationOf = (name: string) => ({ id: STATION_IDS[name]!, network: "metrovalencia", name });

function resolveByName(name: string): ResolveStationResult {
  return STATION_IDS[name] ? { type: "found", station: stationOf(name) } : { type: "not_found" };
}

function makeResolve(impl: (name: string) => ResolveStationResult = resolveByName) {
  return {
    execute: mock<(name: string, options?: unknown) => Promise<ResolveStationResult>>((name) =>
      Promise.resolve(impl(name)),
    ),
  };
}

const ambiguous = (...names: string[]): ResolveStationResult => ({
  type: "ambiguous",
  candidates: names.map(stationOf),
});

let chatIdCounter = 1000;

function makeCtx(text: string, chatId?: number) {
  const id = chatId ?? chatIdCounter++;
  return {
    chat: { id },
    message: { text },
    reply: mock(() => Promise.resolve()),
    requestId: "test-request-id",
    userId: TEST_USER_ID,
    lang: "es",
  };
}

function makeDeparture(
  time: string,
  lineId: string,
  minutesRemaining: number,
  headsign: string | null = null,
  color: string | null = null,
  durationMinutes: number | null = null,
  source: "live" | "scheduled" = "scheduled",
): DepartureView {
  return {
    time,
    line: { id: lineId, key: `metrovalencia:${lineId}`, color },
    minutesRemaining,
    headsign,
    durationMinutes,
    source,
  };
}

function departuresResult(
  originName: string,
  destName: string,
  departures: DepartureView[] = [],
): GetNextDeparturesResult {
  return {
    type: "departures",
    origin: stationOf(originName),
    destination: stationOf(destName),
    departures,
    firstTomorrow: null,
    lineId: null,
    timezone: "Europe/Madrid",
    searchedAt: new Date(),
    liveDown: false,
    liveAnswered: false,
  };
}

function makeSearch(result: GetNextDeparturesResult | Error = departuresResult("Xàtiva", "Colón")) {
  return {
    execute: mock<(...args: unknown[]) => Promise<GetNextDeparturesResult>>(() =>
      result instanceof Error ? Promise.reject(result) : Promise.resolve(result),
    ),
  };
}

function makeHandler(
  search: ReturnType<typeof makeSearch>,
  resolve = makeResolve(),
  scheduler: unknown = noRetry,
  favorites = makeFavorites(),
) {
  return departureHandler(
    resolve as never,
    search as never,
    scheduler as never,
    asFavorites(favorites),
    conversations,
    {} as never,
  );
}

const usage = (mode: string) => ({
  channel: "telegram",
  userId: TEST_USER_ID,
  traceId: "test-request-id",
  mode,
});

const replyOf = (ctx: ReturnType<typeof makeCtx>, call = 0) =>
  ctx.reply.mock.calls[call] as unknown as [string, ...unknown[]];

// grammY leaves a trailing empty row after the last `.row()`.
const keyboardOf = (ctx: ReturnType<typeof makeCtx>) =>
  (
    replyOf(ctx)[1] as {
      reply_markup: { inline_keyboard: { text: string; callback_data: string }[][] };
    }
  ).reply_markup.inline_keyboard.filter((row) => row.length > 0);

const TEST_USER_ID = "550e8400-e29b-41d4-a716-446655440000";

describe("departureHandler", () => {
  beforeAll(async () => {
    await initI18n();
  });

  beforeEach(() => {
    // Reset conversation state for a fresh chatId range each test
    for (let i = 1000; i < 2000; i++) {
      conversations.clear(i);
    }
  });

  it("should resolve both names, search by id and reply with formatted departures", async () => {
    const search = makeSearch(
      departuresResult("Xàtiva", "Colón", [
        makeDeparture("14:23", "3", 4, null, "DD052C", 8),
        makeDeparture("14:31", "5", 12, null, "008F71", 8),
      ]),
    );
    const resolve = makeResolve();

    const ctx = makeCtx("/salida Xàtiva - Colón");
    await makeHandler(search, resolve)(ctx as never);

    expect(search.execute).toHaveBeenCalledWith("194", "20", expect.any(Date), usage("command"));
    expect(resolve.execute.mock.calls[0]).toEqual([
      "Xàtiva",
      { ...usage("command"), channel: "telegram", role: "origin", mode: "command" },
    ]);
    expect(resolve.execute.mock.calls[1]![1]).toMatchObject({
      role: "destination",
      mode: "command",
      otherStationId: "194",
    });
    const response = replyOf(ctx)[0];
    expect(response).toContain("🚇 <b>Xàtiva → Colón</b>");
    expect(response).toContain("(~8 min)");
    expect(response).toContain("<b>14:23</b>");
    expect(response).toContain("<b>L3</b>");
    expect(response).toContain("🔴");
    expect(response).toContain("(4 min)");
  });

  it("should show the line colour emoji of a departure", async () => {
    const search = makeSearch(
      departuresResult("Xàtiva", "Colón", [makeDeparture("17:23", "4", 5, null, "014A99")]),
    );

    const ctx = makeCtx("/salida Xàtiva - Colón");
    await makeHandler(search)(ctx as never);

    const response = replyOf(ctx)[0];
    expect(response).toContain("🔵");
    expect(response).toContain("<b>17:23</b>");
    expect(response).toContain("<b>L4</b>");
    expect(response).toContain("(5 min)");
  });

  it("should show white circle emoji when line number is unknown", async () => {
    const search = makeSearch(
      departuresResult("Xàtiva", "Colón", [makeDeparture("10:00", "99", 2)]),
    );

    const ctx = makeCtx("/salida Xàtiva - Colón");
    await makeHandler(search)(ctx as never);

    expect(replyOf(ctx)[0]).toContain("⚪");
  });

  it("should not include duration suffix when durationMinutes is null", async () => {
    const search = makeSearch(
      departuresResult("Xàtiva", "Colón", [makeDeparture("14:23", "3", 4, null, "DD052C")]),
    );

    const ctx = makeCtx("/salida Xàtiva - Colón");
    await makeHandler(search)(ctx as never);

    const response = replyOf(ctx)[0];
    expect(response).toContain("🚇 <b>Xàtiva → Colón</b>");
    expect(response).not.toContain("~");
  });

  it("should search in text mode for a plain-text message without a command", async () => {
    const search = makeSearch();

    const ctx = makeCtx("Xàtiva - Colón", 1601);
    await makeHandler(search)(ctx as never);

    expect(search.execute).toHaveBeenCalledWith("194", "20", expect.any(Date), usage("text"));
  });

  it("should parse stations separated by ' - '", async () => {
    const search = makeSearch(departuresResult("Àngel Guimerà", "Colón"));
    const resolve = makeResolve();

    await makeHandler(search, resolve)(makeCtx("/salida Àngel Guimerà - Colón") as never);

    expect(resolve.execute.mock.calls.map((c) => c[0])).toEqual(["Àngel Guimerà", "Colón"]);
    expect(search.execute).toHaveBeenCalledWith("7", "20", expect.any(Date), usage("command"));
  });

  it("should parse stations separated by ' a '", async () => {
    const search = makeSearch(departuresResult("Àngel Guimerà", "Colón"));

    await makeHandler(search)(makeCtx("/salida Àngel Guimerà a Colón") as never);

    expect(search.execute).toHaveBeenCalledWith("7", "20", expect.any(Date), usage("command"));
  });

  it("should start conversational flow when /salida called with no args", async () => {
    const search = makeSearch();

    const ctx = makeCtx("/salida");
    await makeHandler(search)(ctx as never);

    expect(search.execute).not.toHaveBeenCalled();
    expect(replyOf(ctx)[0]).toContain("Desde dónde");
    expect(keyboardOf(ctx)).toEqual([[expect.objectContaining({ callback_data: "cx" })]]);
    expect(conversations.get(ctx.chat.id)?.step).toBe("awaiting_origin");
  });

  it("should reply with usage hint when only one word provided (command with single arg)", async () => {
    const search = makeSearch();

    const ctx = makeCtx("/salida Xàtiva");
    await makeHandler(search)(ctx as never);

    expect(replyOf(ctx)[0]).toContain("Valencia Transit");
    expect(search.execute).not.toHaveBeenCalled();
  });

  describe("conversational flow", () => {
    it("should reply stationNotFoundInFlow and stay in awaiting_origin when station not found", async () => {
      const chatId = 1500;
      conversations.set(chatId, { step: "awaiting_origin" });
      const search = makeSearch();

      const ctx = makeCtx("Desconocida", chatId);
      await makeHandler(search)(ctx as never);

      expect(search.execute).not.toHaveBeenCalled();
      expect(replyOf(ctx)[0]).toContain("No conozco ninguna estación");
      expect(keyboardOf(ctx)[0]?.[0]?.callback_data).toBe("cx");
      expect(conversations.get(chatId)?.step).toBe("awaiting_origin");
    });

    it("should offer origin candidates by id when several stations match", async () => {
      const chatId = 1501;
      conversations.set(chatId, { step: "awaiting_origin" });
      const search = makeSearch();

      const ctx = makeCtx("X", chatId);
      await makeHandler(
        search,
        makeResolve(() => ambiguous("Xàtiva", "Xúquer")),
      )(ctx as never);

      expect(search.execute).not.toHaveBeenCalled();
      expect(replyOf(ctx)[0]).toContain("Cuál querías decir");
      expect(keyboardOf(ctx)).toEqual([
        [{ text: "Xàtiva", callback_data: "sw|o|194" }],
        [{ text: "Xúquer", callback_data: "sw|o|301" }],
      ]);
      expect(conversations.get(chatId)?.step).toBe("awaiting_origin");
    });

    it("should store the origin id and ask for the destination when the origin is unique", async () => {
      const chatId = 1502;
      conversations.set(chatId, { step: "awaiting_origin" });
      const search = makeSearch();

      const ctx = makeCtx("Xàtiva", chatId);
      await makeHandler(search)(ctx as never);

      expect(search.execute).not.toHaveBeenCalled();
      expect(replyOf(ctx)[0]).toContain("Hasta dónde");
      expect(conversations.get(chatId)).toEqual({
        step: "awaiting_destination",
        originId: "194",
      });
    });

    it("should search by ids with wizard mode when the destination is unique", async () => {
      const chatId = 1504;
      conversations.set(chatId, { step: "awaiting_destination", originId: "194" });
      const search = makeSearch();

      await makeHandler(search)(makeCtx("Colón", chatId) as never);

      expect(search.execute).toHaveBeenCalledWith("194", "20", expect.any(Date), usage("wizard"));
    });

    it("should reply stationNotFoundInFlow and stay in awaiting_destination when station not found", async () => {
      const chatId = 1505;
      conversations.set(chatId, { step: "awaiting_destination", originId: "194" });
      const search = makeSearch();

      const ctx = makeCtx("Desconocida", chatId);
      await makeHandler(search)(ctx as never);

      expect(search.execute).not.toHaveBeenCalled();
      expect(replyOf(ctx)[0]).toContain("No conozco ninguna estación");
      expect(conversations.get(chatId)?.step).toBe("awaiting_destination");
    });

    it("should offer destination candidates carrying both ids", async () => {
      const chatId = 1508;
      conversations.set(chatId, { step: "awaiting_destination", originId: "194" });

      const ctx = makeCtx("X", chatId);
      await makeHandler(
        makeSearch(),
        makeResolve(() => ambiguous("Colón", "Xúquer")),
      )(ctx as never);

      expect(keyboardOf(ctx)).toEqual([
        [{ text: "Colón", callback_data: "sw|d|20|194" }],
        [{ text: "Xúquer", callback_data: "sw|d|301|194" }],
      ]);
    });

    it("should clear conversation state after search from awaiting_destination", async () => {
      const chatId = 1506;
      conversations.set(chatId, { step: "awaiting_destination", originId: "194" });
      const search = makeSearch();
      const handler = makeHandler(search);

      await handler(makeCtx("Colón", chatId) as never);

      // A second free-text message shows help, not a search
      await handler(makeCtx("something", chatId) as never);
      expect(search.execute).toHaveBeenCalledTimes(1);
    });

    it("should clear conversation state even when search throws an error", async () => {
      const chatId = 1507;
      conversations.set(chatId, { step: "awaiting_destination", originId: "194" });
      const search = makeSearch(new Error("db down"));
      const handler = makeHandler(search);

      const ctx = makeCtx("Colón", chatId);
      await handler(ctx as never);

      expect(replyOf(ctx)[0]).toContain("Error");
      await handler(makeCtx("something", chatId) as never);
      expect(search.execute).toHaveBeenCalledTimes(1);
    });
  });

  describe("unresolvable names", () => {
    it("should name the unknown origin", async () => {
      const search = makeSearch();

      const ctx = makeCtx("/salida Unknwon - Colón");
      await makeHandler(search)(ctx as never);

      expect(ctx.reply).toHaveBeenCalledWith("❌ Estación no encontrada: Unknwon");
      expect(search.execute).not.toHaveBeenCalled();
    });

    it("should name the unknown destination", async () => {
      const search = makeSearch();

      const ctx = makeCtx("/salida Xàtiva - Unknwon");
      await makeHandler(search)(ctx as never);

      expect(ctx.reply).toHaveBeenCalledWith("❌ Estación no encontrada: Unknwon");
      expect(search.execute).not.toHaveBeenCalled();
    });

    it("should show origin candidates with the resolved destination id", async () => {
      const search = makeSearch();
      const resolve = makeResolve((name) =>
        name === "X" ? ambiguous("Xàtiva", "Xúquer") : resolveByName(name),
      );

      const ctx = makeCtx("/salida X - Colón");
      await makeHandler(search, resolve)(ctx as never);

      const opts = replyOf(ctx)[1] as { parse_mode: string };
      expect(replyOf(ctx)[0]).toContain("Varias estaciones encontradas");
      expect(opts.parse_mode).toBe("HTML");
      expect(keyboardOf(ctx)).toEqual([
        [{ text: "Xàtiva", callback_data: "d|o|194|20" }],
        [{ text: "Xúquer", callback_data: "d|o|301|20" }],
      ]);
      expect(search.execute).not.toHaveBeenCalled();
    });

    it("should show destination candidates with the resolved origin id", async () => {
      const resolve = makeResolve((name) =>
        name === "X" ? ambiguous("Xàtiva", "Xúquer") : resolveByName(name),
      );

      const ctx = makeCtx("/salida Colón - X");
      await makeHandler(makeSearch(), resolve)(ctx as never);

      expect(keyboardOf(ctx)).toEqual([
        [{ text: "Xàtiva", callback_data: "d|d|194|20" }],
        [{ text: "Xúquer", callback_data: "d|d|301|20" }],
      ]);
    });

    it("should let the user pick the origin first when both names are ambiguous", async () => {
      const resolve = makeResolve(() => ambiguous("Xàtiva", "Xúquer"));

      const ctx = makeCtx("/salida X - X");
      await makeHandler(makeSearch(), resolve)(ctx as never);

      expect(keyboardOf(ctx)).toEqual([
        [{ text: "Xàtiva", callback_data: "sw|o|194" }],
        [{ text: "Xúquer", callback_data: "sw|o|301" }],
      ]);
      expect(conversations.get(ctx.chat.id)).toEqual({
        step: "choosing_origin",
        destinationCandidates: [
          { id: "194", network: "metrovalencia", name: "Xàtiva" },
          { id: "301", network: "metrovalencia", name: "Xúquer" },
        ],
      });
    });

    it("should keep every candidate button within Telegram's 64-byte callback limit", async () => {
      const longName = "Estació amb un nom extraordinàriament llarg que no cabria en un botó";
      STATION_IDS[longName] = "123456789012345678";
      const resolve = makeResolve((name) =>
        name === "X" ? ambiguous(longName, "Xàtiva") : resolveByName(name),
      );

      const ctx = makeCtx("/salida X - Colón");
      await makeHandler(makeSearch(), resolve)(ctx as never);
      delete STATION_IDS[longName];

      for (const row of keyboardOf(ctx)) {
        expect(Buffer.byteLength(row[0]!.callback_data)).toBeLessThanOrEqual(64);
      }
      expect(keyboardOf(ctx)[0]![0]!.callback_data).toBe("d|o|123456789012345678|20");
    });
  });

  describe("search outcomes", () => {
    const run = async (result: GetNextDeparturesResult) => {
      const ctx = makeCtx("/salida Xàtiva - Colón");
      await makeHandler(makeSearch(result))(ctx as never);
      return ctx;
    };

    it("should report stations that are not connected", async () => {
      const ctx = await run({
        type: "not_connected",
        origin: stationOf("Xàtiva"),
        destination: stationOf("Colón"),
      });

      expect(ctx.reply).toHaveBeenCalledWith("❌ No hay conexión entre Xàtiva y Colón");
    });

    it("should report no service between the stations", async () => {
      const ctx = await run({
        type: "no_service",
        origin: stationOf("Xàtiva"),
        destination: stationOf("Colón"),
      });

      expect(ctx.reply).toHaveBeenCalledWith("❌ No hay servicio activo en este momento");
    });

    it("should report no active service today", async () => {
      const ctx = await run({ type: "no_active_service", date: "2026-03-18" });

      expect(ctx.reply).toHaveBeenCalledWith("❌ No hay servicio activo en este momento");
    });

    it("should show no more trains today with the first departure tomorrow", async () => {
      const ctx = await run({
        type: "no_more_today",
        origin: stationOf("Xàtiva"),
        destination: stationOf("Colón"),
        firstTomorrow: makeDeparture("05:42", "3", 0, "Colón", "DD052C"),
        lineId: "3",
        timezone: "Europe/Madrid",
      });

      const response = replyOf(ctx)[0];
      expect(response).toContain("🚇 <b>Xàtiva → Colón</b>");
      expect(response).toContain("No hay más salidas hoy");
      expect(response).toContain("05:42");
      expect(response).toContain("Primera salida mañana");
    });

    it("should show no more trains without tomorrow when there is no service", async () => {
      const ctx = await run({
        type: "no_more_today",
        origin: stationOf("Xàtiva"),
        destination: stationOf("Colón"),
        firstTomorrow: null,
        lineId: null,
        timezone: "Europe/Madrid",
      });

      const response = replyOf(ctx)[0];
      expect(response).toContain("No hay más salidas hoy");
      expect(response).not.toContain("Primera salida mañana");
    });

    it("should answer with the unknown-error text when the search throws", async () => {
      const ctx = makeCtx("/salida Xàtiva - Colón");
      await makeHandler(makeSearch(new Error("db down")))(ctx as never);

      expect(replyOf(ctx)[0]).toContain("Error inesperado");
    });
  });

  describe("refresh button and live retry", () => {
    function makeSpyScheduler(canStart: boolean) {
      return {
        cancel: mock(() => undefined),
        canStart: mock(() => Promise.resolve(canStart)),
        start: mock(() => undefined),
      };
    }

    async function search(scheduler: ReturnType<typeof makeSpyScheduler>, source?: string) {
      const departure = {
        ...makeDeparture("14:23", "3", 4),
        source: source as DepartureView["source"],
      };
      const useCase = makeSearch(departuresResult("Xàtiva", "Colón", [departure]));
      const ctx = makeCtx("/salida Xàtiva - Colón");
      ctx.reply = mock(() => Promise.resolve({ message_id: 55 })) as never;
      await makeHandler(useCase, makeResolve(), scheduler)(ctx as never);
      return ctx.reply.mock.calls[0] as unknown as [
        string,
        { reply_markup: { inline_keyboard: { text: string; callback_data: string }[][] } },
      ];
    }

    it("should attach the refresh button with both station ids to the result", async () => {
      const [, extra] = await search(makeSpyScheduler(false), "live");

      expect(extra.reply_markup.inline_keyboard[0]![0]).toEqual({
        text: "🔄 Actualizar",
        callback_data: "rf|194|20",
      });
    });

    it("should cancel the chat's previous retry on every new search", async () => {
      const scheduler = makeSpyScheduler(false);

      await search(scheduler, "live");

      expect(scheduler.cancel).toHaveBeenCalled();
    });

    it("should show the waiting line and start a retry for a scheduled-only result", async () => {
      const scheduler = makeSpyScheduler(true);

      const [text] = await search(scheduler, "scheduled");

      expect(text).toContain("⏳ Buscando datos en directo…");
      expect(scheduler.start).toHaveBeenCalledTimes(1);
    });
  });

  it("should take the next text as the favourite name while awaiting it", async () => {
    const chatId = 1500;
    conversations.set(chatId, {
      step: "awaiting_favorite_name",
      originId: "20",
      destinationId: "194",
    });
    const search = makeSearch();
    const favorites = makeFavorites();
    const ctx = makeCtx("Casa");
    ctx.chat.id = chatId;

    await makeHandler(search, makeResolve(), noRetry, favorites)(ctx as never);

    expect(favorites.rename.execute.mock.calls[0]!.slice(1)).toEqual(["20", "194", "Casa"]);
    expect(search.execute).not.toHaveBeenCalled();
    expect(conversations.get(chatId)).toBeUndefined();
  });
});
