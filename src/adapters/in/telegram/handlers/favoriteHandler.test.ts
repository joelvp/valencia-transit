import { describe, it, expect, mock, beforeAll } from "bun:test";
import {
  favoritesHandler,
  handleFavoriteCallback,
  handleGoCallback,
  handleListCallback,
  deliveryDeps,
} from "./favoriteHandler";
import { makeFavorites, asFavorites } from "./favoritesTestSupport";
import { InMemoryConversationStore } from "@/adapters/in/telegram/conversation/InMemoryConversationStore";
import { initI18n } from "@/adapters/in/telegram/i18n";

const conversations = new InMemoryConversationStore(60_000);

const USER = "550e8400-e29b-41d4-a716-446655440000";
const view = (o: string, d: string) => ({
  originId: o,
  originName: `N${o}`,
  destinationId: d,
  destinationName: `N${d}`,
  name: null as string | null,
});

function makeCtx() {
  return {
    chat: { id: 1 },
    requestId: "trace",
    userId: USER,
    lang: "es",
    answerCallbackQuery: mock<(o?: unknown) => Promise<void>>(() => Promise.resolve()),
    editMessageReplyMarkup: mock<(o?: unknown) => Promise<void>>(() => Promise.resolve()),
    editMessageText: mock<(t?: unknown, o?: unknown) => Promise<void>>(() => Promise.resolve()),
    reply: mock<(t?: unknown, o?: unknown) => Promise<{ message_id: number }>>(() =>
      Promise.resolve({ message_id: 9 }),
    ),
  };
}

type Keyboard = { inline_keyboard: { text: string; callback_data: string }[][] };
const markupOf = (call: unknown[]) => (call[0] as { reply_markup: Keyboard }).reply_markup;

beforeAll(async () => {
  await initI18n();
});

describe("handleFavoriteCallback", () => {
  it("should save, toast and flip the button to saved", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites();

    await handleFavoriteCallback(
      ctx as never,
      { type: "favorite_save", originId: "20", destinationId: "194" },
      asFavorites(favorites),
    );

    expect(favorites.add.execute).toHaveBeenCalledTimes(1);
    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith({ text: "⭐ Guardado en favoritos" });
    const buttons = markupOf(ctx.editMessageReplyMarkup.mock.calls[0]!).inline_keyboard[0]!;
    expect(buttons.map((b) => b.callback_data)).toEqual(["rf|20|194", "rv|20|194"]);
    expect(markupOf(ctx.editMessageReplyMarkup.mock.calls[0]!).inline_keyboard[1]).toEqual([
      {
        text: "✅ Guardado",
        callback_data: "fv|r|20|194",
      },
    ]);
    expect(markupOf(ctx.editMessageReplyMarkup.mock.calls[0]!).inline_keyboard[1]![0]!.text).toBe(
      "✅ Guardado",
    );
  });

  it("should remove and flip the button back to save", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites();

    await handleFavoriteCallback(
      ctx as never,
      { type: "favorite_remove", originId: "20", destinationId: "194" },
      asFavorites(favorites),
    );

    expect(favorites.remove.execute).toHaveBeenCalledTimes(1);
    const rows = markupOf(ctx.editMessageReplyMarkup.mock.calls[0]!).inline_keyboard;
    expect(rows[1]).toEqual([
      {
        text: "⭐ Guardar",
        callback_data: "fv|s|20|194",
      },
    ]);
  });

  it("should alert and leave the message alone at the favourites limit", async () => {
    const ctx = makeCtx();

    await handleFavoriteCallback(
      ctx as never,
      { type: "favorite_save", originId: "20", destinationId: "194" },
      asFavorites(makeFavorites({}, "limit_reached")),
    );

    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith({
      text: "Máximo 6 favoritos: quita uno antes",
      show_alert: true,
    });
    expect(ctx.editMessageReplyMarkup).not.toHaveBeenCalled();
  });
});

