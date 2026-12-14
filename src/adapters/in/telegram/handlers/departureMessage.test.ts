import { describe, it, expect, mock, beforeAll } from "bun:test";
import {
  deliverDepartures,
  editIgnoringNotModified,
  editSender,
  isNotModifiedError,
  refreshCallbackData,
  replySender,
} from "./departureMessage";
import { initI18n, getT } from "@/adapters/in/telegram/i18n";
import type { RetryAttempt } from "@/adapters/in/telegram/LiveRetryScheduler";
import type { DepartureResult } from "@/core/application/query/SearchNextDepartures";

beforeAll(async () => {
  await initI18n();
});

const t = getT("es");

function departure(source: "live" | "scheduled") {
  return {
    departureTime: { hours: 14, minutes: 23 },
    lineName: "3",
    minutesRemaining: 4,
    headsign: null,
    lineColor: null,
    durationMinutes: null,
    source,
  };
}

function makeData(sources: ("live" | "scheduled")[]): DepartureResult {
  return {
    origin: { id: { value: "20" }, name: { value: "Colón" } },
    destination: { id: { value: "194" }, name: { value: "Xàtiva" } },
    departures: sources.map(departure),
    firstTomorrow: null,
    routeLineName: null,
    searchedAt: new Date(),
  } as unknown as DepartureResult;
}

function makeCtx(overrides: Record<string, unknown> = {}) {
  return {
    chat: { id: 7 },
    userId: "u1",
    requestId: "r1",
    reply: mock(() => Promise.resolve({ message_id: 42 })),
    editMessageText: mock(() => Promise.resolve()),
    callbackQuery: { message: { message_id: 9 } },
    api: { editMessageText: mock(() => Promise.resolve()) },
    ...overrides,
  };
}

function makeScheduler(canStart = true) {
  const started: RetryAttempt[] = [];
  return {
    started,
    scheduler: {
      canStart: mock(() => Promise.resolve(canStart)),
      start: mock((_chatId: number, attempt: RetryAttempt) => void started.push(attempt)),
    },
  };
}

function makeUseCase(result: unknown) {
  return { execute: mock(() => Promise.resolve(result)) };
}

async function deliver(
  ctx: ReturnType<typeof makeCtx>,
  data: DepartureResult,
  scheduler: ReturnType<typeof makeScheduler>["scheduler"],
  useCase = makeUseCase({ type: "departures", data }),
) {
  await deliverDepartures(
    ctx as never,
    { useCase: useCase as never, scheduler: scheduler as never },
    t,
    data,
    replySender(ctx as never),
  );
  return useCase;
}

const replyArgs = (ctx: ReturnType<typeof makeCtx>) =>
  (ctx.reply.mock.calls[0] as unknown as [
    string,
    { reply_markup: { inline_keyboard: never[][] } },
  ])!;

