import { describe, it, expect } from "bun:test";
import { Language } from "./Language.ts";

describe("Language", () => {
  it.each(["es", "val", "en"])("should accept %s", (value) => {
    expect(new Language(value).value).toBe(value);
  });

  it("should throw on unsupported language", () => {
    expect(() => new Language("fr")).toThrow("Invalid language");
  });

  it("should throw on empty string", () => {
    expect(() => new Language("")).toThrow();
  });

  it("should default to es", () => {
    expect(Language.default().value).toBe("es");
  });

  it("should compare by value", () => {
    expect(new Language("en").equals(new Language("en"))).toBe(true);
    expect(new Language("en").equals(new Language("val"))).toBe(false);
  });

  const cases: [string | undefined, "es" | "val" | "en"][] = [
    ["en", "en"],
    ["en-US", "en"],
    ["EN", "en"],
    ["en_GB", "en"],
    ["es", "es"],
    ["es-419", "es"],
    ["ES_mx", "es"],
    ["ca", "val"],
    ["ca-ES", "val"],
    ["ca-ES-valencia", "val"],
    ["CA_es", "val"],
    ["gl", "es"],
    ["fr", "es"],
    ["", "es"],
    ["-", "es"],
    ["???", "es"],
    [undefined, "es"],
  ];

  for (const [tag, expected] of cases) {
    it(`should map locale ${JSON.stringify(tag)} to ${expected}`, () => {
      expect(Language.fromLocale(tag).value).toBe(expected);
    });
  }
});
