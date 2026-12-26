import { CallbackDataTooLongError } from "./CallbackDataTooLongError";
import type { Lang } from "./i18n";

export type SettingsScreen = "lang" | "privacy" | "help";

/**
 * Every button the bot sends. Wire formats are in `wireFormat`; keep them stable, since buttons
 * already sent keep working. `return` carries the journey shown; the handler searches its reverse.
 */
export type CallbackAction =
  | { type: "refresh"; originId: string; destinationId: string }
  | { type: "favorite_save"; originId: string; destinationId: string }
  | { type: "favorite_remove"; originId: string; destinationId: string }
  | { type: "favorite_edit"; originId: string; destinationId: string }
  | { type: "favorite_move_up"; originId: string; destinationId: string }
  | { type: "favorite_rename"; originId: string; destinationId: string }
  | { type: "list_edit" }
  | { type: "list_done" }
  | { type: "list_remove"; originId: string; destinationId: string }
  | { type: "go"; originId: string; destinationId: string }
  | { type: "return"; originId: string; destinationId: string }
  | { type: "language"; lang: Lang }
  | { type: "line_stations"; lineId: string }
  | { type: "location"; stationId: string; latitude: number; longitude: number }
  | { type: "wizard_origin"; originId: string }
  | { type: "wizard_destination"; originId: string; destinationId: string }
  | { type: "pick_origin"; originId: string; destinationId: string }
  | { type: "pick_destination"; originId: string; destinationId: string }
  | { type: "station_board"; stationId: string; refresh: boolean }
  | { type: "station_go"; stationId: string }
  | { type: "station_save"; stationId: string }
  | { type: "station_unsave"; stationId: string }
  | { type: "station_list_remove"; stationId: string }
  | { type: "settings"; screen: SettingsScreen }
  | { type: "cancel" };

export type ActionOf<T extends CallbackAction["type"]> = Extract<CallbackAction, { type: T }>;

export const MAX_CALLBACK_BYTES = 64;

const LANGS: readonly string[] = ["es", "val", "en"];
const SCREENS: readonly string[] = ["lang", "privacy", "help"];

export function encodeCallback(action: CallbackAction): string {
  const data = wireFormat(action);
  const bytes = new TextEncoder().encode(data).length;
  if (bytes > MAX_CALLBACK_BYTES) {
    throw new CallbackDataTooLongError(data, bytes, MAX_CALLBACK_BYTES);
  }
  return data;
}

function wireFormat(action: CallbackAction): string {
  switch (action.type) {
    case "refresh":
      return `rf|${action.originId}|${action.destinationId}`;
    case "favorite_save":
      return `fv|s|${action.originId}|${action.destinationId}`;
    case "favorite_remove":
      return `fv|r|${action.originId}|${action.destinationId}`;
    case "favorite_edit":
      return `fve|${action.originId}|${action.destinationId}`;
    case "favorite_move_up":
      return `fvu|${action.originId}|${action.destinationId}`;
    case "favorite_rename":
      return `fvn|${action.originId}|${action.destinationId}`;
    case "list_edit":
      return "fvl|e";
    case "list_done":
      return "fvl|v";
    case "list_remove":
      return `fvl|r|${action.originId}|${action.destinationId}`;
    case "go":
      return `go|${action.originId}|${action.destinationId}`;
    case "return":
      return `rv|${action.originId}|${action.destinationId}`;
    case "language":
      return `lang|${action.lang}`;
    case "line_stations":
      return `li|${action.lineId}`;
    case "location":
      return `loc|${action.stationId}|${action.latitude.toFixed(6)}|${action.longitude.toFixed(6)}`;
    case "wizard_origin":
      return `sw|o|${action.originId}`;
    case "wizard_destination":
      return `sw|d|${action.destinationId}|${action.originId}`;
    case "pick_origin":
      return `d|o|${action.originId}|${action.destinationId}`;
    case "pick_destination":
      return `d|d|${action.destinationId}|${action.originId}`;
    case "station_board":
      return `sb|${action.refresh ? "r" : "o"}|${action.stationId}`;
    case "station_go":
      return `sg|${action.stationId}`;
    case "station_save":
      return `fs|s|${action.stationId}`;
    case "station_unsave":
      return `fs|r|${action.stationId}`;
    case "station_list_remove":
      return `fs|l|${action.stationId}`;
    case "settings":
      return `set|${action.screen}`;
    case "cancel":
      return "cx";
    default:
      return assertNever(action);
  }
}

