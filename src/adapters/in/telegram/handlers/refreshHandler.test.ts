import { describe, it, expect, mock, beforeAll, setSystemTime, afterEach } from "bun:test";
import { createRefreshDebounce, handleRefreshCallback } from "./refreshHandler";
import { initI18n } from "@/adapters/in/telegram/i18n";

beforeAll(async () => {
  await initI18n();
});

afterEach(() => setSystemTime());

function makeData() {
  return {
    type: "departures" as const,
    origin: { id: "20", name: "Colón" },
    destination: { id: "194", name: "Xàtiva" },
    departures: [
      {
        time: "14:23",
        minutesRemaining: 4,
        line: { id: "3", color: null },
        headsign: null,
        durationMinutes: null,
        source: "live" as const,
      },
    ],
    firstTomorrow: null,
    lineId: null,
    searchedAt: new Date(),
  };
}

function makeCtx(messageId: number | null = 9) {
  return {
    chat: { id: 7 },
    lang: "es",
    userId: "u1",
    requestId: "r1",
    callbackQuery: { message: messageId === null ? undefined : { message_id: messageId } },
    answerCallbackQuery: mock(() => Promise.resolve()),
    editMessageText: mock(() => Promise.resolve()),
    api: { editMessageText: mock(() => Promise.resolve()) },
  };
}

function makeRefresh() {
  return {
    scheduler: {
      cancel: mock(() => undefined),
      canStart: mock(() => Promise.resolve(false)),
      start: mock(() => undefined),
    },
  };
}

const noDebounce = () => false;

async function press(
  ctx: ReturnType<typeof makeCtx>,
  result: unknown,
  options: {
    action?: Parameters<typeof handleRefreshCallback>[1];
    debounce?: (key: string) => boolean;
  } = {},
) {
  const useCase = { execute: mock(() => Promise.resolve(result)) };
  const refresh = makeRefresh();
  await handleRefreshCallback(
    ctx as never,
    options.action ?? { type: "refresh", originId: "20", destinationId: "194" },
    { useCase, scheduler: refresh.scheduler } as never,
    options.debounce ?? noDebounce,
  );
  return { useCase, refresh };
}

describe("handleRefreshCallback", () => {
  it("should re-run the search with refresh mode and edit the same message with the button", async () => {
    const ctx = makeCtx();

    const { useCase, refresh } = await press(ctx, makeData());

    expect(useCase.execute).toHaveBeenCalledWith("20", "194", expect.any(Date), {
      channel: "telegram",
      userId: "u1",
      traceId: "r1",
      mode: "refresh",
    });
    expect(refresh.scheduler.cancel).toHaveBeenCalledWith(7);
    expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1);
    const [text, extra] = ctx.editMessageText.mock.calls[0] as unknown as [
      string,
      { reply_markup: { inline_keyboard: { callback_data: string }[][] } },
    ];
    expect(text).toMatch(/🔄 Actualizado \d{2}:\d{2}/);
    expect(extra.reply_markup.inline_keyboard[0]![0]!.callback_data).toBe("rf|20|194");
  });

  it("should ignore Telegram's 'message is not modified' error", async () => {
    const ctx = makeCtx();
    ctx.editMessageText = mock(() => Promise.reject(new Error("message is not modified")));

    await press(ctx, makeData());

    expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1);
    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith();
  });

  it("should edit to the no-more-today text without a button when service ended", async () => {
    const ctx = makeCtx();

    await press(ctx, {
      type: "no_more_today",
      origin: makeData().origin,
      destination: makeData().destination,
      firstTomorrow: null,
      lineId: null,
    });

    const [text, extra] = ctx.editMessageText.mock.calls[0] as unknown as [string, object];
    expect(text).toContain("Colón → Xàtiva");
    expect(extra).toEqual({ parse_mode: "HTML" });
  });

  it("should answer with an error toast and keep the message when the search fails", async () => {
    const ctx = makeCtx();
    const useCase = { execute: mock(() => Promise.reject(new Error("db down"))) };

    const refresh = makeRefresh();
    await handleRefreshCallback(
      ctx as never,
      { type: "refresh", originId: "20", destinationId: "194" },
      { useCase, scheduler: refresh.scheduler } as never,
      noDebounce,
    );

    expect(ctx.editMessageText).not.toHaveBeenCalled();
    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith({
      text: "❌ Error inesperado. Inténtalo de nuevo más tarde.",
    });
  });

  it("should edit to the invalid-data text when a station no longer exists", async () => {
    const ctx = makeCtx();

    await press(
      ctx,
      { type: "station_not_found", stationId: "999" },
      { action: { type: "refresh", originId: "20", destinationId: "999" } },
    );

    expect(ctx.editMessageText).toHaveBeenCalledWith("Datos inválidos");
  });

  it("should only answer when the refresh is debounced", async () => {
    const ctx = makeCtx();

    const { useCase, refresh } = await press(ctx, null, { debounce: () => true });

    expect(useCase.execute).not.toHaveBeenCalled();
    expect(refresh.scheduler.cancel).not.toHaveBeenCalled();
    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith();
  });

  it("should reject a missing message", async () => {
    const ctx = makeCtx(null);
    const { useCase } = await press(ctx, null);

    expect(useCase.execute).not.toHaveBeenCalled();
    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith({ text: "Datos inválidos" });
  });
});

describe("createRefreshDebounce", () => {
  it("should block the same message for 5 seconds and allow it afterwards", () => {
    setSystemTime(new Date("2026-12-13T10:00:00Z"));
    const isDebounced = createRefreshDebounce();

    expect(isDebounced("7:9")).toBe(false);
    expect(isDebounced("7:9")).toBe(true);
    expect(isDebounced("7:10")).toBe(false);

    setSystemTime(new Date("2026-12-13T10:00:05Z"));
    expect(isDebounced("7:9")).toBe(false);
  });
});
