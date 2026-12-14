import { describe, it, expect } from "bun:test";
import { TelegramAdminNotifier } from "./TelegramAdminNotifier";

describe("TelegramAdminNotifier", () => {
  it("should post the message to the admin chat via sendMessage", async () => {
    const calls: { url: string; body: string }[] = [];
    const notifier = new TelegramAdminNotifier("TOKEN", "42", async (url, init) => {
      calls.push({ url, body: init.body });
      return new Response("{}");
    });

    await notifier.notify("hola");

    expect(calls[0]!.url).toBe("https://api.telegram.org/botTOKEN/sendMessage");
    expect(JSON.parse(calls[0]!.body)).toEqual({ chat_id: "42", text: "hola" });
  });

  it("should reject when Telegram answers with an error", async () => {
    const notifier = new TelegramAdminNotifier(
      "T",
      "42",
      async () => new Response("no", { status: 401 }),
    );
    await expect(notifier.notify("x")).rejects.toThrow("401");
  });

  it("should send a JSON POST with an abort signal", async () => {
    let captured: { method: string; headers: Record<string, string>; signal: AbortSignal } | null =
      null;
    const notifier = new TelegramAdminNotifier("T", "42", async (_url, init) => {
      captured = init;
      return new Response("{}");
    });
    await notifier.notify("x");
    expect(captured!.method).toBe("POST");
    expect(captured!.headers["Content-Type"]).toBe("application/json");
    expect(captured!.signal).toBeInstanceOf(AbortSignal);
  });

  it("should keep special characters in the message intact", async () => {
    let body = "";
    const notifier = new TelegramAdminNotifier("T", "42", async (_url, init) => {
      body = init.body;
      return new Response("{}");
    });
    await notifier.notify('⚠️ [dev] "FGV" <caído> & más\nlínea');
    expect(JSON.parse(body).text).toBe('⚠️ [dev] "FGV" <caído> & más\nlínea');
  });

  it("should propagate network failures from fetch", async () => {
    const notifier = new TelegramAdminNotifier("T", "42", async () => {
      throw new Error("offline");
    });
    await expect(notifier.notify("x")).rejects.toThrow("offline");
  });
});
