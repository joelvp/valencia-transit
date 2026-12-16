import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { eq } from "drizzle-orm";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase } from "../helpers/db";
import { AddFavoriteJourney } from "@/core/application/command/AddFavoriteJourney";
import { RemoveFavoriteJourney } from "@/core/application/command/RemoveFavoriteJourney";
import { RecordJourneySearch } from "@/core/application/command/RecordJourneySearch";
import { RenameFavoriteJourney } from "@/core/application/command/RenameFavoriteJourney";
import { MoveFavoriteJourneyUp } from "@/core/application/command/MoveFavoriteJourneyUp";
import { ListSavedJourneys } from "@/core/application/query/ListSavedJourneys";
import type { EventBus } from "@/core/application/event/EventBus";
import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import { UserIdentity } from "@/core/domain/user/UserIdentity";
import { stations, savedJourneys, users } from "@/adapters/out/persistence/drizzle/schema";

const FEED_ID = "metrovalencia";
const STATION_IDS = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"];
const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");

describe("Saved journeys Component Test", () => {
  let container: Container;
  let add: AddFavoriteJourney;
  let remove: RemoveFavoriteJourney;
  let remember: RecordJourneySearch;
  let rename: RenameFavoriteJourney;
  let moveUp: MoveFavoriteJourneyUp;
  let list: ListSavedJourneys;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearDatabase(container.db);
    await container.db.insert(stations).values(
      STATION_IDS.map((id) => ({
        id,
        feedId: FEED_ID,
        name: `Station ${id}`,
        latitude: 39.47,
        longitude: -0.37,
        transportTypes: ["metro"],
      })),
    );
    await container.userRepository.save(
      User.register(userId, new UserIdentity("telegram", "1"), new Date()),
    );

    // No-op bus: the real one persists events asynchronously and would race with TRUNCATE.
    const eventBus: EventBus = { publish: () => Promise.resolve() };
    const repo = container.savedJourneysRepository;
    const tx = container.transactionManager;
    add = new AddFavoriteJourney(repo, container.stationDirectory, tx, eventBus);
    remove = new RemoveFavoriteJourney(repo, tx, eventBus);
    remember = new RecordJourneySearch(repo, tx);
    rename = new RenameFavoriteJourney(repo, tx);
    moveUp = new MoveFavoriteJourneyUp(repo, tx);
    list = new ListSavedJourneys(repo, container.stationDirectory);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  it("should add a favourite and list it with station names", async () => {
    expect((await add.execute(userId, "metrovalencia:S1", "metrovalencia:S2")).status).toBe(
      "added",
    );
    expect((await add.execute(userId, "metrovalencia:S1", "metrovalencia:S2")).status).toBe(
      "already_saved",
    );

    const { favorites } = await list.execute(userId);
    expect(favorites).toEqual([
      {
        originId: "metrovalencia:S1",
        originName: "Station S1",
        destinationId: "metrovalencia:S2",
        destinationName: "Station S2",
        name: null,
      },
    ]);
  });

  it("should reject a seventh favourite with limit_reached", async () => {
    for (const dest of [
      "metrovalencia:S2",
      "metrovalencia:S3",
      "metrovalencia:S4",
      "metrovalencia:S5",
      "metrovalencia:S6",
      "metrovalencia:S7",
    ]) {
      expect((await add.execute(userId, "metrovalencia:S1", dest)).status).toBe("added");
    }
    expect((await add.execute(userId, "metrovalencia:S1", "metrovalencia:S8")).status).toBe(
      "limit_reached",
    );
    expect((await list.execute(userId)).favorites).toHaveLength(6);
  });

  it("should remove a favourite and report not_saved when it is already gone", async () => {
    await add.execute(userId, "metrovalencia:S1", "metrovalencia:S2");

    expect((await remove.execute(userId, "metrovalencia:S1", "metrovalencia:S2")).status).toBe(
      "removed",
    );
    expect((await remove.execute(userId, "metrovalencia:S1", "metrovalencia:S2")).status).toBe(
      "not_saved",
    );
    expect((await list.execute(userId)).favorites).toHaveLength(0);
  });

  it("should keep the 5 most recent journeys, newest first", async () => {
    for (const dest of [
      "metrovalencia:S2",
      "metrovalencia:S3",
      "metrovalencia:S4",
      "metrovalencia:S5",
      "metrovalencia:S6",
      "metrovalencia:S7",
    ]) {
      await remember.execute(userId, "metrovalencia:S1", dest);
    }

    const { recents } = await list.execute(userId);
    expect(recents.map((j) => j.destinationId)).toEqual([
      "metrovalencia:S7",
      "metrovalencia:S6",
      "metrovalencia:S5",
      "metrovalencia:S4",
      "metrovalencia:S3",
    ]);
  });

  it("should exclude favourites from recents", async () => {
    await add.execute(userId, "metrovalencia:S1", "metrovalencia:S2");
    await remember.execute(userId, "metrovalencia:S1", "metrovalencia:S2");
    await remember.execute(userId, "metrovalencia:S1", "metrovalencia:S3");

    const { favorites, recents } = await list.execute(userId);
    expect(favorites.map((j) => j.destinationId)).toEqual(["metrovalencia:S2"]);
    expect(recents.map((j) => j.destinationId)).toEqual(["metrovalencia:S3"]);
  });

  it("should skip journeys whose station no longer exists", async () => {
    await add.execute(userId, "metrovalencia:S1", "metrovalencia:S2");
    await add.execute(userId, "metrovalencia:S1", "metrovalencia:S3");
    await remember.execute(userId, "metrovalencia:S1", "metrovalencia:S4");
    await remember.execute(userId, "metrovalencia:S5", "metrovalencia:S6");
    await container.db.delete(stations).where(eq(stations.id, "S2"));
    await container.db.delete(stations).where(eq(stations.id, "S4"));

    const { favorites, recents } = await list.execute(userId);
    expect(favorites.map((j) => j.destinationId)).toEqual(["metrovalencia:S3"]);
    expect(recents.map((j) => j.destinationId)).toEqual(["metrovalencia:S6"]);
  });

  it("should cascade-delete saved journeys when the user is deleted", async () => {
    await add.execute(userId, "metrovalencia:S1", "metrovalencia:S2");
    await remember.execute(userId, "metrovalencia:S1", "metrovalencia:S3");
    expect((await container.db.select().from(savedJourneys)).length).toBeGreaterThan(0);

    await container.db.delete(users).where(eq(users.id, userId.value));

    expect(await container.db.select().from(savedJourneys)).toHaveLength(0);
  });

  it("should persist a favourite name and its order across reloads", async () => {
    await add.execute(userId, "metrovalencia:S1", "metrovalencia:S2");
    await add.execute(userId, "metrovalencia:S1", "metrovalencia:S3");

    expect(
      (await rename.execute(userId, "metrovalencia:S1", "metrovalencia:S3", "  Trabajo ")).status,
    ).toBe("renamed");
    expect((await moveUp.execute(userId, "metrovalencia:S1", "metrovalencia:S3")).status).toBe(
      "moved",
    );

    const { favorites } = await list.execute(userId);
    expect(favorites.map((j) => [j.destinationId, j.name])).toEqual([
      ["metrovalencia:S3", "Trabajo"],
      ["metrovalencia:S2", null],
    ]);
  });

  it("should suggest saving after repeated searches, only once", async () => {
    const outcomes = [];
    for (let i = 0; i < 6; i++)
      outcomes.push(await remember.execute(userId, "metrovalencia:S1", "metrovalencia:S2"));

    expect(outcomes.filter((o) => o.suggestFavorite)).toHaveLength(1);
  });
});
