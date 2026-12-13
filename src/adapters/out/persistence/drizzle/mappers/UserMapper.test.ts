import { describe, it, expect } from "bun:test";
import { UserMapper } from "./UserMapper";
import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import { UserIdentity } from "@/core/domain/user/UserIdentity";
import { Language } from "@/core/domain/user/Language";

const id = "550e8400-e29b-41d4-a716-446655440000";
const first = new Date("2026-01-01T10:00:00Z");
const last = new Date("2026-01-02T10:00:00Z");

describe("UserMapper", () => {
  it("should map rows to a User with its identities", () => {
    const user = UserMapper.toDomain({ id, language: "en", firstSeenAt: first, lastSeenAt: last }, [
      { provider: "telegram", providerId: "42" },
    ]);

    expect(user.id.value).toBe(id);
    expect(user.language.value).toBe("en");
    expect(user.firstSeenAt).toEqual(first);
    expect(user.lastSeenAt).toEqual(last);
    expect(user.hasIdentity(new UserIdentity("telegram", "42"))).toBe(true);
  });

  it("should fall back to the default language when the column is null", () => {
    const user = UserMapper.toDomain(
      { id, language: null, firstSeenAt: first, lastSeenAt: last },
      [],
    );

    expect(user.language.value).toBe("es");
  });

  it("should map a User to user and identity inserts", () => {
    const user = new User(new UserId(id), new Language("val"), first, last, [
      new UserIdentity("telegram", "42"),
    ]);

    expect(UserMapper.toPersistence(user)).toEqual({
      user: { id, language: "val", firstSeenAt: first, lastSeenAt: last },
      identities: [{ userId: id, provider: "telegram", providerId: "42" }],
    });
  });
});
