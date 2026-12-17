import { Keyboard } from "grammy";
import { getT, type Lang } from "./i18n";

export type MenuAction = "station" | "search" | "favorites" | "lines" | "settings";

const LANGS: Lang[] = ["es", "val", "en"];
const LABEL_KEYS = {
  station: "menuStation",
  search: "menuSearch",
  favorites: "menuFavorites",
  lines: "menuLines",
  settings: "menuSettings",
} as const;

/** Labels of keyboards sent before the menu changed; they keep working until the keyboard is resent. */
const LEGACY_LABELS: Record<string, MenuAction> = {
  "🔎 Buscar": "search",
  "🔎 Cercar": "search",
  "🔎 Search": "search",
};

export function mainKeyboard(lang: Lang): Keyboard {
  const t = getT(lang);
  return new Keyboard()
    .text(t(LABEL_KEYS.station))
    .text(t(LABEL_KEYS.search))
    .row()
    .text(t(LABEL_KEYS.favorites))
    .text(t(LABEL_KEYS.lines))
    .row()
    .text(t(LABEL_KEYS.settings))
    .persistent()
    .resized();
}

/** Matches the labels of every language so a keyboard from before a language change still works. */
export function menuActionOf(text: string | undefined): MenuAction | undefined {
  const label = text?.trim();
  if (!label) return undefined;
  for (const action of Object.keys(LABEL_KEYS) as MenuAction[]) {
    if (LANGS.some((lang) => getT(lang)(LABEL_KEYS[action]) === label)) return action;
  }
  return LEGACY_LABELS[label];
}
