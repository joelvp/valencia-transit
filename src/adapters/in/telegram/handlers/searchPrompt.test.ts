import { describe, it, expect, mock, beforeAll } from "bun:test";
import { InMemoryConversationStore } from "@/adapters/in/telegram/conversation/InMemoryConversationStore";
import { handleCancelCallback } from "./searchPrompt";
import { initI18n } from "@/adapters/in/telegram/i18n";

const conversations = new InMemoryConversationStore(60_000);

beforeAll(async () => {
  await initI18n();
});

describe("handleCancelCallback", () => {
  it("should clear the state, edit the message and hand the keyboard back", async () => {
    conversations.set(70, { step: "awaiting_origin" });
    const ctx = {
      chat: { id: 70 },
      lang: "es",
      answerCallbackQuery: mock(() => Promise.resolve()),
      editMessageText: mock<(t?: unknown) => Promise<void>>(() => Promise.resolve()),
      reply: mock<(t?: unknown, o?: unknown) => Promise<void>>(() => Promise.resolve()),
    };

    await handleCancelCallback(ctx as never, conversations);

    expect(conversations.get(70)).toBeUndefined();
    expect(ctx.editMessageText).toHaveBeenCalledWith("🚫 Comando cancelado.");
    const opts = ctx.reply.mock.calls[0]![1] as { reply_markup: { is_persistent: boolean } };
    expect(opts.reply_markup.is_persistent).toBe(true);
  });
});
