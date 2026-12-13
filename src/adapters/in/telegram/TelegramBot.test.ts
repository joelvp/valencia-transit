import { describe, it, expect, mock, beforeAll } from "bun:test";
import type { UserFromGetMe } from "grammy/types";
import { LiveRetryScheduler } from "./LiveRetryScheduler";
import { TelegramBot } from "@/adapters/in/telegram/TelegramBot";
import { initI18n, getT } from "@/adapters/in/telegram/i18n";

const FAKE_BOT_INFO = {
  id: 123456789,
  is_bot: true,
  first_name: "TestBot",
  username: "testbot",
  can_join_groups: true,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
} as UserFromGetMe;

function makeBot(disableRateLimit = true) {
  const mockSearchNextDepartures = { execute: mock(() => Promise.resolve(null)) };
  const mockFindStation = { execute: mock(() => Promise.resolve(null)) };
  const mockListLines = { execute: mock(() => Promise.resolve([])) };
  const mockGetLineStations = { execute: mock(() => Promise.resolve(null)) };
  const mockEventBus = { publish: mock(() => Promise.resolve()) };
  const mockIdentifyUser = {
    execute: mock(() =>
      Promise.resolve({
        id: { value: "550e8400-e29b-41d4-a716-446655440000" },
        language: { value: "es" },
      }),
    ),
  };
  const mockChangeUserLanguage = { execute: mock(() => Promise.resolve()) };

  const bot = new TelegramBot(
    "fake-token",
    mockSearchNextDepartures as never,
    mockFindStation as never,
    mockListLines as never,
    mockGetLineStations as never,
    mockEventBus as never,
    mockIdentifyUser as never,
    mockChangeUserLanguage as never,
    "privacy@example.com",
    {
      scheduler: new LiveRetryScheduler(
        { intervalSeconds: 30, maxAttempts: 4, maxConcurrent: 20 },
        async () => false,
      ),
      stationNameOf: async () => null,
    },
    { botInfo: FAKE_BOT_INFO, disableRateLimit },
  );

  return bot;
}

describe("TelegramBot", () => {
  beforeAll(async () => {
    await initI18n();
  });

  describe("isPolling", () => {
    it("should be false until the bot starts polling Telegram", () => {
      expect(makeBot().isPolling()).toBe(false);
    });
  });

  describe("rate limit", () => {
    async function floodAndCollectReplies(languageCode: string): Promise<string[]> {
      const bot = makeBot(false);
      const texts: string[] = [];
      bot["bot"].api.config.use((_prev, method, payload) => {
        if (method === "sendMessage") texts.push((payload as { text: string }).text);
        return Promise.resolve({ ok: true, result: true } as never);
      });
      for (let i = 1; i <= 4; i++) {
        await bot.handleUpdate({
          update_id: i,
          message: {
            message_id: i,
            date: 0,
            chat: { id: 42, type: "private", first_name: "T" },
            from: { id: 42, is_bot: false, first_name: "T", language_code: languageCode },
            text: "/ayuda",
          },
        } as never);
      }
      return texts;
    }

    it("should warn in the client locale without touching the user lookup", async () => {
      const texts = await floodAndCollectReplies("en");
      expect(texts.at(-1)).toBe(getT("en")("rateLimitExceeded"));
    });

    it("should fall back to Spanish for unsupported locales", async () => {
      const texts = await floodAndCollectReplies("fr");
      expect(texts.at(-1)).toBe(getT("es")("rateLimitExceeded"));
    });
  });

  describe("setDefaultCommands", () => {
    it("should set the default menu plus English and Valencian menus by client language", async () => {
      const bot = makeBot();
      const calls: { command: string; language_code?: string }[] = [];
      bot["bot"].api.config.use((_prev, method, payload) => {
        if (method === "setMyCommands") {
          const p = payload as { commands: { command: string }[]; language_code?: string };
          calls.push({ command: p.commands[0]!.command, language_code: p.language_code });
        }
        return Promise.resolve({ ok: true, result: true } as never);
      });

      await bot.setDefaultCommands();

      expect(calls).toContainEqual({ command: "salida", language_code: undefined });
      expect(calls).toContainEqual({ command: "departure", language_code: "en" });
      expect(calls).toContainEqual({ command: "eixida", language_code: "ca" });
    });
  });
});