describe("favoritesHandler", () => {
  it("should list one full-width go row per favourite plus an edit button", async () => {
    const ctx = makeCtx();

    await favoritesHandler(asFavorites(makeFavorites({ favorites: [view("20", "194")] })))(
      ctx as never,
    );

    const keyboard = (ctx.reply.mock.calls[0]![1] as { reply_markup: Keyboard }).reply_markup;
    expect(keyboard.inline_keyboard).toEqual([
      [{ text: "N20 → N194", callback_data: "go|20|194" }],
      [{ text: "✏️ Editar", callback_data: "fvl|e" }],
    ]);
  });

  it("should show the favourite name instead of the route when it has one", async () => {
    const ctx = makeCtx();
    const named = { ...view("20", "194"), name: "Casa" };

    await favoritesHandler(asFavorites(makeFavorites({ favorites: [named] })))(ctx as never);

    const keyboard = (ctx.reply.mock.calls[0]![1] as { reply_markup: Keyboard }).reply_markup;
    expect(keyboard.inline_keyboard[0]).toEqual([{ text: "Casa", callback_data: "go|20|194" }]);
  });

  it("should show the hint and recents as go buttons when there are no favourites", async () => {
    const ctx = makeCtx();

    await favoritesHandler(asFavorites(makeFavorites({ recents: [view("1", "2")] })))(ctx as never);

    const [text, extra] = ctx.reply.mock.calls[0] as [string, { reply_markup: Keyboard }];
    expect(text).toContain("Pulsa ⭐");
    expect(extra.reply_markup.inline_keyboard).toEqual([
      [{ text: "N1 → N2", callback_data: "go|1|2" }],
    ]);
  });
});

describe("handleListCallback", () => {
  it("should remove and re-render the list in place", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites();

    await handleListCallback(
      ctx as never,
      { type: "list_remove", originId: "20", destinationId: "194" },
      asFavorites(favorites),
    );

    expect(favorites.remove.execute).toHaveBeenCalledTimes(1);
    expect(favorites.list.execute).toHaveBeenCalledTimes(1);
    expect(ctx.editMessageText).toHaveBeenCalledTimes(1);
    expect(ctx.reply).not.toHaveBeenCalled();
  });

  it("should switch to edit mode with one edit row per favourite and a done button", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites({ favorites: [view("20", "194")] });

    await handleListCallback(ctx as never, { type: "list_edit" }, asFavorites(favorites));

    const [text, extra] = ctx.editMessageText.mock.calls[0] as [string, { reply_markup: Keyboard }];
    expect(text).toContain("Editar favoritos");
    expect(extra.reply_markup.inline_keyboard).toEqual([
      [{ text: "✏️ N20 → N194", callback_data: "fve|20|194" }],
      [{ text: "✅ Hecho", callback_data: "fvl|v" }],
    ]);
    expect(favorites.remove.execute).not.toHaveBeenCalled();
  });

  it("should stay in edit mode after removing a favourite", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites({ favorites: [view("1", "2")] });

    await handleListCallback(
      ctx as never,
      { type: "list_remove", originId: "20", destinationId: "194" },
      asFavorites(favorites),
    );

    const [, extra] = ctx.editMessageText.mock.calls[0] as [string, { reply_markup: Keyboard }];
    expect(extra.reply_markup.inline_keyboard[0]).toEqual([
      { text: "✏️ N1 → N2", callback_data: "fve|1|2" },
    ]);
  });

  it("should go back to the normal list when done", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites({ favorites: [view("1", "2")] });

    await handleListCallback(ctx as never, { type: "list_done" }, asFavorites(favorites));

    const [text, extra] = ctx.editMessageText.mock.calls[0] as [string, { reply_markup: Keyboard }];
    expect(text).toContain("Tus favoritos");
    expect(extra.reply_markup.inline_keyboard[0]).toEqual([
      { text: "N1 → N2", callback_data: "go|1|2" },
    ]);
  });
});

describe("favourite stations in the list", () => {
  const stations = [{ id: "7", name: "Xàtiva" }];
  const rows = (call: unknown[]) =>
    (call[1] as { reply_markup: Keyboard }).reply_markup.inline_keyboard;

  it("should show stations after the journeys", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites({ favorites: [view("1", "2")], stations });

    await favoritesHandler(asFavorites(favorites))(ctx as never);

    expect(rows(ctx.reply.mock.calls[0]!)).toEqual([
      [{ text: "N1 → N2", callback_data: "go|1|2" }],
      [{ text: "🚉 Xàtiva", callback_data: "sg|7" }],
      [{ text: "✏️ Editar", callback_data: "fvl|e" }],
    ]);
  });

  it("should offer to remove stations in edit mode, even without journeys", async () => {
    const ctx = makeCtx();

    await handleListCallback(
      ctx as never,
      { type: "list_edit" },
      asFavorites(makeFavorites({ stations })),
    );

    expect(rows(ctx.editMessageText.mock.calls[0]!)).toEqual([
      [{ text: "✖️ Xàtiva", callback_data: "fs|l|7" }],
      [{ text: "✅ Hecho", callback_data: "fvl|v" }],
    ]);
  });
});

