import { describe, it, expect, mock, beforeAll, afterEach } from "bun:test";
import { privacyHandler } from "./privacyHandler";
import { initI18n } from "@/adapters/in/telegram/i18n";
import { setLang } from "@/adapters/in/telegram/languageStore";

const EMAIL = "privacy@example.com";

const USER_ID = "550e8400-e29b-41d4-a716-446655440000";

function makeCtx(chatId: number, userId = USER_ID) {
  return { chat: { id: chatId }, userId, reply: mock(() => Promise.resolve()) };
}

describe("privacyHandler", () => {
  beforeAll(async () => {
    await initI18n();
  });

  afterEach(() => setLang(7001, "es"));

  it("should reply with the contact email in HTML mode", async () => {
    const ctx = makeCtx(7001);
    await privacyHandler(EMAIL)(ctx as never);

    const [text, options] = ctx.reply.mock.calls[0] as unknown as [string, { parse_mode: string }];
    expect(text).toContain(EMAIL);
    expect(options.parse_mode).toBe("HTML");
  });

  it("should reply in the user's language", async () => {
    setLang(7001, "en");
    const ctx = makeCtx(7001);
    await privacyHandler(EMAIL)(ctx as never);

    const [text] = ctx.reply.mock.calls[0] as unknown as [string];
    expect(text).toContain("Privacy");
  });

  it("should show the user's code so a deletion request can be matched", async () => {
    const ctx = makeCtx(7001);
    await privacyHandler(EMAIL)(ctx as never);

    const [text] = ctx.reply.mock.calls[0] as unknown as [string];
    expect(text).toContain(`<code>${USER_ID}</code>`);
  });

  it("should omit the code line when the user is unknown", async () => {
    const ctx = makeCtx(7001, "");
    await privacyHandler(EMAIL)(ctx as never);

    const [text] = ctx.reply.mock.calls[0] as unknown as [string];
    expect(text).toContain(EMAIL);
    expect(text).not.toContain("<code>");
  });
});
