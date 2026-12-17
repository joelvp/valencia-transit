import { describe, it, expect, mock, beforeAll } from "bun:test";
import { initI18n, getT } from "@/adapters/in/telegram/i18n";
import { handleLanguageCallback, languageHandler } from "./languageHandler";

const USER_ID = "550e8400-e29b-41d4-a716-446655440000";

function makeCtx(lang = "es") {
  return {
    chat: { id: 9 },
    lang,
    userId: USER_ID,
    requestId: "req",
    reply: mock(() => Promise.resolve()),
    answerCallbackQuery: mock(() => Promise.resolve()),
    editMessageText: mock(() => Promise.resolve()),
  };
}

function makeChange(status: "changed" | "user-not-found") {
  return { execute: mock(() => Promise.resolve({ status })) };
}

describe("languageHandler", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it("should offer the three languages in the current language", async () => {
    const ctx = makeCtx("en");
    await languageHandler()(ctx as never);

    const [text] = ctx.reply.mock.calls[0] as unknown as [string];
    expect(text).toBe(getT("en")("langPickerText"));
  });

  it("should persist first, then switch ctx.lang, commands and reply in the new language", async () => {
    const ctx = makeCtx("es");
    const change = makeChange("changed");
    const setCommands = mock(() => Promise.resolve());

    await handleLanguageCallback(ctx as never, "en", setCommands, change as never);

    expect(change.execute).toHaveBeenCalledTimes(1);
    expect(ctx.lang).toBe("en");
    expect(setCommands).toHaveBeenCalledWith(9, "en");
    expect(ctx.editMessageText).toHaveBeenCalledWith(getT("en")("langChanged"));
    const [hint, opts] = ctx.reply.mock.calls[0] as unknown as [string, { reply_markup: unknown }];
    expect(hint).toBe(getT("en")("menuHint"));
    expect(JSON.stringify(opts.reply_markup)).toContain("Journey");
  });

  it("should keep the language and reply with an error when the user is not found", async () => {
    const ctx = makeCtx("es");
    const setCommands = mock(() => Promise.resolve());

    await handleLanguageCallback(
      ctx as never,
      "en",
      setCommands,
      makeChange("user-not-found") as never,
    );

    expect(ctx.lang).toBe("es");
    expect(setCommands).not.toHaveBeenCalled();
    expect(ctx.editMessageText).toHaveBeenCalledWith(getT("es")("errUnknown"));
  });
});
