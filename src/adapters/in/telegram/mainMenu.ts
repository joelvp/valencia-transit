import { Keyboard } from "grammy";
import { getT, type Lang } from "./i18n";

export type MenuAction = "search" | "favorites" | "lines" | "settings";

const LANGS: Lang[] = ["es", "val", "en"];
const LABEL_KEYS = {
  search: "menuSearch",
  favorites: "menuFavorites",
  lines: "menuLines",
  settings: "menuSettings",
} as const;

export function mainKeyboard(lang: Lang): Keyboard {
  const t = getT(lang);
  return new Keyboard()
    .text(t(LABEL_KEYS.search))
    .text(t(LABEL_KEYS.favorites))
    .row()
    .text(t(LABEL_KEYS.lines))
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
  return undefined;
}
