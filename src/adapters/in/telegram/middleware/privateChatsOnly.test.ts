import { describe, it, expect, mock } from "bun:test";
import { privateChatsOnly } from "./privateChatsOnly";

function makeCtx(chatType?: string, leaveChat = mock(() => Promise.resolve(true))) {
  return {
    chat: chatType !== undefined ? { id: -100, type: chatType } : undefined,
    leaveChat,
  };
}

describe("privateChatsOnly", () => {
  it("should call next for private chats", async () => {
    const ctx = makeCtx("private");
    const next = mock(() => Promise.resolve());

    await privateChatsOnly()(ctx as never, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(ctx.leaveChat).not.toHaveBeenCalled();
  });

  it.each(["group", "supergroup", "channel"])(
    "should not call next and leave the chat for %s chats",
    async (chatType) => {
      const ctx = makeCtx(chatType);
      const next = mock(() => Promise.resolve());

      await privateChatsOnly()(ctx as never, next);

      expect(next).not.toHaveBeenCalled();
      expect(ctx.leaveChat).toHaveBeenCalledTimes(1);
    },
  );

  it("should not throw when leaving the chat fails", async () => {
    const ctx = makeCtx(
      "group",
      mock(() => Promise.reject(new Error("Forbidden"))),
    );
    const next = mock(() => Promise.resolve());

    await privateChatsOnly()(ctx as never, next);

    expect(next).not.toHaveBeenCalled();
  });

  it("should ignore updates without a chat", async () => {
    const ctx = makeCtx(undefined);
    const next = mock(() => Promise.resolve());

    await privateChatsOnly()(ctx as never, next);

    expect(next).not.toHaveBeenCalled();
    expect(ctx.leaveChat).not.toHaveBeenCalled();
  });
});