/** Null when the data is not something this bot sends. */
export function decodeCallback(data: string): CallbackAction | null {
  const parts = data.split("|");
  const [kind, a, b, c] = parts;
  const n = parts.length;
  switch (kind) {
    case "rf":
      return n === 3 && a && b ? { type: "refresh", originId: a, destinationId: b } : null;
    case "fv":
      if (n !== 4 || !b || !c) return null;
      if (a === "s") return { type: "favorite_save", originId: b, destinationId: c };
      return a === "r" ? { type: "favorite_remove", originId: b, destinationId: c } : null;
    case "fve":
      return n === 3 && a && b ? { type: "favorite_edit", originId: a, destinationId: b } : null;
    case "fvu":
      return n === 3 && a && b ? { type: "favorite_move_up", originId: a, destinationId: b } : null;
    case "fvn":
      return n === 3 && a && b ? { type: "favorite_rename", originId: a, destinationId: b } : null;
    case "fvl":
      if (n === 2 && a === "e") return { type: "list_edit" };
      if (n === 2 && a === "v") return { type: "list_done" };
      return n === 4 && a === "r" && b && c
        ? { type: "list_remove", originId: b, destinationId: c }
        : null;
    case "go":
      return n === 3 && a && b ? { type: "go", originId: a, destinationId: b } : null;
    case "rv":
      return n === 3 && a && b ? { type: "return", originId: a, destinationId: b } : null;
    case "lang":
      return n === 2 && a && LANGS.includes(a) ? { type: "language", lang: a as Lang } : null;
    case "li":
      return n === 2 && a ? { type: "line_stations", lineId: a } : null;
    case "loc":
      return n === 4 && a ? decodeLocation(a, b, c) : null;
    case "sw":
      if (n === 3 && a === "o" && b) return { type: "wizard_origin", originId: b };
      return n === 4 && a === "d" && b && c
        ? { type: "wizard_destination", destinationId: b, originId: c }
        : null;
    case "d":
      if (n !== 4 || !b || !c) return null;
      if (a === "o") return { type: "pick_origin", originId: b, destinationId: c };
      return a === "d" ? { type: "pick_destination", destinationId: b, originId: c } : null;
    case "sb":
      return n === 3 && (a === "o" || a === "r") && b
        ? { type: "station_board", stationId: b, refresh: a === "r" }
        : null;
    case "sg":
      return n === 2 && a ? { type: "station_go", stationId: a } : null;
    case "fs":
      if (n !== 3 || !b) return null;
      if (a === "s") return { type: "station_save", stationId: b };
      if (a === "r") return { type: "station_unsave", stationId: b };
      return a === "l" ? { type: "station_list_remove", stationId: b } : null;
    case "set":
      return n === 2 && a && SCREENS.includes(a)
        ? { type: "settings", screen: a as SettingsScreen }
        : null;
    case "cx":
      return n === 1 ? { type: "cancel" } : null;
    default:
      return null;
  }
}

function decodeLocation(
  stationId: string,
  lat: string | undefined,
  lon: string | undefined,
): CallbackAction | null {
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!lat || !lon || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { type: "location", stationId, latitude, longitude };
}

export function assertNever(value: never): never {
  throw new Error(`Unhandled callback action: ${JSON.stringify(value)}`);
}
