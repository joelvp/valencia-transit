import { describe, it, expect, mock, beforeAll } from "bun:test";
import { privacyHandler } from "./privacyHandler";
import { initI18n } from "@/adapters/in/telegram/i18n";

const EMAIL = "privacy@example.com";

const USER_ID = "550e8400-e29b-41d4-a716-446655440000";

function makeCtx(lang = "es", userId = USER_ID) {
  return { userId, lang, reply: mock(() => Promise.resolve()) };
}

describe("privacyHandler", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it("should reply with the contact email in HTML mode", async () => {
    const ctx = makeCtx();
    await privacyHandler(EMAIL)(ctx as never);

    const [text, options] = ctx.reply.mock.calls[0] as unknown as [string, { parse_mode: string }];
    expect(text).toContain(EMAIL);
    expect(options.parse_mode).toBe("HTML");
  });

  it("should reply in the user's language", async () => {
    const ctx = makeCtx("en");
    await privacyHandler(EMAIL)(ctx as never);

    const [text] = ctx.reply.mock.calls[0] as unknown as [string];
    expect(text).toContain("Privacy");
  });

  it("should show the user's code so a deletion request can be matched", async () => {
    const ctx = makeCtx();
    await privacyHandler(EMAIL)(ctx as never);

    const [text] = ctx.reply.mock.calls[0] as unknown as [string];
    expect(text).toContain(`<code>${USER_ID}</code>`);
  });
});
