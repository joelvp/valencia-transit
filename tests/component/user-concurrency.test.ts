import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase } from "../helpers/db";
import { ChangeUserLanguage } from "@/core/application/command/ChangeUserLanguage";
import { IdentifyUser } from "@/core/application/command/IdentifyUser";
import type { EventBus } from "@/core/application/event/EventBus";
import { Language } from "@/core/domain/user/Language";
import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import { UserIdentity } from "@/core/domain/user/UserIdentity";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const otherUserId = new UserId("550e8400-e29b-41d4-a716-446655440001");
const identity = new UserIdentity("telegram", "1");
const otherIdentity = new UserIdentity("telegram", "2");
const REGISTERED_AT = new Date("2026-01-01T00:00:00Z");
const ROUNDS = 10;

describe("User concurrency Component Test", () => {
  let container: Container;
  let identify: IdentifyUser;
  let changeLanguage: ChangeUserLanguage;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearDatabase(container.db);
    await container.userRepository.save(User.register(userId, identity, REGISTERED_AT));
    await container.userRepository.save(User.register(otherUserId, otherIdentity, REGISTERED_AT));

    const eventBus: EventBus = { publish: () => Promise.resolve() };
    const repo = container.userRepository;
    const tx = container.transactionManager;
    identify = new IdentifyUser(repo, tx, eventBus);
    changeLanguage = new ChangeUserLanguage(repo, tx, eventBus);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  it("should keep the new language and update lastSeenAt when identify races with a change", async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const language = new Language(i % 2 === 0 ? "en" : "val");
      const seenAt = new Date(REGISTERED_AT.getTime() + (i + 1) * 60_000);
      await container.userRepository.save(User.register(userId, identity, REGISTERED_AT));
      await changeLanguage.execute(userId, new Language("es"));

      const [, result] = await Promise.all([
        identify.execute(identity, { now: seenAt }),
        changeLanguage.execute(userId, language),
      ]);

      expect(result.status).toBe("changed");
      const user = await container.userRepository.findById(userId);
      expect(user!.language.value).toBe(language.value);
      expect(user!.lastSeenAt.getTime()).toBe(seenAt.getTime());
    }
  });

  it("should end with one of the languages when two changes race", async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const results = await Promise.all([
        changeLanguage.execute(userId, new Language("en")),
        changeLanguage.execute(userId, new Language("val")),
      ]);

      expect(results.map((r) => r.status)).toEqual(["changed", "changed"]);
      const user = await container.userRepository.findById(userId);
      expect(["en", "val"]).toContain(user!.language.value);
    }
  });

  it("should identify different users in parallel without failing", async () => {
    const seenAt = new Date(REGISTERED_AT.getTime() + 60_000);

    const [first, second] = await Promise.all([
      identify.execute(identity, { now: seenAt }),
      identify.execute(otherIdentity, { now: seenAt }),
    ]);

    expect(first.id.equals(userId)).toBe(true);
    expect(second.id.equals(otherUserId)).toBe(true);
    expect((await container.userRepository.findById(userId))!.lastSeenAt).toEqual(seenAt);
    expect((await container.userRepository.findById(otherUserId))!.lastSeenAt).toEqual(seenAt);
  });

  it("should lose the language when identify saves a stale read (no lock)", async () => {
    const repo = container.userRepository;
    const stale = (await repo.findById(userId))!;
    const changed = (await repo.findById(userId))!;
    changed.changeLanguage(new Language("en"));
    stale.markSeen(new Date(REGISTERED_AT.getTime() + 60_000));

    await repo.save(changed);
    await repo.save(stale);

    expect((await repo.findById(userId))!.language.value).toBe("es");
  });
});
