import { describe, it, expect } from "bun:test";
import { FavoriteName } from "./FavoriteName.ts";
import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError.ts";

describe("FavoriteName", () => {
  it("should trim the value", () => {
    expect(new FavoriteName("  Casa  ").value).toBe("Casa");
  });

  it("should accept exactly 30 characters", () => {
    expect(new FavoriteName("a".repeat(30)).value).toHaveLength(30);
  });

  it("should reject empty or blank names", () => {
    expect(() => new FavoriteName("")).toThrow(InvalidArgumentError);
    expect(() => new FavoriteName("   ")).toThrow(InvalidArgumentError);
  });

  it("should reject names longer than 30 characters", () => {
    expect(() => new FavoriteName("a".repeat(31))).toThrow(InvalidArgumentError);
  });

  it("should be equal by value", () => {
    expect(new FavoriteName("Casa").equals(new FavoriteName(" Casa "))).toBe(true);
  });
});
