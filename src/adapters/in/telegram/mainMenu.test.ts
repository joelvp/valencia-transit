import { describe, it, expect, beforeAll } from "bun:test";
import { initI18n, getT, type Lang } from "./i18n";
import { mainKeyboard, menuActionOf } from "./mainMenu";

beforeAll(async () => {
  await initI18n();
});

describe("menuActionOf", () => {
  const cases = [
    ["menuStation", "station"],
    ["menuSearch", "search"],
    ["menuFavorites", "favorites"],
    ["menuLines", "lines"],
    ["menuSettings", "settings"],
  ] as const;

  for (const lang of ["es", "val", "en"] as Lang[]) {
    for (const [key, action] of cases) {
      it(`should map the ${lang} label ${key} to ${action}`, () => {
        expect(menuActionOf(getT(lang)(key))).toBe(action);
      });
    }
  }

  it("should ignore surrounding whitespace", () => {
    expect(menuActionOf(`  ${getT("en")("menuSearch")}\n`)).toBe("search");
  });

  it("should keep the old Search labels opening the journey search", () => {
    for (const label of ["🔎 Buscar", "🔎 Cercar", "🔎 Search"]) {
      expect(menuActionOf(label)).toBe("search");
    }
  });

  it("should return undefined for ordinary text", () => {
    expect(menuActionOf("Xàtiva - Colón")).toBeUndefined();
    expect(menuActionOf(undefined)).toBeUndefined();
  });
});

describe("mainKeyboard", () => {
  it("should be a persistent, resized keyboard in the given language", () => {
    const kb = mainKeyboard("en");
    expect(kb.is_persistent).toBe(true);
    expect(kb.resize_keyboard).toBe(true);
    expect(kb.keyboard.map((row) => row.map((b) => (b as { text: string }).text))).toEqual([
      ["🔎 Station", "🧭 Journey"],
      ["⭐ Favourites", "🚇 Lines"],
      ["⚙️ Settings"],
    ]);
  });
});
