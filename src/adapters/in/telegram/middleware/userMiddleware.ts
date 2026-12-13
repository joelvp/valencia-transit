import type { Context, MiddlewareFn } from "grammy";
import type { IdentifyUser } from "@/core/application/command/IdentifyUser";
import type { Lang } from "@/adapters/in/telegram/i18n";
import { UserIdentity } from "@/core/domain/user/UserIdentity";

export interface UserContext {
  requestId: string;
  userId: string;
  lang: Lang;
}

export type ExtendedContext = Context & UserContext;

export function createUserMiddleware(identifyUser: IdentifyUser): MiddlewareFn<ExtendedContext> {
  return async (ctx, next) => {
    const chatId = ctx.chat?.id;
    if (chatId === undefined || ctx.from === undefined) return;

    ctx.requestId = crypto.randomUUID();
    const user = await identifyUser.execute(new UserIdentity("telegram", chatId.toString()), {
      locale: ctx.from.language_code,
    });
    ctx.userId = user.id.value;
    ctx.lang = user.language.value;

    await next();
  };
}
