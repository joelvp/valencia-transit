import { describe, it, expect, mock } from "bun:test";
import { createUserMiddleware } from "./userMiddleware";
import type { IdentifyUser } from "@/core/application/command/IdentifyUser";
import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import { Language } from "@/core/domain/user/Language";
import { UserIdentity } from "@/core/domain/user/UserIdentity";

const validUserId = "550e8400-e29b-41d4-a716-446655440000";

function makeIdentifyUser(returnedUserId = validUserId, language = "es") {
  const user = {
    id: new UserId(returnedUserId),
    language: new Language(language),
  } as unknown as User;
  const execute = mock(() => Promise.resolve(user));
  return { identifyUser: { execute } as unknown as IdentifyUser, execute };
}

function makeCtx(overrides: {
  chatId?: number;
  from?: {
    id: number;
    is_bot: boolean;
    first_name?: string;
    language_code?: string;
    last_name?: string;
    username?: string;
  };
}) {
  return {
    chat: overrides.chatId !== undefined ? { id: overrides.chatId } : undefined,
    from: overrides.from,
    requestId: "",
    userId: "",
    lang: "" as string,
  };
}

describe("createUserMiddleware", () => {
  it("should generate a requestId UUID on every update", async () => {
    const { identifyUser } = makeIdentifyUser();
    const middleware = createUserMiddleware(identifyUser);
    const ctx = makeCtx({ chatId: 123, from: { id: 123, is_bot: false, first_name: "Test" } });
    const next = mock(() => Promise.resolve());

    await middleware(ctx as never, next);

    expect(ctx.requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it("should identify the user with the telegram provider and chatId string", async () => {
    const { identifyUser, execute } = makeIdentifyUser();
    const middleware = createUserMiddleware(identifyUser);
    const ctx = makeCtx({ chatId: 456, from: { id: 456, is_bot: false, first_name: "Ana" } });
    const next = mock(() => Promise.resolve());

    await middleware(ctx as never, next);

    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledWith(new UserIdentity("telegram", "456"), {
      locale: undefined,
    });
  });

  it("should attach userId from the identified user to context", async () => {
    const { identifyUser } = makeIdentifyUser(validUserId);
    const middleware = createUserMiddleware(identifyUser);
    const ctx = makeCtx({ chatId: 789, from: { id: 789, is_bot: false } });
    const next = mock(() => Promise.resolve());

    await middleware(ctx as never, next);

    expect(ctx.userId).toBe(validUserId);
  });

  it("should pass the client locale so new users register in it", async () => {
    const { identifyUser, execute } = makeIdentifyUser();
    const middleware = createUserMiddleware(identifyUser);
    const ctx = makeCtx({
      chatId: 11,
      from: { id: 11, is_bot: false, language_code: "ca" },
    });

    await middleware(
      ctx as never,
      mock(() => Promise.resolve()),
    );

    expect(execute).toHaveBeenCalledWith(new UserIdentity("telegram", "11"), { locale: "ca" });
  });

  it("should set ctx.lang from the stored user language", async () => {
    const { identifyUser } = makeIdentifyUser(validUserId, "val");
    const middleware = createUserMiddleware(identifyUser);
    const ctx = makeCtx({ chatId: 12, from: { id: 12, is_bot: false } });

    await middleware(
      ctx as never,
      mock(() => Promise.resolve()),
    );

    expect(ctx.lang).toBe("val");
  });

  it("should call next() after setting context fields", async () => {
    const { identifyUser } = makeIdentifyUser();
    const middleware = createUserMiddleware(identifyUser);
    const ctx = makeCtx({ chatId: 200, from: { id: 200, is_bot: false } });
    const next = mock(() => Promise.resolve());

    await middleware(ctx as never, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it("should stop without identifying or calling next when chat is undefined", async () => {
    const { identifyUser, execute } = makeIdentifyUser();
    const middleware = createUserMiddleware(identifyUser);
    const ctx = makeCtx({ chatId: undefined, from: { id: 300, is_bot: false } });
    const next = mock(() => Promise.resolve());

    await middleware(ctx as never, next);

    expect(execute).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it("should stop without identifying or calling next when from is undefined", async () => {
    const { identifyUser, execute } = makeIdentifyUser();
    const middleware = createUserMiddleware(identifyUser);
    const ctx = { chat: { id: 400 }, from: undefined, requestId: "", userId: "" };
    const next = mock(() => Promise.resolve());

    await middleware(ctx as never, next);

    expect(execute).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it("should generate different requestIds for different updates", async () => {
    const { identifyUser } = makeIdentifyUser();
    const middleware = createUserMiddleware(identifyUser);
    const ctx1 = makeCtx({ chatId: 501, from: { id: 501, is_bot: false } });
    const ctx2 = makeCtx({ chatId: 502, from: { id: 502, is_bot: false } });
    const next = mock(() => Promise.resolve());

    await middleware(ctx1 as never, next);
    await middleware(ctx2 as never, next);

    expect(ctx1.requestId).not.toBe(ctx2.requestId);
  });
});
