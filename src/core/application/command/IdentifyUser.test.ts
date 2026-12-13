import { describe, it, expect, mock } from "bun:test";
import { IdentifyUser } from "./IdentifyUser";
import type { UserRepository } from "@/core/domain/user/UserRepository";
import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import { UserIdentity } from "@/core/domain/user/UserIdentity";

const uuid1 = "550e8400-e29b-41d4-a716-446655440000";
const uuid2 = "6ba7b810-9dad-41d4-80b4-00c04fd430c8";
const identity = new UserIdentity("telegram", "42");
const t0 = new Date("2026-01-01T10:00:00Z");
const t1 = new Date("2026-01-02T10:00:00Z");

function makeRepo(existing: User | null): UserRepository {
  return {
    findByIdentity: mock(() => Promise.resolve(existing)),
    findById: mock(() => Promise.resolve(null)),
    save: mock((user: User) => Promise.resolve(user)),
    findLanguagesByProvider: mock(() => Promise.resolve(new Map())),
  };
}

describe("IdentifyUser", () => {
  it("should mark an existing user as seen and save it", async () => {
    const existing = User.register(new UserId(uuid1), identity, t0);
    const repo = makeRepo(existing);

    const id = await new IdentifyUser(repo, () => uuid2).execute(identity, t1);

    expect(id.value).toBe(uuid1);
    expect(existing.lastSeenAt).toEqual(t1);
    expect(repo.save).toHaveBeenCalledWith(existing);
  });

  it("should register and save a new user when the identity is unknown", async () => {
    const repo = makeRepo(null);

    await new IdentifyUser(repo, () => uuid2).execute(identity, t1);

    const saved = (repo.save as ReturnType<typeof mock>).mock.calls[0]![0] as User;
    expect(saved.id.value).toBe(uuid2);
    expect(saved.hasIdentity(identity)).toBe(true);
    expect(saved.firstSeenAt).toEqual(t1);
  });

  it("should return the id of the user the repository saved", async () => {
    const winner = User.register(new UserId(uuid1), identity, t0);
    const repo = makeRepo(null);
    repo.save = mock(() => Promise.resolve(winner));

    const id = await new IdentifyUser(repo, () => uuid2).execute(identity, t1);

    expect(id.value).toBe(uuid1);
  });

  it("should generate a valid UUID by default", async () => {
    const repo = makeRepo(null);

    const id = await new IdentifyUser(repo).execute(identity, t1);

    expect(() => new UserId(id.value)).not.toThrow();
  });
});
