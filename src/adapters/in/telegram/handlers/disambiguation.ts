import { InlineKeyboard } from "grammy";
import type { StationView } from "@/core/application/query/StationView";
import { getT } from "@/adapters/in/telegram/i18n";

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

/** `d|o|<candidateId>|<destinationId>` or `d|d|<candidateId>|<originId>`. */
export function buildDisambiguationKeyboard(
  field: "origin" | "destination",
  candidates: StationView[],
  otherId: string,
): InlineKeyboard {
  const f = field === "origin" ? "o" : "d";
  return keyboardOf(candidates, (id) => `d|${f}|${id}|${otherId}`);
}

/** Origin picked in the conversational flow (or when the destination is still unresolved). */
export const buildWizardOriginKeyboard = (candidates: StationView[]): InlineKeyboard =>
  keyboardOf(candidates, (id) => `sw|o|${id}`);

export const buildWizardDestinationKeyboard = (
  candidates: StationView[],
  originId: string,
): InlineKeyboard => keyboardOf(candidates, (id) => `sw|d|${id}|${originId}`);
