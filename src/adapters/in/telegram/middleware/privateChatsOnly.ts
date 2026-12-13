import type { Context, MiddlewareFn } from "grammy";
import { logger } from "@/config/logger";

// Groups would share one user, language and wizard state: ignore them and leave.
export function privateChatsOnly(): MiddlewareFn<Context> {
  return async (ctx, next) => {
    const chat = ctx.chat;
    if (chat?.type === "private") {
      await next();
      return;
    }
    if (chat !== undefined) {
      logger.info({ chatType: chat.type }, "Non-private chat ignored, leaving");
      await ctx.leaveChat().catch((err: unknown) => {
        logger.warn({ err, chatType: chat.type }, "Could not leave non-private chat");
      });
    }
  };
}
