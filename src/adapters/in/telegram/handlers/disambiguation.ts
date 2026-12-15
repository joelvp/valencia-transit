import { InlineKeyboard } from "grammy";
import type { StationView } from "@/core/application/query/StationView";
import { getT } from "@/adapters/in/telegram/i18n";
import { encodeCallback } from "@/adapters/in/telegram/callbackData";

export function formatDisambiguation(
  t: ReturnType<typeof getT>,
  field: "origin" | "destination",
): string {
  const key = field === "origin" ? "disambiguationOrigin" : "disambiguationDestination";
  return t(key);
}

function keyboardOf(
  candidates: StationView[],
  data: (stationId: string) => string,
): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const candidate of candidates) keyboard.text(candidate.name, data(candidate.id)).row();
  return keyboard;
}

/** Picks the ambiguous `field`; `otherId` is the station already resolved. */
export function buildDisambiguationKeyboard(
  field: "origin" | "destination",
  candidates: StationView[],
  otherId: string,
): InlineKeyboard {
  return keyboardOf(candidates, (id) =>
    encodeCallback(
      field === "origin"
        ? { type: "pick_origin", originId: id, destinationId: otherId }
        : { type: "pick_destination", originId: otherId, destinationId: id },
    ),
  );
}

/** Origin picked in the conversational flow (or when the destination is still unresolved). */
export const buildWizardOriginKeyboard = (candidates: StationView[]): InlineKeyboard =>
  keyboardOf(candidates, (id) => encodeCallback({ type: "wizard_origin", originId: id }));

export const buildWizardDestinationKeyboard = (
  candidates: StationView[],
  originId: string,
): InlineKeyboard =>
  keyboardOf(candidates, (id) =>
    encodeCallback({ type: "wizard_destination", originId, destinationId: id }),
  );
