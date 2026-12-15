import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearTables } from "tests/helpers/db";
import { SavedJourneysRepositoryDrizzle } from "./SavedJourneysRepositoryDrizzle";
import { UserRepositoryDrizzle } from "./UserRepositoryDrizzle";
import { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import { Journey } from "@/core/domain/journey/Journey";
import { FavoriteName } from "@/core/domain/journey/FavoriteName";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { StationId } from "@/core/domain/station/StationId";
import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import { UserIdentity } from "@/core/domain/user/UserIdentity";

const NETWORK = new NetworkId("metrovalencia");
const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const journey = (o: string, d: string) => new Journey(StationId.of(NETWORK, o), StationId.of(NETWORK, d));
const fav = (o: string, d: string, name: string | null = null) => ({
  journey: journey(o, d),
  name: name === null ? null : new FavoriteName(name),
});
const rec = (o: string, d: string, searchCount = 1, suggested = false) => ({
  journey: journey(o, d),
  searchCount,
  suggested,
});
const ids = (js: readonly { journey: Journey }[]) =>
  js.map((e) => `${e.journey.originId.code}>${e.journey.destinationId.code}`);

describe("SavedJourneysRepositoryDrizzle", () => {
  let container: Container;
  let repo: SavedJourneysRepositoryDrizzle;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearTables(container.db, "users", "saved_journeys");
    await new UserRepositoryDrizzle(container.db).save(
      User.register(userId, new UserIdentity("telegram", "1"), new Date()),
    );
    repo = new SavedJourneysRepositoryDrizzle(container.db);
  });

  afterAll(async () => {
    await clearTables(container.db, "users", "saved_journeys");
    await container.dispose();
  });

  it("should return an empty aggregate when nothing is saved", async () => {
    const saved = await repo.findByUserId(userId);
    expect(saved.favorites).toHaveLength(0);
    expect(saved.recents).toHaveLength(0);
  });

  it("should round-trip favourites and recents keeping their order", async () => {
    await repo.save(
      new SavedJourneys(
        userId,
        [fav("b", "a", "Casa"), fav("a", "c")],
        [rec("z", "y", 3, true), rec("x", "w"), rec("a", "c")],
      ),
    );
    const saved = await repo.findByUserId(userId);
    expect(ids(saved.favorites)).toEqual(["b>a", "a>c"]);
    expect(ids(saved.recents)).toEqual(["z>y", "x>w", "a>c"]);
    expect(saved.favorites.map((f) => f.name?.value ?? null)).toEqual(["Casa", null]);
    expect(saved.recents[0]).toMatchObject({ searchCount: 3, suggested: true });
  });

  it("should replace the previous state on save", async () => {
    await repo.save(new SavedJourneys(userId, [fav("a", "b")], [rec("c", "d")]));
    await repo.save(new SavedJourneys(userId, [], [rec("e", "f")]));
    const saved = await repo.findByUserId(userId);
    expect(saved.favorites).toHaveLength(0);
    expect(ids(saved.recents)).toEqual(["e>f"]);
  });

  it("should remove saved journeys when the user is deleted", async () => {
    await repo.save(new SavedJourneys(userId, [fav("a", "b")], []));
    await clearTables(container.db, "users");
    expect((await repo.findByUserId(userId)).favorites).toHaveLength(0);
  });

  describe("findForChange", () => {
    const otherId = new UserId("550e8400-e29b-41d4-a716-446655440001");
    const settle = (p: Promise<unknown>, ms = 150) =>
      Promise.race([p.then(() => "done"), new Promise((r) => setTimeout(() => r("pending"), ms))]);

    it("should make a concurrent change of the same user wait until the first commits", async () => {
      const txRepo = new SavedJourneysRepositoryDrizzle(container.db);
      const log: string[] = [];
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      let locked!: () => void;
      const hasLock = new Promise<void>((r) => (locked = r));

      const first = container.transactionManager.run(async () => {
        await txRepo.findForChange(userId);
        locked();
        await gate;
        log.push("first commits");
      });
      await hasLock;
      const second = container.transactionManager.run(async () => {
        await txRepo.findForChange(userId);
        log.push("second locked");
      });

      expect(await settle(second)).toBe("pending");
      release();
      await Promise.all([first, second]);
      expect(log).toEqual(["first commits", "second locked"]);
    });

    it("should not block a different user", async () => {
      await new UserRepositoryDrizzle(container.db).save(
        User.register(otherId, new UserIdentity("telegram", "2"), new Date()),
      );
      const txRepo = new SavedJourneysRepositoryDrizzle(container.db);
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      let locked!: () => void;
      const hasLock = new Promise<void>((r) => (locked = r));

      const first = container.transactionManager.run(async () => {
        await txRepo.findForChange(userId);
        locked();
        await gate;
      });
      await hasLock;
      const other = container.transactionManager.run(() => txRepo.findForChange(otherId));

      expect(await settle(other)).toBe("done");
      release();
      await first;
    });
  });
});
