import { describe, it, expect, mock, beforeAll } from "bun:test";
import { initI18n } from "@/adapters/in/telegram/i18n";
import { handleStationFavoriteCallback, handleStationListRemove } from "./favoriteStationHandler";
import { asFavorites, makeFavorites } from "./favoritesTestSupport";

type Keyboard = { inline_keyboard: { text: string; callback_data: string }[][] };

function makeCtx() {
  return {
    userId: "550e8400-e29b-41d4-a716-446655440000",
    lang: "es",
    answerCallbackQuery: mock<(o?: unknown) => Promise<void>>(() => Promise.resolve()),
    editMessageReplyMarkup: mock<(o: { reply_markup: Keyboard }) => Promise<void>>(() =>
      Promise.resolve(),
    ),
    editMessageText: mock<(t: string, o?: unknown) => Promise<void>>(() => Promise.resolve()),
  };
}

beforeAll(async () => {
  await initI18n();
});

describe("handleStationFavoriteCallback", () => {
  const press = async (type: "station_save" | "station_unsave", favorites = makeFavorites()) => {
    const ctx = makeCtx();
    await handleStationFavoriteCallback(
      ctx as never,
      { type, stationId: "7" },
      asFavorites(favorites).stations,
    );
    return { ctx, favorites };
  };
  const favoriteButton = (ctx: ReturnType<typeof makeCtx>) =>
    ctx.editMessageReplyMarkup.mock.calls[0]![0].reply_markup.inline_keyboard[1]![0];

  it("should save and flip the button to saved", async () => {
    const { ctx, favorites } = await press("station_save");

    expect(favorites.stations.add.execute).toHaveBeenCalledTimes(1);
    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith({ text: "⭐ Guardado en favoritos" });
    expect(favoriteButton(ctx)).toEqual({ text: "✅ Guardado", callback_data: "fs|r|7" });
  });

  it("should remove and flip the button back to save", async () => {
    const { ctx, favorites } = await press("station_unsave");

    expect(favorites.stations.remove.execute).toHaveBeenCalledTimes(1);
    expect(favoriteButton(ctx)).toEqual({ text: "⭐ Guardar", callback_data: "fs|s|7" });
  });

  it("should alert at the limit and leave the message alone", async () => {
    const { ctx } = await press("station_save", makeFavorites({}, "limit_reached"));

    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith({
      text: "Máximo 6 estaciones favoritas: quita una antes",
      show_alert: true,
    });
    expect(ctx.editMessageReplyMarkup).not.toHaveBeenCalled();
  });

  it("should not flip the button for a station that no longer exists", async () => {
    const { ctx } = await press("station_save", makeFavorites({}, "station_not_found"));

    expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1);
    expect(ctx.editMessageReplyMarkup).not.toHaveBeenCalled();
  });

  it("should report a failure", async () => {
    const favorites = makeFavorites();
    favorites.stations.add.execute = mock(() => Promise.reject(new Error("db")));

    const { ctx } = await press("station_save", favorites);

    expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1);
    expect(ctx.editMessageReplyMarkup).not.toHaveBeenCalled();
  });
});

describe("handleStationListRemove", () => {
  const action = { type: "station_list_remove", stationId: "7" } as const;

  it("should remove the station and show the list again in edit mode", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites({ stations: [{ id: "8", name: "Colón" }] });

    await handleStationListRemove(ctx as never, action, asFavorites(favorites));

    expect(favorites.stations.remove.execute).toHaveBeenCalledTimes(1);
    expect(ctx.editMessageText.mock.calls[0]![0]).toContain("Editar favoritos");
  });

  it("should report a failure", async () => {
    const ctx = makeCtx();
    const favorites = makeFavorites();
    favorites.stations.remove.execute = mock(() => Promise.reject(new Error("db")));

    await handleStationListRemove(ctx as never, action, asFavorites(favorites));

    expect(ctx.answerCallbackQuery).toHaveBeenCalledTimes(1);
    expect(ctx.editMessageText).not.toHaveBeenCalled();
  });
});
