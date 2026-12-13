import { describe, it, expect, mock, beforeAll } from "bun:test";
import { privacyHandler } from "./privacyHandler";
import { PrivacyViewed } from "@/core/application/analytics/PrivacyViewed";
import { initI18n } from "@/adapters/in/telegram/i18n";

const EMAIL = "privacy@example.com";

const USER_ID = "550e8400-e29b-41d4-a716-446655440000";

function makeCtx(lang = "es", userId = USER_ID) {
  return { userId, lang, requestId: "req-1", reply: mock(() => Promise.resolve()) };
}

const eventBus = { publish: mock(() => Promise.resolve()) };

describe("privacyHandler", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it("should reply with the contact email in HTML mode", async () => {
    const ctx = makeCtx();
    await privacyHandler(EMAIL, eventBus)(ctx as never);

    const [text, options] = ctx.reply.mock.calls[0] as unknown as [string, { parse_mode: string }];
    expect(text).toContain(EMAIL);
    expect(options.parse_mode).toBe("HTML");
  });

  it("should reply in the user's language", async () => {
    const ctx = makeCtx("en");
    await privacyHandler(EMAIL, eventBus)(ctx as never);

    const [text] = ctx.reply.mock.calls[0] as unknown as [string];
    expect(text).toContain("Privacy");
  });

  it("should show the user's code so a deletion request can be matched", async () => {
    const ctx = makeCtx();
    await privacyHandler(EMAIL, eventBus)(ctx as never);

    const [text] = ctx.reply.mock.calls[0] as unknown as [string];
    expect(text).toContain(`<code>${USER_ID}</code>`);
  });

  it("should publish PrivacyViewed with the user and trace ids", async () => {
    eventBus.publish.mockClear();
    const ctx = makeCtx();
    await privacyHandler(EMAIL, eventBus)(ctx as never);

    const event = (eventBus.publish.mock.calls[0] as unknown[])[0] as PrivacyViewed;
    expect(event).toBeInstanceOf(PrivacyViewed);
    expect(event.userId).toBe(USER_ID);
    expect(event.traceId).toBe("req-1");
  });
});
