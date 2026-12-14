import { describe, it, expect, mock, beforeAll } from "bun:test";
import { menuHandler, settingsCallbackHandler } from "./menuHandler";
import { makeFavorites, asFavorites } from "./favoritesTestSupport";
import { getConversationState, setConversationState } from "../conversationStore";
import { initI18n } from "@/adapters/in/telegram/i18n";

const USER = "550e8400-e29b-41d4-a716-446655440000";
type Keyboard = { inline_keyboard: { text: string; callback_data: string }[][] };

function makeCtx(text: string, chatId: number, extra: Record<string, unknown> = {}) {
  return {
    chat: { id: chatId },
    message: { text },
    userId: USER,
    requestId: "trace",
    lang: "es",
    reply: mock<(t?: unknown, o?: unknown) => Promise<void>>(() => Promise.resolve()),
    answerCallbackQuery: mock<(o?: unknown) => Promise<void>>(() => Promise.resolve()),
    ...extra,
  };
}

const eventBus = { publish: mock(() => Promise.resolve()) };
const journey = (o: string, d: string) => ({
  originId: o,
  originName: `N${o}`,
  destinationId: d,
  destinationName: `N${d}`,
});

function makeHandler(saved = {}) {
  const scheduler = { cancel: mock(() => undefined) };
  const listLines = { execute: mock(() => Promise.resolve([])) };
  const handler = menuHandler({
    scheduler: scheduler as never,
    favorites: asFavorites(makeFavorites(saved)),
    listLines: listLines as never,
    eventBus,
    contactEmail: "p@example.com",
  });
  return { handler, scheduler, listLines };
}

beforeAll(async () => {
  await initI18n();
});

describe("menuHandler", () => {
  it("should cancel the pending conversation and live retry on any menu button", async () => {
    const { handler, scheduler } = makeHandler();
    setConversationState(50, { step: "awaiting_destination", originName: "X" });

    await handler(makeCtx("🚇 Línies", 50) as never);

    expect(getConversationState(50)).toBeUndefined();
    expect(scheduler.cancel).toHaveBeenCalledWith(50);
  });

  it("should ask the origin with saved journeys as go buttons, favourites first", async () => {
    const { handler } = makeHandler({
      favorites: [journey("1", "2")],
      recents: [journey("3", "4")],
    });
    const ctx = makeCtx("🔎 Buscar", 51);

    await handler(ctx as never);

    const [text, opts] = ctx.reply.mock.calls[0] as [string, { reply_markup: Keyboard }];
    expect(text).toContain("escribe la estación de origen");
    const rows = opts.reply_markup.inline_keyboard.map((r) => r[0]!);
    expect(rows.map((b) => b.callback_data)).toEqual(["nop", "go|1|2", "nop", "go|3|4", "cx"]);
    expect(rows[0]!.text).toContain("⭐ Favoritos");
    expect(rows[2]!.text).toContain("🕘 Recientes");
    expect(getConversationState(51)?.step).toBe("awaiting_origin");
  });

  it("should only ask the origin plus cancel when nothing is saved", async () => {
    const { handler } = makeHandler();
    const ctx = makeCtx("🔎 Search", 52);

    await handler(ctx as never);

    const [text, opts] = ctx.reply.mock.calls[0] as [string, { reply_markup: Keyboard }];
    expect(text).toContain("Desde dónde");
    expect(opts.reply_markup.inline_keyboard).toHaveLength(1);
    expect(getConversationState(52)?.step).toBe("awaiting_origin");
  });

  it("should show the favourites screen and the lines screen", async () => {
    const { handler, listLines } = makeHandler();
    const fav = makeCtx("⭐ Favoritos", 53);
    const lines = makeCtx("🚇 Líneas", 53);

    await handler(fav as never);
    await handler(lines as never);

    expect((fav.reply.mock.calls[0] as [string])[0]).toContain("Aún no tienes favoritos");
    expect(listLines.execute).toHaveBeenCalledTimes(1);
    expect((lines.reply.mock.calls[0] as [string])[0]).toBe("Selecciona una línea:");
  });

  it("should offer language, privacy and help on the settings screen", async () => {
    const { handler } = makeHandler();
    const ctx = makeCtx("⚙️ Ajustes", 54);

    await handler(ctx as never);

    const [, opts] = ctx.reply.mock.calls[0] as [string, { reply_markup: Keyboard }];
    expect(opts.reply_markup.inline_keyboard.flat().map((b) => b.callback_data)).toEqual([
      "set|lang",
      "set|privacy",
      "set|help",
    ]);
  });
});

describe("settingsCallbackHandler", () => {
  const run = async (data: string) => {
    const ctx = makeCtx("", 60, { callbackQuery: { data } });
    await settingsCallbackHandler(eventBus, "p@example.com")(ctx as never);
    return ctx;
  };

  it("should open the language picker", async () => {
    const ctx = await run("set|lang");
    expect((ctx.reply.mock.calls[0] as [string])[0]).toContain("idioma");
  });

  it("should show the privacy notice with the user code", async () => {
    const ctx = await run("set|privacy");
    const text = (ctx.reply.mock.calls[0] as [string])[0];
    expect(text).toContain("p@example.com");
    expect(text).toContain(USER);
  });

  it("should show the help text", async () => {
    const ctx = await run("set|help");
    expect((ctx.reply.mock.calls[0] as [string])[0]).toContain("Valencia Transit");
  });

  it("should reject unknown settings", async () => {
    const ctx = await run("set|nope");
    expect(ctx.reply).not.toHaveBeenCalled();
    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith({ text: "Datos inválidos" });
  });
});
