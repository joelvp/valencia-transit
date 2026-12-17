import { describe, it, expect, mock, beforeAll } from "bun:test";
import { helpHandler, startHandler } from "./helpHandler";
import { initI18n } from "@/adapters/in/telegram/i18n";

const mockEventBus = { publish: mock(() => Promise.resolve()) };

function makeCtx() {
  return {
    message: { text: "/help" },
    lang: "es",
    reply: mock(() => Promise.resolve()),
  };
}

describe("helpHandler", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it("should reply with help text explaining the buttons", async () => {
    const ctx = makeCtx();
    const handler = helpHandler(mockEventBus);
    await handler(ctx as never);

    expect(ctx.reply).toHaveBeenCalledTimes(1);
    const response = (ctx.reply.mock.calls[0] as unknown as [string])[0];
    for (const label of ["Estación", "Trayecto", "Favoritos", "Líneas", "Ajustes"]) {
      expect(response).toContain(label);
    }
    expect(response).toContain("Nou d'Octubre a Xàtiva");
    expect(response).not.toContain("/salida");
  });

  it("should attach the main keyboard", async () => {
    const ctx = makeCtx();
    await helpHandler(mockEventBus)(ctx as never);

    const opts = (ctx.reply.mock.calls[0] as unknown as [string, { reply_markup: unknown }])[1];
    expect(opts.reply_markup).toBeDefined();
  });

  it("should work when called for /start command", async () => {
    const ctx = { message: { text: "/start" }, reply: mock(() => Promise.resolve()) };
    const handler = helpHandler(mockEventBus);
    await handler(ctx as never);

    expect(ctx.reply).toHaveBeenCalledTimes(1);
  });

  it("should refresh the chat menu on /start and ignore a failure doing so", async () => {
    const ctx = { ...makeCtx(), chat: { id: 7 } };
    const setCommands = mock(() => Promise.reject(new Error("boom")));

    await startHandler(mockEventBus, setCommands)(ctx as never);

    expect(setCommands).toHaveBeenCalledWith(7, "es");
    expect(ctx.reply).toHaveBeenCalledTimes(1);
  });
});
