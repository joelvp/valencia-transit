import type { Context, MiddlewareFn } from "grammy";
import type { IdentifyUser } from "@/core/application/command/IdentifyUser";
import { UserIdentity } from "@/core/domain/user/UserIdentity";

export interface UserContext {
  requestId: string;
  userId: string;
}

export type ExtendedContext = Context & UserContext;

export function createUserMiddleware(identifyUser: IdentifyUser): MiddlewareFn<ExtendedContext> {
  return async (ctx, next) => {
    const chatId = ctx.chat?.id;
    if (chatId === undefined || ctx.from === undefined) return;

    ctx.requestId = crypto.randomUUID();
    const id = await identifyUser.execute(new UserIdentity("telegram", chatId.toString()));
    ctx.userId = id.value;

    await next();
  };
}
