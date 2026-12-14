import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearTables } from "tests/helpers/db";
import { SavedJourneysRepositoryDrizzle } from "./SavedJourneysRepositoryDrizzle";
import { UserRepositoryDrizzle } from "./UserRepositoryDrizzle";
import { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import { Journey } from "@/core/domain/journey/Journey";
import { StationId } from "@/core/domain/station/StationId";
import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import { UserIdentity } from "@/core/domain/user/UserIdentity";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const journey = (o: string, d: string) => new Journey(new StationId(o), new StationId(d));
const ids = (js: readonly Journey[]) => js.map((j) => `${j.originId.value}>${j.destinationId.value}`);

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
        [journey("b", "a"), journey("a", "c")],
        [journey("z", "y"), journey("x", "w"), journey("a", "c")],
      ),
    );
    const saved = await repo.findByUserId(userId);
    expect(ids(saved.favorites)).toEqual(["b>a", "a>c"]);
    expect(ids(saved.recents)).toEqual(["z>y", "x>w", "a>c"]);
  });

  it("should replace the previous state on save", async () => {
    await repo.save(new SavedJourneys(userId, [journey("a", "b")], [journey("c", "d")]));
    await repo.save(new SavedJourneys(userId, [], [journey("e", "f")]));
    const saved = await repo.findByUserId(userId);
    expect(saved.favorites).toHaveLength(0);
    expect(ids(saved.recents)).toEqual(["e>f"]);
  });

  it("should remove saved journeys when the user is deleted", async () => {
    await repo.save(new SavedJourneys(userId, [journey("a", "b")], []));
    await clearTables(container.db, "users");
    expect((await repo.findByUserId(userId)).favorites).toHaveLength(0);
  });
});
