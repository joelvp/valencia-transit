import type { Context } from "grammy";
import type {
  LiveRouteControl,
  LiveRouteHealth,
  LiveRouteMode,
  LiveRouteStatus,
  LiveRouteVia,
} from "@/adapters/out/live-departures/provider-fgv/LiveRouteControl";

const MODES: readonly LiveRouteMode[] = ["direct", "proxy", "auto"];
const VIA_LABELS: Record<LiveRouteVia, string> = {
  direct: "",
  relay: " (Worker)",
  "http-proxy": " (proxy HTTP)",
};
const USAGE = "Uso: /fgv  |  /fgv route direct|proxy|auto";

/** Admin-only `/fgv`: live route status and manual route override. Silent for everyone else. */
export function fgvHandler(
  control: LiveRouteControl | undefined,
  adminChatId: string | undefined,
  timezone: string,
) {
  return async (ctx: Context): Promise<void> => {
    if (adminChatId === undefined || String(ctx.chat?.id) !== String(adminChatId).trim()) return;
    if (!control) {
      await ctx.reply("Live departures desactivadas.");
      return;
    }

    const [sub, arg, ...rest] = String(ctx.match ?? "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (sub === undefined) {
      await ctx.reply(formatStatus(control.status(), timezone));
      return;
    }
    const mode = MODES.find((m) => m === arg?.toLowerCase());
    if (sub.toLowerCase() !== "route" || !mode || rest.length > 0) {
      await ctx.reply(USAGE);
      return;
    }

    const result = control.setMode(mode);
    if (!result.ok) {
      await ctx.reply(`La ruta ${mode} no está configurada.`);
      return;
    }
    await ctx.reply(formatStatus(control.status(), timezone));
  };
}

function routeLabel(r: LiveRouteHealth): string {
  switch (r.state) {
    case "no_data":
      return "sin datos";
    case "ok":
      return "OK";
    case "failing":
      return `FALLANDO (${r.failuresInWindow}/${r.threshold})`;
    case "down":
      return "CAÍDA";
  }
}

function formatStatus(status: LiveRouteStatus, timezone: string): string {
  const time = new Intl.DateTimeFormat("es-ES", {
    timeZone: timezone,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const at = (date: Date | null) => (date ? time.format(date) : "nunca");
  const mode = status.mode === "auto" ? "auto" : `forzado ${status.mode}`;
  const lines = [
    "FGV en vivo",
    `Ruta en uso: ${status.current}`,
    `Ruta preferida: ${status.preferred}`,
    `Modo: ${mode}`,
    ...status.routes.map((r) => {
      const failure = r.lastFailureAt
        ? `${at(r.lastFailureAt)} (${r.lastFailureReason ?? "?"})`
        : "nunca";
      return `${r.route}${VIA_LABELS[r.via]}: ${routeLabel(r)} | último OK: ${at(r.lastSuccessAt)} | último fallo: ${failure}`;
    }),
  ];
  return lines.join("\n");
}
