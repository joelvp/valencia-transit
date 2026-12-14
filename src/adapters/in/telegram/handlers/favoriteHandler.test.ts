import { describe, it, expect, mock, beforeAll } from "bun:test";
import {
  favoritesHandler,
  handleFavoriteCallback,
  handleGoCallback,
  handleListRemoveCallback,
  isFavoriteLookup,
  rememberSearch,
} from "./favoriteHandler";
import { makeFavorites, asFavorites } from "./favoritesTestSupport";
import { initI18n } from "@/adapters/in/telegram/i18n";

const USER = "550e8400-e29b-41d4-a716-446655440000";
const view = (o: string, d: string) => ({
  originId: o,
  originName: `N${o}`,
  destinationId: d,
  destinationName: `N${d}`,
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

    await handleFavoriteCallback(ctx as never, "fv|s|20|194", asFavorites(favorites));

    expect(favorites.add.execute).toHaveBeenCalledTimes(1);
    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith({ text: "⭐ Guardado en favoritos" });
    const buttons = markupOf(ctx.editMessageReplyMarkup.mock.calls[0]!).inline_keyboard[0]!;
    expect(buttons.map((b) => b.callback_data)).toEqual(["rf|20|194", "fv|r|20|194"]);
    expect(buttons[1]!.text).toBe("✅ Guardado");
  });

  it("should remove and flip the button back to save", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites();

    await handleFavoriteCallback(ctx as never, "fv|r|20|194", asFavorites(favorites));

    expect(favorites.remove.execute).toHaveBeenCalledTimes(1);
    const buttons = markupOf(ctx.editMessageReplyMarkup.mock.calls[0]!).inline_keyboard[0]!;
    expect(buttons[1]).toEqual({ text: "⭐ Guardar", callback_data: "fv|s|20|194" });
  });

  it("should alert and leave the message alone at the favourites limit", async () => {
    const ctx = makeCtx();

    await handleFavoriteCallback(
      ctx as never,
      "fv|s|20|194",
      asFavorites(makeFavorites({}, "limit_reached")),
    );

    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith({
      text: "Máximo 6 favoritos: quita uno antes",
      show_alert: true,
    });
    expect(ctx.editMessageReplyMarkup).not.toHaveBeenCalled();
  });

  it("should reject callback data with an empty id without running a use case", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites();

    await handleFavoriteCallback(ctx as never, "fv|s||194", asFavorites(favorites));

    expect(favorites.add.execute).not.toHaveBeenCalled();
    expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1);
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

describe("handleListRemoveCallback", () => {
  it("should remove and re-render the list in place", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites();

    await handleListRemoveCallback(ctx as never, "fvl|r|20|194", asFavorites(favorites));

    expect(favorites.remove.execute).toHaveBeenCalledTimes(1);
    expect(favorites.list.execute).toHaveBeenCalledTimes(1);
    expect(ctx.editMessageText).toHaveBeenCalledTimes(1);
    expect(ctx.reply).not.toHaveBeenCalled();
  });

  it("should switch to edit mode with one remove row per favourite and a done button", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites({ favorites: [view("20", "194")] });

    await handleListRemoveCallback(ctx as never, "fvl|e", asFavorites(favorites));

    const [text, extra] = ctx.editMessageText.mock.calls[0] as [string, { reply_markup: Keyboard }];
    expect(text).toContain("Editar favoritos");
    expect(extra.reply_markup.inline_keyboard).toEqual([
      [{ text: "✖️ N20 → N194", callback_data: "fvl|r|20|194" }],
      [{ text: "✅ Hecho", callback_data: "fvl|v" }],
    ]);
    expect(favorites.remove.execute).not.toHaveBeenCalled();
  });

  it("should stay in edit mode after removing a favourite", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites({ favorites: [view("1", "2")] });

    await handleListRemoveCallback(ctx as never, "fvl|r|20|194", asFavorites(favorites));

    const [, extra] = ctx.editMessageText.mock.calls[0] as [string, { reply_markup: Keyboard }];
    expect(extra.reply_markup.inline_keyboard[0]).toEqual([
      { text: "✖️ N1 → N2", callback_data: "fvl|r|1|2" },
    ]);
  });

  it("should go back to the normal list when done", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites({ favorites: [view("1", "2")] });

    await handleListRemoveCallback(ctx as never, "fvl|v", asFavorites(favorites));

    const [text, extra] = ctx.editMessageText.mock.calls[0] as [string, { reply_markup: Keyboard }];
    expect(text).toContain("Tus favoritos");
    expect(extra.reply_markup.inline_keyboard[0]).toEqual([
      { text: "N1 → N2", callback_data: "go|1|2" },
    ]);
  });
});

describe("handleGoCallback", () => {
  const refresh = {
    scheduler: { cancel: mock(() => undefined) },
    stationNameOf: async (id: string) => `N${id}`,
  };

  it("should search with mode favorite and reply with a new message", async () => {
    const ctx = makeCtx();
    const station = (id: string) => ({ id: { value: id }, name: { value: `N${id}` } });
    const useCase = {
      execute: mock<(...args: unknown[]) => Promise<unknown>>(() =>
        Promise.resolve({
          type: "no_more_today",
          origin: station("20"),
          destination: station("194"),
          firstTomorrow: null,
          routeLineName: null,
        }),
      ),
    };
    const favorites = makeFavorites();

    await handleGoCallback(
      ctx as never,
      "go|20|194",
      { useCase, scheduler: refresh.scheduler } as never,
      refresh as never,
      asFavorites(favorites),
    );

    expect(useCase.execute.mock.calls[0]![3]).toMatchObject({ mode: "favorite" });
    expect(ctx.reply).toHaveBeenCalledTimes(1);
    expect(ctx.editMessageText).not.toHaveBeenCalled();
    expect(favorites.remember.execute).toHaveBeenCalledTimes(1);
  });

  it("should reject callback data with a missing id", async () => {
    const ctx = makeCtx();
    const useCase = { execute: mock(() => Promise.resolve()) };

    await handleGoCallback(
      ctx as never,
      "go|20|",
      { useCase, scheduler: refresh.scheduler } as never,
      refresh as never,
      asFavorites(makeFavorites()),
    );

    expect(useCase.execute).not.toHaveBeenCalled();
  });
});

describe("rememberSearch and isFavoriteLookup", () => {
  it("should not throw when remembering fails", async () => {
    const favorites = makeFavorites();
    favorites.remember.execute = mock(() => Promise.reject(new Error("db")));

    expect(() => rememberSearch(asFavorites(favorites), USER, "1", "2")).not.toThrow();
    await Promise.resolve();
  });

  it("should match the saved favourites by both ids", async () => {
    const lookup = isFavoriteLookup(asFavorites(makeFavorites({ favorites: [view("20", "194")] })));

    expect(await lookup(USER, "20", "194")).toBe(true);
    expect(await lookup(USER, "194", "20")).toBe(false);
  });
});
