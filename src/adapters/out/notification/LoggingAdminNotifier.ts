import type { AdminNotifier } from "@/core/application/event/AdminNotifier";
import { logger } from "@/config/logger";

/** Used when there is no bot token (local, tests): the message only goes to the log. */
export class LoggingAdminNotifier implements AdminNotifier {
  async notify(message: string): Promise<void> {
    logger.info({ message }, "Admin notification (no Telegram configured)");
  }
}