describe("handleGoCallback", () => {
  const scheduler = { cancel: mock(() => undefined) };
  const station = (id: string) => ({ id, name: `N${id}` });
  const departuresResult = (o: string, d: string, source: "live" | "scheduled" = "live") => ({
    type: "departures",
    origin: station(o),
    destination: station(d),
    departures: [
      {
        time: "10:00",
        minutesRemaining: 5,
        line: { id: "1", color: null },
        headsign: null,
        durationMinutes: null,
        source,
      },
    ],
    searchedAt: new Date(),
    firstTomorrow: null,
    lineId: null,
  });

  it("should search with mode favorite and reply with a new message", async () => {
    const ctx = makeCtx();
    const useCase = {
      execute: mock<(...args: unknown[]) => Promise<unknown>>(() =>
        Promise.resolve({
          type: "no_more_today",
          origin: station("20"),
          destination: station("194"),
          firstTomorrow: null,
          lineId: null,
        }),
      ),
    };
    const favorites = makeFavorites();

    await handleGoCallback(
      ctx as never,
      { type: "go", originId: "20", destinationId: "194" },
      deliveryDeps(useCase as never, scheduler as never, asFavorites(favorites)),
      conversations,
    );

    expect(useCase.execute.mock.calls[0]![3]).toMatchObject({ mode: "favorite" });
    expect(ctx.reply).toHaveBeenCalledTimes(1);
    expect(ctx.editMessageText).not.toHaveBeenCalled();
    expect(favorites.record.execute).toHaveBeenCalledTimes(1);
  });

  it("should search the swapped journey in a new message for rv|", async () => {
    const ctx = makeCtx();
    const useCase = {
      execute: mock<(...args: unknown[]) => Promise<unknown>>(() =>
        Promise.resolve(departuresResult("194", "20")),
      ),
    };
    const favorites = makeFavorites();

    await handleGoCallback(
      ctx as never,
      { type: "return", originId: "20", destinationId: "194" },
      deliveryDeps(useCase as never, scheduler as never, asFavorites(favorites)),
      conversations,
    );

    expect(useCase.execute.mock.calls[0]!.slice(0, 2)).toEqual(["194", "20"]);
    expect(useCase.execute.mock.calls[0]![3]).toMatchObject({ mode: "return" });
    expect(favorites.record.execute.mock.calls[0]!.slice(1)).toEqual(["194", "20"]);
    expect(ctx.reply).toHaveBeenCalledTimes(1);
    expect(ctx.editMessageText).not.toHaveBeenCalled();
  });

  it("should show the saved state and the suggestion returned by record", async () => {
    const ctx = makeCtx();
    const useCase = {
      execute: mock(() => Promise.resolve(departuresResult("20", "194"))),
    };
    const favorites = makeFavorites();
    favorites.record.execute = mock(() =>
      Promise.resolve({ isFavorite: false, suggestFavorite: true }),
    );

    await handleGoCallback(
      ctx as never,
      { type: "go", originId: "20", destinationId: "194" },
      deliveryDeps(useCase as never, scheduler as never, asFavorites(favorites)),
      conversations,
    );

    const [text, extra] = ctx.reply.mock.calls[0] as [string, { reply_markup: Keyboard }];
    expect(text).toContain("💡 Lo buscas a menudo");
    expect(extra.reply_markup.inline_keyboard[1]![0]!.text).toBe("⭐ Guardar");
  });

  it("should still answer without star or hint when recording fails", async () => {
    const ctx = makeCtx();
    const useCase = {
      execute: mock(() => Promise.resolve(departuresResult("20", "194"))),
    };
    const favorites = makeFavorites();
    favorites.record.execute = mock(() => Promise.reject(new Error("db")));

    await handleGoCallback(
      ctx as never,
      { type: "go", originId: "20", destinationId: "194" },
      deliveryDeps(useCase as never, scheduler as never, asFavorites(favorites)),
      conversations,
    );

    const [text] = ctx.reply.mock.calls[0] as [string];
    expect(text).not.toContain("💡");
    expect(ctx.reply).toHaveBeenCalledTimes(1);
  });
});
