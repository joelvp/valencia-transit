import { describe, it, expect, mock, beforeAll, beforeEach } from "bun:test";
import { InMemoryConversationStore } from "@/adapters/in/telegram/conversation/InMemoryConversationStore";
import { handleFavoriteEditCallback, handleFavoriteNameInput } from "./favoriteEditHandler";
import { makeFavorites, asFavorites } from "./favoritesTestSupport";
import { initI18n } from "@/adapters/in/telegram/i18n";

const conversations = new InMemoryConversationStore(60_000);

const CHAT = 4321;
const view = (o: string, d: string, name: string | null = null) => ({
  originId: o,
  originName: `N${o}`,
  destinationId: d,
  destinationName: `N${d}`,
  name,
});

function makeCtx() {
  return {
    chat: { id: CHAT },
    requestId: "trace",
    userId: "550e8400-e29b-41d4-a716-446655440000",
    lang: "es",
    answerCallbackQuery: mock<(o?: unknown) => Promise<void>>(() => Promise.resolve()),
    editMessageText: mock<(t?: unknown, o?: unknown) => Promise<void>>(() => Promise.resolve()),
    reply: mock<(t?: unknown, o?: unknown) => Promise<{ message_id: number }>>(() =>
      Promise.resolve({ message_id: 9 }),
    ),
  };
}

type Keyboard = { inline_keyboard: { text: string; callback_data: string }[][] };
const edited = (ctx: ReturnType<typeof makeCtx>) =>
  ctx.editMessageText.mock.calls[0] as [string, { reply_markup: Keyboard }];

beforeAll(async () => {
  await initI18n();
});

beforeEach(() => conversations.clear(CHAT));

describe("handleFavoriteEditCallback", () => {
  it("should open a submenu with rename, move up, remove and back", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites({ favorites: [view("1", "2"), view("20", "194", "Casa")] });

    await handleFavoriteEditCallback(
      ctx as never,
      { type: "favorite_edit", originId: "20", destinationId: "194" },
      asFavorites(favorites),
      conversations,
    );

    const [text, extra] = edited(ctx);
    expect(text).toBe("✏️ <b>Casa</b>\nN20 → N194");
    expect(extra.reply_markup.inline_keyboard).toEqual([
      [{ text: "✏️ Renombrar", callback_data: "fvn|20|194" }],
      [{ text: "⬆️ Subir", callback_data: "fvu|20|194" }],
      [{ text: "✖️ Quitar", callback_data: "fvl|r|20|194" }],
      [{ text: "↩️ Volver", callback_data: "fvl|e" }],
    ]);
  });

  it("should hide move up for the first favourite", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites({ favorites: [view("1", "2")] });

    await handleFavoriteEditCallback(
      ctx as never,
      { type: "favorite_edit", originId: "1", destinationId: "2" },
      asFavorites(favorites),
      conversations,
    );

    const rows = edited(ctx)[1].reply_markup.inline_keyboard;
    expect(rows.flat().some((b) => b.callback_data.startsWith("fvu|"))).toBe(false);
  });

  it("should move up and re-render the edit list", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites({ favorites: [view("1", "2")] });

    await handleFavoriteEditCallback(
      ctx as never,
      { type: "favorite_move_up", originId: "20", destinationId: "194" },
      asFavorites(favorites),
      conversations,
    );

    expect(favorites.moveUp.execute).toHaveBeenCalledTimes(1);
    expect(edited(ctx)[1].reply_markup.inline_keyboard[0]).toEqual([
      { text: "✏️ N1 → N2", callback_data: "fve|1|2" },
    ]);
  });

  it("should ask for the name, keep the journey in state and offer cancel", async () => {
    const ctx = makeCtx();

    await handleFavoriteEditCallback(
      ctx as never,
      { type: "favorite_rename", originId: "20", destinationId: "194" },
      asFavorites(makeFavorites()),
      conversations,
    );

    expect(conversations.get(CHAT)).toEqual({
      step: "awaiting_favorite_name",
      originId: "20",
      destinationId: "194",
    });
    const [text, extra] = edited(ctx);
    expect(text).toContain("máx. 30 caracteres");
    expect(extra.reply_markup.inline_keyboard).toEqual([
      [{ text: "✖️ Cancelar", callback_data: "cx" }],
    ]);
  });
});

describe("handleFavoriteNameInput", () => {
  it("should confirm and show the list when the name is valid", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites({ favorites: [view("20", "194", "Casa")] });

    await handleFavoriteNameInput(
      ctx as never,
      asFavorites(favorites),
      conversations,
      "20",
      "194",
      "Casa",
    );

    expect(favorites.rename.execute.mock.calls[0]!.slice(1)).toEqual(["20", "194", "Casa"]);
    expect(ctx.reply.mock.calls[0]![0]).toBe("✅ Nombre guardado");
    const list = ctx.reply.mock.calls[1] as [string, { reply_markup: Keyboard }];
    expect(list[1].reply_markup.inline_keyboard[0]).toEqual([
      { text: "Casa", callback_data: "go|20|194" },
    ]);
  });

  it("should ask again and keep the state when the name is invalid", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites();
    favorites.rename.execute = mock(() => Promise.resolve({ status: "invalid_name" }));

    await handleFavoriteEditCallback(
      ctx as never,
      { type: "favorite_rename", originId: "20", destinationId: "194" },
      asFavorites(favorites),
      conversations,
    );
    await handleFavoriteNameInput(
      ctx as never,
      asFavorites(favorites),
      conversations,
      "20",
      "194",
      "",
    );

    expect(ctx.reply.mock.calls[0]![0]).toContain("entre 1 y 30");
    expect(conversations.get(CHAT)?.step).toBe("awaiting_favorite_name");
  });

  it("should clear the state and report an error when the favourite is gone", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites();
    favorites.rename.execute = mock(() => Promise.resolve({ status: "not_saved" }));

    await handleFavoriteEditCallback(
      ctx as never,
      { type: "favorite_rename", originId: "20", destinationId: "194" },
      asFavorites(favorites),
      conversations,
    );
    await handleFavoriteNameInput(
      ctx as never,
      asFavorites(favorites),
      conversations,
      "20",
      "194",
      "Casa",
    );

    expect(conversations.get(CHAT)).toBeUndefined();
    expect(ctx.reply).toHaveBeenCalledTimes(1);
  });
});
