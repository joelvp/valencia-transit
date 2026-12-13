import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearTables } from "tests/helpers/db";
import { UserRepositoryDrizzle } from "./UserRepositoryDrizzle";
import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import { UserIdentity } from "@/core/domain/user/UserIdentity";
import { Language } from "@/core/domain/user/Language";
import { users, userIdentities } from "@/adapters/out/persistence/drizzle/schema";

const id1 = new UserId("550e8400-e29b-41d4-a716-446655440000");
const id2 = new UserId("550e8400-e29b-41d4-a716-446655440001");
const identity = new UserIdentity("telegram", "12345");
const t0 = new Date("2026-01-01T10:00:00Z");

describe("UserRepositoryDrizzle", () => {
  let container: Container;
  let repo: UserRepositoryDrizzle;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearTables(container.db, "users");
    repo = new UserRepositoryDrizzle(container.db);
  });

  afterAll(async () => {
    await clearTables(container.db, "users");
    await container.dispose();
  });

  it("should return null when the user does not exist", async () => {
    expect(await repo.findByIdentity(identity)).toBeNull();
    expect(await repo.findById(id1)).toBeNull();
  });

  it("should round-trip a saved user by identity and by id", async () => {
    await repo.save(User.register(id1, identity, t0));

    const byIdentity = await repo.findByIdentity(identity);
    const byId = await repo.findById(id1);

    expect(byIdentity?.id.value).toBe(id1.value);
    expect(byIdentity?.language.value).toBe("es");
    expect(byIdentity?.firstSeenAt).toEqual(t0);
    expect(byIdentity?.hasIdentity(identity)).toBe(true);
    expect(byId?.id.value).toBe(id1.value);
  });

  it("should persist a language change", async () => {
    const user = User.register(id1, identity, t0);
    await repo.save(user);
    user.changeLanguage(new Language("val"));
    await repo.save(user);

    expect((await repo.findById(id1))?.language.value).toBe("val");
  });

  it("should persist lastSeenAt updates", async () => {
    const user = User.register(id1, identity, t0);
    await repo.save(user);
    const later = new Date("2026-01-05T10:00:00Z");
    user.markSeen(later);
    await repo.save(user);

    const found = await repo.findById(id1);
    expect(found?.lastSeenAt).toEqual(later);
    expect(found?.firstSeenAt).toEqual(t0);
  });

  it("should find languages by provider keyed by providerId", async () => {
    const a = User.register(id1, identity, t0);
    a.changeLanguage(new Language("en"));
    await repo.save(a);
    await repo.save(User.register(id2, new UserIdentity("web", "w1"), t0));

    const result = await repo.findLanguagesByProvider("telegram");

    expect(result.size).toBe(1);
    expect(result.get("12345")?.value).toBe("en");
  });

  it("should return empty map when the provider has no users", async () => {
    expect((await repo.findLanguagesByProvider("telegram")).size).toBe(0);
  });

  it("should resolve concurrent registrations of the same identity to one user", async () => {
    const [a, b] = await Promise.all([
      repo.save(User.register(id1, identity, t0)),
      repo.save(User.register(id2, identity, t0)),
    ]);

    expect(a.id.value).toBe(b.id.value);
    expect(await container.db.select().from(users)).toHaveLength(1);
    expect(await container.db.select().from(userIdentities)).toHaveLength(1);
  });
});
