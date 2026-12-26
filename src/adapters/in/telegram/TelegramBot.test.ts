import { describe, it, expect, mock, beforeAll } from "bun:test";
import type { UserFromGetMe } from "grammy/types";
import { makeFavorites, asFavorites } from "./handlers/favoritesTestSupport";
import { LiveRetryScheduler } from "./LiveRetryScheduler";
import { TelegramBot } from "@/adapters/in/telegram/TelegramBot";
import { InMemoryConversationStore } from "./conversation/InMemoryConversationStore";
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

function makeBot(disableRateLimit = true, adminChatId: string | undefined = "999") {
  const mockResolveStation = { execute: mock(() => Promise.resolve(null)) };
  const mockGetNextDepartures = { execute: mock(() => Promise.resolve(null)) };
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

  const bot = new TelegramBot({
    token: "fake-token",
    useCases: {
      resolveStation: mockResolveStation as never,
      getNextDepartures: mockGetNextDepartures as never,
      getStationDepartures: { execute: mock(() => Promise.resolve(null)) } as never,
      listLines: mockListLines as never,
      getLineStations: mockGetLineStations as never,
      identifyUser: mockIdentifyUser as never,
      changeUserLanguage: mockChangeUserLanguage as never,
    },
    support: {
      refresh: {
        scheduler: new LiveRetryScheduler(
          {
            intervalSeconds: 30,
            notYetIntervalSeconds: 60,
            firstIntervalSeconds: 30,
            notYetMaxAttempts: 4,
            maxAttempts: 4,
            maxConcurrent: 20,
          },
          async () => false,
        ),
      },
      favorites: asFavorites(makeFavorites()),
    },
    conversations: new InMemoryConversationStore(60_000),
    eventBus: mockEventBus as never,
    contactEmail: "privacy@example.com",
    admin: { chatId: adminChatId, liveRoute: undefined, timezone: "Europe/Madrid" },
    options: { botInfo: FAKE_BOT_INFO, disableRateLimit },
  });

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

      expect(calls.length).toBe(3);
      for (const c of calls) expect(c.command).toBe("start");
      expect(calls.map((c) => c.language_code).sort()).toEqual(["ca", "en", undefined]);
    });
  });

  describe("/fgv", () => {
    async function sendFgv(chatId: number): Promise<string[]> {
      const bot = makeBot();
      const texts: string[] = [];
      bot["bot"].api.config.use((_prev, method, payload) => {
        if (method === "sendMessage") texts.push((payload as { text: string }).text);
        return Promise.resolve({ ok: true, result: true } as never);
      });
      await bot.handleUpdate({
        update_id: 1,
        message: {
          message_id: 1,
          date: 0,
          chat: { id: chatId, type: "private", first_name: "T" },
          from: { id: chatId, is_bot: false, first_name: "T" },
          text: "/fgv",
          entities: [{ type: "bot_command", offset: 0, length: 4 }],
        },
      } as never);
      return texts;
    }

    it("should stay silent for non-admins instead of falling through to the search", async () => {
      expect(await sendFgv(42)).toEqual([]);
    });

    it("should answer the admin", async () => {
      expect(await sendFgv(999)).toEqual(["Live departures desactivadas."]);
    });
  });

  describe("admin /fgv menu", () => {
    type Cmd = { command: string; description: string };
    function fakeApi(bot: ReturnType<typeof makeBot>, existing: Cmd[] | "error") {
      const sets: { commands: Cmd[]; scope?: { chat_id: number } }[] = [];
      bot["bot"].api.config.use((_prev, method, payload) => {
        if (method === "getMyCommands") {
          return existing === "error"
            ? Promise.resolve({
                ok: false,
                error_code: 400,
                description: "chat not found",
              } as never)
            : Promise.resolve({ ok: true, result: existing } as never);
        }
        if (method === "setMyCommands") sets.push(payload as never);
        return Promise.resolve({ ok: true, result: true } as never);
      });
      return sets;
    }
    const names = (c: Cmd[]) => c.map((x) => x.command);

    it("should add fgv to the admin chat menu on language change only", async () => {
      const bot = makeBot();
      const sets = fakeApi(bot, []);
      await bot.setCommandsForChat(999, "en");
      await bot.setCommandsForChat(42, "en");
      expect(names(sets[0]!.commands)).toContain("fgv");
      expect(names(sets[1]!.commands)).not.toContain("fgv");
    });

    it("should replace an old admin menu with start + fgv keeping its language", async () => {
      const bot = makeBot();
      const sets = fakeApi(bot, [
        { command: "departure", description: "x" },
        { command: "fgv", description: "y" },
      ]);
      await bot.ensureAdminCommands();
      expect(names(sets[0]!.commands)).toEqual(["start", "fgv"]);
      expect(sets[0]!.commands[0]!.description).toBe("Main menu");
      expect(sets[0]!.scope?.chat_id).toBe(999);
    });

    it("should create start + fgv when the admin has no menu", async () => {
      const bot = makeBot();
      const sets = fakeApi(bot, []);
      await bot.ensureAdminCommands();
      expect(names(sets[0]!.commands)).toEqual(["start", "fgv"]);
    });

    it("should leave an admin menu that is already start + fgv untouched", async () => {
      const bot = makeBot();
      const sets = fakeApi(bot, [
        { command: "start", description: "Main menu" },
        { command: "fgv", description: "y" },
      ]);
      await bot.ensureAdminCommands();
      expect(sets).toEqual([]);
    });

    it("should only offer /start to regular chats", async () => {
      const bot = makeBot();
      const sets = fakeApi(bot, []);
      await bot.setCommandsForChat(42, "val");
      expect(sets[0]!.commands).toEqual([{ command: "start", description: "Menú principal" }]);
    });

    it("should not fail when Telegram rejects the admin chat", async () => {
      const bot = makeBot();
      const sets = fakeApi(bot, "error");
      await bot.ensureAdminCommands();
      expect(sets).toEqual([]);
    });

    it("should do nothing without an admin chat", async () => {
      const bot = makeBot(true, "");
      const sets = fakeApi(bot, []);
      await bot.ensureAdminCommands();
      expect(sets).toEqual([]);
    });

    it("should never put fgv in the default menus", async () => {
      const bot = makeBot();
      const sets = fakeApi(bot, []);
      await bot.setDefaultCommands();
      expect(sets.length).toBe(3);
      for (const s of sets) expect(names(s.commands)).not.toContain("fgv");
    });
  });
});