describe("deliverDepartures", () => {
  it("should attach a refresh button carrying both station ids", async () => {
    const ctx = makeCtx();

    await deliver(ctx, makeData(["live"]), makeScheduler().scheduler);

    const [, extra] = replyArgs(ctx);
    expect((extra.reply_markup.inline_keyboard[0] as unknown[])[0]).toEqual({
      text: "🔄 Actualizar",
      callback_data: "rf|20|194",
    });
  });

  it("should show Guardar for a journey that is not a favourite", async () => {
    const ctx = makeCtx();

    await deliver(ctx, makeData(["live"]), makeScheduler().scheduler);

    expect((replyArgs(ctx)[1].reply_markup.inline_keyboard[1] as unknown[])[0]).toEqual({
      text: "⭐ Guardar",
      callback_data: "fv|s|20|194",
    });
  });

  it("should show Guardado with a remove action for a favourite", async () => {
    const ctx = makeCtx();

    await deliverDepartures(
      ctx as never,
      {
        useCase: makeUseCase(null) as never,
        scheduler: makeScheduler().scheduler as never,
        isFavorite: async () => true,
      },
      t,
      makeData(["live"]),
      replySender(ctx as never),
    );

    expect((replyArgs(ctx)[1].reply_markup.inline_keyboard[1] as unknown[])[0]).toEqual({
      text: "✅ Guardado",
      callback_data: "fv|r|20|194",
    });
  });

  it("should fall back to Guardar when the favourite lookup fails", async () => {
    const ctx = makeCtx();

    await deliverDepartures(
      ctx as never,
      {
        useCase: makeUseCase(null) as never,
        scheduler: makeScheduler().scheduler as never,
        isFavorite: () => Promise.reject(new Error("db")),
      },
      t,
      makeData(["live"]),
      replySender(ctx as never),
    );

    expect((replyArgs(ctx)[1].reply_markup.inline_keyboard[1] as unknown[])[0]).toMatchObject({
      text: "⭐ Guardar",
    });
  });

  it("should lay out refresh and return on the first row", async () => {
    const ctx = makeCtx();

    await deliver(ctx, makeData(["live"]), makeScheduler().scheduler);

    expect(replyArgs(ctx)[1].reply_markup.inline_keyboard[0] as unknown[]).toEqual([
      { text: "🔄 Actualizar", callback_data: "rf|20|194" },
      { text: "🔁 Vuelta", callback_data: "rv|20|194" },
    ]);
  });

  it("should append the suggestion line only when asked to", async () => {
    const ctx = makeCtx();
    const deps = {
      useCase: makeUseCase(null) as never,
      scheduler: makeScheduler().scheduler as never,
    };
    const send = replySender(ctx as never);
    const saved = { isFavorite: false, suggestFavorite: true };

    await deliverDepartures(ctx as never, deps, t, makeData(["live"]), send, undefined, saved);
    await deliverDepartures(ctx as never, deps, t, makeData(["live"]), send);

    expect(replyArgs(ctx)[0]).toContain("💡 Lo buscas a menudo");
    expect((ctx.reply.mock.calls[1] as unknown as [string])[0]).not.toContain("💡");
  });

  it("should keep refresh callback data within 64 bytes for the longest real ids", () => {
    expect(Buffer.byteLength(refreshCallbackData("999", "999"))).toBeLessThanOrEqual(64);
  });

  it("should append the waiting line and start a retry for a scheduled-only result", async () => {
    const ctx = makeCtx();
    const { scheduler } = makeScheduler(true);

    await deliver(ctx, makeData(["scheduled"]), scheduler);

    expect(replyArgs(ctx)[0]).toContain("⏳ Buscando datos en directo…");
    expect(scheduler.canStart).toHaveBeenCalledWith("20");
    expect(scheduler.start).toHaveBeenCalledTimes(1);
    expect((scheduler.start.mock.calls[0] as unknown[])[0]).toBe(7);
  });

  it("should not retry when the result already has live data", async () => {
    const ctx = makeCtx();
    const { scheduler } = makeScheduler();

    await deliver(ctx, makeData(["live", "scheduled"]), scheduler);

    expect(replyArgs(ctx)[0]).not.toContain("⏳");
    expect(scheduler.start).not.toHaveBeenCalled();
  });

  it("should not retry when there are no departures", async () => {
    const ctx = makeCtx();
    const { scheduler } = makeScheduler();

    await deliver(ctx, makeData([]), scheduler);

    expect(scheduler.canStart).not.toHaveBeenCalled();
    expect(scheduler.start).not.toHaveBeenCalled();
  });

  it("should not show the waiting line when live is not possible or capacity is full", async () => {
    const ctx = makeCtx();
    const { scheduler } = makeScheduler(false);

    await deliver(ctx, makeData(["scheduled"]), scheduler);

    expect(replyArgs(ctx)[0]).not.toContain("⏳");
    expect(scheduler.start).not.toHaveBeenCalled();
  });

  it("should not start a retry when the message id is unknown", async () => {
    const ctx = makeCtx({ reply: mock(() => Promise.resolve(undefined)) });
    const { scheduler } = makeScheduler();

    await deliver(ctx, makeData(["scheduled"]), scheduler);

    expect(scheduler.start).not.toHaveBeenCalled();
  });

  it("should show the update time when one is given", async () => {
    const ctx = makeCtx();

    await deliverDepartures(
      ctx as never,
      { useCase: makeUseCase(null) as never, scheduler: makeScheduler().scheduler as never },
      t,
      makeData(["live"]),
      replySender(ctx as never),
      new Date("2026-12-13T17:42:00Z"),
    );

    expect(replyArgs(ctx)[0]).toContain("🔄 Actualizado 18:42");
  });

  it("should edit the pressed message when using the edit sender", async () => {
    const ctx = makeCtx();
    const { scheduler, started } = makeScheduler();

    await deliverDepartures(
      ctx as never,
      { useCase: makeUseCase(null) as never, scheduler: scheduler as never },
      t,
      makeData(["scheduled"]),
      editSender(ctx as never),
    );

    expect(ctx.editMessageText).toHaveBeenCalledTimes(1);
    expect(started).toHaveLength(1);
  });
});

