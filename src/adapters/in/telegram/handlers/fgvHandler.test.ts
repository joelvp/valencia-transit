import { describe, it, expect, mock } from "bun:test";
import { fgvHandler } from "./fgvHandler";
import type {
  LiveRouteControl,
  LiveRouteStatus,
} from "@/adapters/out/live-departures/provider-fgv/LiveRouteControl";

const STATUS: LiveRouteStatus = {
  current: "proxy",
  preferred: "direct",
  mode: "auto",
  routes: [
    {
      route: "direct",
      via: "direct",
      state: "down",
      failuresInWindow: 5,
      threshold: 5,
      lastSuccessAt: new Date("2026-12-13T20:00:00Z"),
      lastFailureAt: new Date("2026-12-13T20:43:00Z"),
      lastFailureReason: "proxy_refused",
    },
    {
      route: "proxy",
      via: "relay",
      state: "no_data",
      failuresInWindow: 0,
      threshold: 5,
      lastSuccessAt: null,
      lastFailureAt: null,
      lastFailureReason: null,
    },
  ],
};

function setup(chatId: number, match = "", adminChatId: string | null = "123") {
  const control = {
    status: mock<() => LiveRouteStatus>(() => STATUS),
    setMode: mock(() => ({ ok: true }) as const),
  } satisfies LiveRouteControl as unknown as LiveRouteControl & {
    setMode: ReturnType<typeof mock>;
    status: ReturnType<typeof mock<() => LiveRouteStatus>>;
  };
  const ctx = { chat: { id: chatId }, match, reply: mock(() => Promise.resolve()) };
  const run = (c: LiveRouteControl | null = control) =>
    fgvHandler(c ?? undefined, adminChatId ?? undefined, "Europe/Madrid")(ctx as never);
  const reply = () => (ctx.reply.mock.calls[0] as unknown as [string])[0];
  return { control, ctx, run, reply };
}

describe("fgvHandler", () => {
  it("should not reply to anyone but the admin", async () => {
    const { ctx, control, run } = setup(999, "route proxy");
    await run();
    expect(ctx.reply).not.toHaveBeenCalled();
    expect(control.setMode).not.toHaveBeenCalled();
  });

  it("should not reply to anyone when no admin is configured", async () => {
    const { ctx, run } = setup(123, "", null);
    await run();
    expect(ctx.reply).not.toHaveBeenCalled();
  });

  it("should reply with the status in the configured timezone", async () => {
    const { run, reply } = setup(123);
    await run();
    const text = reply();
    expect(text).toContain("Ruta en uso: proxy\nRuta preferida: direct");
    expect(text).toContain("Modo: auto");
    expect(text).toContain("direct: CAÍDA");
    expect(text).toContain("21:43:00 (proxy_refused)");
    expect(text).toContain("proxy (Worker): sin datos | último OK: nunca");
  });

  it("should name how the proxy route reaches FGV", async () => {
    const { control, run, reply } = setup(123);
    control.status.mockReturnValue({
      ...STATUS,
      routes: [{ ...STATUS.routes[1]!, via: "http-proxy" }],
    });
    await run();
    expect(reply()).toContain("proxy (proxy HTTP): sin datos");
  });

  it.each([
    ["no_data", 0, "sin datos"],
    ["ok", 0, "OK"],
    ["failing", 3, "FALLANDO (3/5)"],
    ["down", 5, "CAÍDA"],
  ] as const)("should label the %s state as '%s'", async (state, failures, label) => {
    const { control, run, reply } = setup(123);
    control.status.mockReturnValue({
      ...STATUS,
      routes: [{ ...STATUS.routes[1]!, state, failuresInWindow: failures }],
    });
    await run();
    expect(reply()).toContain(`proxy (Worker): ${label} |`);
  });

  it("should apply a route mode and reply with the new status", async () => {
    const { control, run, reply } = setup(123, "route proxy");
    await run();
    expect(control.setMode).toHaveBeenCalledWith("proxy");
    expect(reply()).toContain("FGV en vivo");
  });

  it("should accept auto in any case", async () => {
    const { control, run } = setup(123, "ROUTE Auto");
    await run();
    expect(control.setMode).toHaveBeenCalledWith("auto");
  });

  it("should say so when the route is not configured", async () => {
    const { control, run, reply } = setup(123, "route proxy");
    control.setMode.mockReturnValue({ ok: false, reason: "route_unavailable" });
    await run();
    expect(reply()).toBe("La ruta proxy no está configurada.");
  });

  it.each(["route", "route foo", "foo", "route proxy extra"])(
    "should reply with usage for '%s'",
    async (match) => {
      const { control, run, reply } = setup(123, match);
      await run();
      expect(reply()).toContain("Uso:");
      expect(control.setMode).not.toHaveBeenCalled();
    },
  );

  it("should say live departures are off when there is no control", async () => {
    const { run, reply } = setup(123);
    await run(null);
    expect(reply()).toBe("Live departures desactivadas.");
  });
});
