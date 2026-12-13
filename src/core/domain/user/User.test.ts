import { describe, it, expect } from "bun:test";
import { User } from "./User.ts";
import { UserId } from "./UserId.ts";
import { UserIdentity } from "./UserIdentity.ts";
import { Language } from "./Language.ts";
import { UserRegistered } from "./UserRegistered.ts";
import { UserLanguageChanged } from "./UserLanguageChanged.ts";

const uuid1 = "550e8400-e29b-41d4-a716-446655440000";
const uuid2 = "6ba7b810-9dad-41d4-80b4-00c04fd430c8";
const identity = new UserIdentity("telegram", "42");
const t0 = new Date("2026-01-01T10:00:00Z");

function makeUser(uuid = uuid1): User {
  return User.register(new UserId(uuid), identity, t0);
}

describe("User", () => {
  it("should register with default language, identity and seen dates", () => {
    const user = makeUser();
    expect(user.language.value).toBe("es");
    expect(user.firstSeenAt).toEqual(t0);
    expect(user.lastSeenAt).toEqual(t0);
    expect(user.hasIdentity(identity)).toBe(true);
  });

  it("should register with the given language", () => {
    const user = User.register(new UserId(uuid1), identity, t0, new Language("en"));
    expect(user.language.value).toBe("en");
  });

  it("should not have an identity it was not registered with", () => {
    expect(makeUser().hasIdentity(new UserIdentity("telegram", "43"))).toBe(false);
  });

  it("should advance lastSeenAt when marked seen later", () => {
    const user = makeUser();
    const later = new Date("2026-01-02T10:00:00Z");
    user.markSeen(later);
    expect(user.lastSeenAt).toEqual(later);
    expect(user.firstSeenAt).toEqual(t0);
  });

  it("should never move lastSeenAt backwards", () => {
    const user = makeUser();
    user.markSeen(new Date("2025-12-31T10:00:00Z"));
    expect(user.lastSeenAt).toEqual(t0);
  });

  it("should change language", () => {
    const user = makeUser();
    user.changeLanguage(new Language("val"));
    expect(user.language.value).toBe("val");
  });

  it("should be equal to another user with the same id", () => {
    const other = new User(new UserId(uuid1), new Language("en"), t0, t0, []);
    expect(makeUser().equals(other)).toBe(true);
  });

  it("should not be equal to a user with a different id", () => {
    expect(makeUser(uuid1).equals(makeUser(uuid2))).toBe(false);
  });
  describe("events", () => {
    it("should record UserRegistered on register", () => {
      const events = User.register(
        new UserId(uuid1),
        identity,
        t0,
        new Language("val"),
      ).pullEvents();

      expect(events).toHaveLength(1);
      const event = events[0] as UserRegistered;
      expect(event).toBeInstanceOf(UserRegistered);
      expect([event.userId, event.language, event.aggregateType]).toEqual([uuid1, "val", "user"]);
    });

    it("should record UserLanguageChanged when the language changes", () => {
      const user = makeUser();
      user.pullEvents();

      user.changeLanguage(new Language("en"));

      const events = user.pullEvents();
      expect(events).toHaveLength(1);
      const event = events[0] as UserLanguageChanged;
      expect(event).toBeInstanceOf(UserLanguageChanged);
      expect([event.language, event.userId, event.aggregateId]).toEqual(["en", uuid1, uuid1]);
    });

    it("should record nothing when the language is unchanged", () => {
      const user = makeUser();
      user.pullEvents();

      user.changeLanguage(new Language("es"));

      expect(user.pullEvents()).toEqual([]);
    });

    it("should clear the events once pulled", () => {
      const user = makeUser();

      expect(user.pullEvents()).toHaveLength(1);
      expect(user.pullEvents()).toEqual([]);
    });

    it("should record nothing when restored from persistence", () => {
      const user = new User(new UserId(uuid1), new Language("es"), t0, t0, [identity]);

      expect(user.pullEvents()).toEqual([]);
    });

    it("should carry the trace id it is correlated with", () => {
      const event = makeUser().pullEvents()[0]!;
      expect(event.traceId).toBeUndefined();

      event.correlateWith("trace-1");

      expect(event.traceId).toBe("trace-1");
    });
  });
});