describe("live retry attempt", () => {
  async function startRetry(
    result: unknown,
    ctx = makeCtx(),
  ): Promise<{
    attempt: RetryAttempt;
    ctx: ReturnType<typeof makeCtx>;
    useCase: ReturnType<typeof makeUseCase>;
  }> {
    const { scheduler, started } = makeScheduler();
    const useCase = await deliver(ctx, makeData(["scheduled"]), scheduler, makeUseCase(result));
    return { attempt: started[0]!, ctx, useCase };
  }

  const info = (isLast: boolean, cancelled = false) => ({ isLast, isCancelled: () => cancelled });
  const edited = (ctx: ReturnType<typeof makeCtx>) =>
    ctx.api.editMessageText.mock.calls[0] as unknown as [number, number, string, unknown];

  it("should edit the message without the waiting line and finish once live data arrives", async () => {
    const { attempt, ctx, useCase } = await startRetry({
      type: "departures",
      data: makeData(["live"]),
    });

    const outcome = await attempt(info(false));

    expect(outcome).toBe("done");
    expect(useCase.execute).toHaveBeenCalledWith("Colón", "Xàtiva", expect.any(Date), {
      channel: "telegram",
      userId: "u1",
      traceId: "r1",
      mode: "auto_refresh",
    });
    const [chatId, messageId, text] = edited(ctx);
    expect([chatId, messageId]).toEqual([7, 42]);
    expect(text).toContain("🔄 Actualizado");
    expect(text).not.toContain("⏳");
  });

  it("should keep waiting while there is still no live data", async () => {
    const { attempt, ctx } = await startRetry({
      type: "departures",
      data: makeData(["scheduled"]),
    });

    expect(await attempt(info(false))).toBe("pending");
    expect(edited(ctx)[2]).toContain("⏳");
  });

  it("should drop the waiting line on the last attempt", async () => {
    const { attempt, ctx } = await startRetry({
      type: "departures",
      data: makeData(["scheduled"]),
    });

    expect(await attempt(info(true))).toBe("done");
    expect(edited(ctx)[2]).not.toContain("⏳");
  });

  it("should not edit when a newer search cancelled the retry", async () => {
    const { attempt, ctx } = await startRetry({
      type: "departures",
      data: makeData(["live"]),
    });

    expect(await attempt(info(false, true))).toBe("done");
    expect(ctx.api.editMessageText).not.toHaveBeenCalled();
  });

  it("should stop without editing when the search no longer yields departures", async () => {
    const { attempt, ctx } = await startRetry({ type: "no_more_today" });

    expect(await attempt(info(false))).toBe("done");
    expect(ctx.api.editMessageText).not.toHaveBeenCalled();
  });

  it("should ignore a 'message is not modified' error", async () => {
    const ctx = makeCtx({
      api: {
        editMessageText: mock(() =>
          Promise.reject(new Error("Bad Request: message is not modified")),
        ),
      },
    });
    const { attempt } = await startRetry(
      { type: "departures", data: makeData(["scheduled"]) },
      ctx,
    );

    expect(await attempt(info(false))).toBe("pending");
  });

  it("should propagate other edit errors so the scheduler stops", async () => {
    const ctx = makeCtx({
      api: { editMessageText: mock(() => Promise.reject(new Error("message to edit not found"))) },
    });
    const { attempt } = await startRetry({ type: "departures", data: makeData(["live"]) }, ctx);

    expect(attempt(info(false))).rejects.toThrow("message to edit not found");
  });
});

describe("editIgnoringNotModified", () => {
  it("should swallow only the not-modified error", async () => {
    await editIgnoringNotModified(() => Promise.reject(new Error("message is not modified")));

    expect(editIgnoringNotModified(() => Promise.reject(new Error("boom")))).rejects.toThrow(
      "boom",
    );
    expect(isNotModifiedError("message is not modified")).toBe(true);
    expect(isNotModifiedError(undefined)).toBe(false);
  });
});
