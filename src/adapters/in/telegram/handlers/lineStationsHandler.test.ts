import { describe, it, expect, mock, beforeAll } from "bun:test";
import { handleLineStationsCallback, handleLocationCallback } from "./lineStationsHandler";
import { initI18n } from "@/adapters/in/telegram/i18n";
import type { GetLineStationsResult } from "@/core/application/query/GetLineStations";
import { StationLocationRequested } from "@/core/application/analytics/StationLocationRequested";

function makeCtx() {
  return {
    userId: "u1",
    lang: "es",
    requestId: "req-1",
    answerCallbackQuery: mock(() => Promise.resolve()),
    reply: mock(() => Promise.resolve()),
    replyWithLocation: mock(() => Promise.resolve()),
  };
}

const RESULT = {
  line: { id: { code: "3", value: "metrovalencia:3" } },
  stations: [
    { id: "metrovalencia:1", name: "Rafelbunyol", sequence: 1, latitude: 39.59, longitude: -0.34 },
    { id: "metrovalencia:2", name: "Aeroport", sequence: 2, latitude: 39.48, longitude: -0.43 },
  ],
} as unknown as GetLineStationsResult;

describe("lineStationsHandler", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it("should reply with the line's stations as location buttons", async () => {
    const ctx = makeCtx();
    const execute = mock<(lineId: string) => Promise<typeof RESULT>>(() => Promise.resolve(RESULT));
    const useCase = { execute };

    await handleLineStationsCallback(
      ctx as never,
      { type: "line_stations", lineId: "metrovalencia:3" },
      useCase as never,
    );

    expect(execute.mock.calls[0]![0]).toBe("metrovalencia:3");
    const [text, opts] = ctx.reply.mock.calls[0] as unknown as [
      string,
      { reply_markup: { inline_keyboard: { callback_data: string }[][] } },
    ];
    expect(text).toContain("Aeroport");
    expect(opts.reply_markup.inline_keyboard[0]![0]!.callback_data).toBe(
      "loc|metrovalencia:1|39.590000|-0.340000",
    );
  });

  it("should answer line not found without replying when the line is unknown", async () => {
    const ctx = makeCtx();
    const useCase = { execute: mock(() => Promise.resolve(null)) };

    await handleLineStationsCallback(
      ctx as never,
      { type: "line_stations", lineId: "nope" },
      useCase as never,
    );

    expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1);
    expect(ctx.reply).not.toHaveBeenCalled();
  });

  it("should send the station location and publish StationLocationRequested", async () => {
    const ctx = makeCtx();
    const publish = mock<(event: unknown) => Promise<void>>(() => Promise.resolve());
    const eventBus = { publish };

    await handleLocationCallback(
      ctx as never,
      { type: "location", stationId: "metrovalencia:1", latitude: 39.59, longitude: -0.34 },
      eventBus as never,
    );

    expect(ctx.replyWithLocation).toHaveBeenCalledWith(39.59, -0.34);
    const event = publish.mock.calls[0]![0] as StationLocationRequested;
    expect(event).toBeInstanceOf(StationLocationRequested);
    expect(event.stationId).toBe("metrovalencia:1");
  });
});
