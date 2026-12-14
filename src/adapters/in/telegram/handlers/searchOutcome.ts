import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { GetNextDeparturesResult } from "@/core/application/query/GetNextDepartures";
import { getT } from "@/adapters/in/telegram/i18n";
import { formatNoMoreToday } from "./formatters";
import {
  deliverDepartures,
  editIgnoringNotModified,
  editSender,
  recordSearch,
  replySender,
  type DeliveryDeps,
  type ViewSender,
} from "./departureMessage";

type Translate = ReturnType<typeof getT>;
type NonDepartures = Exclude<GetNextDeparturesResult, { type: "departures" }>;

export interface OutcomeSender {
  view: ViewSender;
  text: (text: string, html: boolean) => Promise<void>;
}

export const replyOutcome = (ctx: ExtendedContext): OutcomeSender => ({
  view: replySender(ctx),
  text: async (text, html) => {
    await (html ? ctx.reply(text, { parse_mode: "HTML" }) : ctx.reply(text));
  },
});

export const editOutcome = (ctx: ExtendedContext): OutcomeSender => ({
  view: editSender(ctx),
  text: (text, html) =>
    editIgnoringNotModified(() =>
      html ? ctx.editMessageText(text, { parse_mode: "HTML" }) : ctx.editMessageText(text),
    ),
});

/** The single mapping from a search outcome without departures to the text the user sees. */
export function outcomeText(t: Translate, result: NonDepartures): { text: string; html: boolean } {
  switch (result.type) {
    case "no_more_today":
      return {
        text: formatNoMoreToday(
          t,
          result.origin.name,
          result.destination.name,
          result.firstTomorrow,
          result.lineId,
        ),
        html: true,
      };
    case "not_connected":
      return {
        text: t("errNoConn", { origin: result.origin.name, destination: result.destination.name }),
        html: false,
      };
    case "no_service":
    case "no_active_service":
      return { text: t("errNoService"), html: false };
    case "station_not_found":
      return { text: t("errInvalidData"), html: false };
  }
}

/** Sends whatever a search returned; `record` also stores the journey in the user's history. */
export async function deliverOutcome(
  ctx: ExtendedContext,
  deps: DeliveryDeps,
  t: Translate,
  result: GetNextDeparturesResult,
  send: OutcomeSender,
  options: { record: boolean; updatedAt?: Date },
): Promise<void> {
  if (result.type === "departures") {
    const saved = options.record
      ? await recordSearch(ctx, deps, result.origin.id, result.destination.id)
      : undefined;
    await deliverDepartures(ctx, deps, t, result, send.view, options.updatedAt, saved);
    return;
  }
  if (result.type === "no_more_today" && options.record) {
    await recordSearch(ctx, deps, result.origin.id, result.destination.id);
  }
  const { text, html } = outcomeText(t, result);
  await send.text(text, html);
}
