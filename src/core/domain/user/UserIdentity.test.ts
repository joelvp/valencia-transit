import { describe, it, expect } from "bun:test";
import { UserIdentity } from "./UserIdentity.ts";

describe("UserIdentity", () => {
  it("should create with provider and providerId", () => {
    const identity = new UserIdentity("telegram", "123");
    expect(identity.provider).toBe("telegram");
    expect(identity.providerId).toBe("123");
  });

  it("should throw on empty provider", () => {
    expect(() => new UserIdentity("", "123")).toThrow("provider");
  });

  it("should throw on blank providerId", () => {
    expect(() => new UserIdentity("telegram", "  ")).toThrow("providerId");
  });

  it("should be equal when provider and providerId match", () => {
    expect(new UserIdentity("telegram", "1").equals(new UserIdentity("telegram", "1"))).toBe(true);
  });

  it("should not be equal when either part differs", () => {
    const base = new UserIdentity("telegram", "1");
    expect(base.equals(new UserIdentity("telegram", "2"))).toBe(false);
    expect(base.equals(new UserIdentity("web", "1"))).toBe(false);
  });
});
