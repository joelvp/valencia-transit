import { describe, it, expect, mock } from "bun:test";
import { IdentifyUser } from "./IdentifyUser";
import type { EventBus } from "@/core/application/event/EventBus";
import { UserRegistered } from "@/core/domain/user/UserRegistered";
import type { UserRepository } from "@/core/domain/user/UserRepository";
import { User } from "@/core/domain/user/User";
import { Language } from "@/core/domain/user/Language";
import { UserId } from "@/core/domain/user/UserId";
import { UserIdentity } from "@/core/domain/user/UserIdentity";
import { makeTransactionManager } from "./journeyTestSupport";

const uuid1 = "550e8400-e29b-41d4-a716-446655440000";
const uuid2 = "6ba7b810-9dad-41d4-80b4-00c04fd430c8";
const identity = new UserIdentity("telegram", "42");
const t0 = new Date("2026-01-01T10:00:00Z");
const t1 = new Date("2026-01-02T10:00:00Z");

function makeBus(): EventBus {
  return { publish: mock(() => Promise.resolve()) };
}

function makeRepo(existing: User | null): UserRepository {
  return {
    findByIdentity: mock(() => Promise.resolve(existing)),
    findById: mock(() => Promise.resolve(null)),
    findForChange: mock(() => Promise.resolve(existing)),
    save: mock((user: User) => Promise.resolve(user)),
  };
}

describe("IdentifyUser", () => {
  it("should mark an existing user as seen and save it", async () => {
    const existing = User.register(new UserId(uuid1), identity, t0);
    const repo = makeRepo(existing);

    const user = await new IdentifyUser(
      repo,
      makeTransactionManager(),
      makeBus(),
      () => uuid2,
    ).execute(identity, {
      now: t1,
    });

    expect(user).toBe(existing);
    expect(existing.lastSeenAt).toEqual(t1);
    expect(repo.save).toHaveBeenCalledWith(existing);
  });

  it("should lock and save an existing user inside a transaction", async () => {
    const existing = User.register(new UserId(uuid1), identity, t0);
    const repo = makeRepo(existing);
    const tx = makeTransactionManager();
    repo.save = mock((user: User) => {
      expect(tx.committed).toBe(false);
      return Promise.resolve(user);
    });

    await new IdentifyUser(repo, tx, makeBus(), () => uuid2).execute(identity, { now: t1 });

    expect(repo.findForChange).toHaveBeenCalledWith(existing.id);
    expect(tx.committed).toBe(true);
  });

  it("should register and save a new user when the identity is unknown", async () => {
    const repo = makeRepo(null);

    await new IdentifyUser(repo, makeTransactionManager(), makeBus(), () => uuid2).execute(
      identity,
      { now: t1 },
    );

    const saved = (repo.save as ReturnType<typeof mock>).mock.calls[0]![0] as User;
    expect(saved.id.value).toBe(uuid2);
    expect(saved.hasIdentity(identity)).toBe(true);
    expect(saved.firstSeenAt).toEqual(t1);
  });

  it("should register a new user with the language of the locale", async () => {
    const repo = makeRepo(null);

    const user = await new IdentifyUser(
      repo,
      makeTransactionManager(),
      makeBus(),
      () => uuid2,
    ).execute(identity, {
      now: t1,
      locale: "ca-ES",
    });

    expect(user.language.value).toBe("val");
  });

  it("should default the language when the locale is missing", async () => {
    const user = await new IdentifyUser(
      makeRepo(null),
      makeTransactionManager(),
      makeBus(),
      () => uuid2,
    ).execute(identity);

    expect(user.language.value).toBe("es");
  });

  it("should keep the stored language of an existing user whatever the locale", async () => {
    const existing = User.register(new UserId(uuid1), identity, t0, new Language("val"));

    const user = await new IdentifyUser(
      makeRepo(existing),
      makeTransactionManager(),
      makeBus(),
      () => uuid2,
    ).execute(identity, {
      now: t1,
      locale: "en",
    });

    expect(user.language.value).toBe("val");
  });

  it("should return the user the repository saved", async () => {
    const winner = User.register(new UserId(uuid1), identity, t0);
    const repo = makeRepo(null);
    repo.save = mock(() => Promise.resolve(winner));

    const user = await new IdentifyUser(
      repo,
      makeTransactionManager(),
      makeBus(),
      () => uuid2,
    ).execute(identity, {
      now: t1,
    });

    expect(user).toBe(winner);
  });

  it("should generate a valid UUID by default", async () => {
    const repo = makeRepo(null);

    const user = await new IdentifyUser(repo, makeTransactionManager(), makeBus()).execute(
      identity,
      { now: t1 },
    );

    expect(() => new UserId(user.id.value)).not.toThrow();
  });
  it("should publish UserRegistered for a new user", async () => {
    const bus = makeBus();

    await new IdentifyUser(makeRepo(null), makeTransactionManager(), bus, () => uuid2).execute(
      identity,
      {
        now: t1,
        traceId: "trace-1",
      },
    );

    expect(bus.publish).toHaveBeenCalledTimes(1);
    const event = (bus.publish as ReturnType<typeof mock>).mock.calls[0]![0] as UserRegistered;
    expect(event).toBeInstanceOf(UserRegistered);
    expect([event.userId, event.traceId]).toEqual([uuid2, "trace-1"]);
  });

  it("should publish nothing for an existing user", async () => {
    const bus = makeBus();
    const existing = User.register(new UserId(uuid1), identity, t0);
    existing.pullEvents();

    await new IdentifyUser(makeRepo(existing), makeTransactionManager(), bus, () => uuid2).execute(
      identity,
      { now: t1 },
    );

    expect(bus.publish).not.toHaveBeenCalled();
  });

  it("should publish nothing when another request won the registration race", async () => {
    const bus = makeBus();
    const repo = makeRepo(null);
    repo.save = mock(() => Promise.resolve(User.register(new UserId(uuid1), identity, t0)));

    await new IdentifyUser(repo, makeTransactionManager(), bus, () => uuid2).execute(identity, {
      now: t1,
    });

    expect(bus.publish).not.toHaveBeenCalled();
  });
});
