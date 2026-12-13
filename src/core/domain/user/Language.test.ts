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
});
