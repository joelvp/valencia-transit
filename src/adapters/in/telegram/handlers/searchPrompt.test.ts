import { describe, it, expect, mock, beforeAll } from "bun:test";
import { handleCancelCallback } from "./searchPrompt";
import { getConversationState, setConversationState } from "../conversationStore";
import { initI18n } from "@/adapters/in/telegram/i18n";

beforeAll(async () => {
  await initI18n();
});

describe("handleCancelCallback", () => {
  it("should clear the state, edit the message and hand the keyboard back", async () => {
    setConversationState(70, { step: "awaiting_origin" });
    const ctx = {
      chat: { id: 70 },
      lang: "es",
      answerCallbackQuery: mock(() => Promise.resolve()),
      editMessageText: mock<(t?: unknown) => Promise<void>>(() => Promise.resolve()),
      reply: mock<(t?: unknown, o?: unknown) => Promise<void>>(() => Promise.resolve()),
    };

    await handleCancelCallback(ctx as never);

    expect(getConversationState(70)).toBeUndefined();
    expect(ctx.editMessageText).toHaveBeenCalledWith("🚫 Comando cancelado.");
    const opts = ctx.reply.mock.calls[0]![1] as { reply_markup: { is_persistent: boolean } };
    expect(opts.reply_markup.is_persistent).toBe(true);
  });
});
