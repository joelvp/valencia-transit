import type { AdminNotifier } from "@/core/application/event/AdminNotifier";

type SendFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<Response>;

const SEND_TIMEOUT_MS = 10_000;

/** Posts to the admin chat through the Telegram Bot API (plain HTTP, no grammY instance). */
export class TelegramAdminNotifier implements AdminNotifier {
  constructor(
    private readonly botToken: string,
    private readonly adminChatId: string,
    private readonly fetchFn: SendFetch = fetch,
  ) {}

  async notify(message: string): Promise<void> {
    const response = await this.fetchFn(
      `https://api.telegram.org/bot${this.botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: this.adminChatId, text: message }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      },
    );
    if (!response.ok) {
      throw new Error(`Telegram sendMessage failed with status ${response.status}`);
    }
  }
}
