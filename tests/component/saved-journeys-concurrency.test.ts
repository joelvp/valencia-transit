import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { asc, eq, and } from "drizzle-orm";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase } from "../helpers/db";
import { AddFavoriteJourney } from "@/core/application/command/AddFavoriteJourney";
import { RecordJourneySearch } from "@/core/application/command/RecordJourneySearch";
import { RenameFavoriteJourney } from "@/core/application/command/RenameFavoriteJourney";
import { RemoveFavoriteJourney } from "@/core/application/command/RemoveFavoriteJourney";
import { MoveFavoriteJourneyUp } from "@/core/application/command/MoveFavoriteJourneyUp";
import { ListSavedJourneys } from "@/core/application/query/ListSavedJourneys";
import type { EventBus, PublishableEvent } from "@/core/application/event/EventBus";
import { FavoriteJourneyAdded } from "@/core/domain/journey/FavoriteJourneyAdded";
import { Journey } from "@/core/domain/journey/Journey";
import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import { UserIdentity } from "@/core/domain/user/UserIdentity";
import { stations, savedJourneys } from "@/adapters/out/persistence/drizzle/schema";

const NETWORK = "metrovalencia";
const STATION_IDS = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"];
const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const otherUserId = new UserId("550e8400-e29b-41d4-a716-446655440001");
const id = (code: string) => `${NETWORK}:${code}`;

describe("Saved journeys concurrency Component Test", () => {
  let container: Container;
  let published: PublishableEvent[];
  let add: AddFavoriteJourney;
  let remember: RecordJourneySearch;
  let rename: RenameFavoriteJourney;
  let moveUp: MoveFavoriteJourneyUp;
  let remove: RemoveFavoriteJourney;
  let list: ListSavedJourneys;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearDatabase(container.db);
    await container.db.insert(stations).values(
      STATION_IDS.map((code) => ({
        id: code,
        feedId: NETWORK,
        name: `Station ${code}`,
        latitude: 39.47,
        longitude: -0.37,
        transportTypes: ["metro"],
      })),
    );
    for (const [uid, external] of [
      [userId, "1"],
      [otherUserId, "2"],
    ] as const) {
      await container.userRepository.save(
        User.register(uid, new UserIdentity("telegram", external), new Date()),
      );
    }

    published = [];
    const eventBus: EventBus = {
      publish: (event) => {
        published.push(event);
        return Promise.resolve();
      },
    };
    const repo = container.savedJourneysRepository;
    const tx = container.transactionManager;
    add = new AddFavoriteJourney(repo, container.stationDirectory, tx, eventBus);
    remember = new RecordJourneySearch(repo, tx);
    rename = new RenameFavoriteJourney(repo, tx);
    moveUp = new MoveFavoriteJourneyUp(repo, tx);
    remove = new RemoveFavoriteJourney(repo, tx, eventBus);
    list = new ListSavedJourneys(repo, container.stationDirectory);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  async function positions(uid: UserId, kind: "favorite" | "recent"): Promise<number[]> {
    const rows = await container.db
      .select({ position: savedJourneys.position })
      .from(savedJourneys)
      .where(and(eq(savedJourneys.userId, uid.value), eq(savedJourneys.kind, kind)))
      .orderBy(asc(savedJourneys.position));
    return rows.map((r) => r.position);
  }

  it("should store a double-tapped favourite once and publish a single event", async () => {
    const results = await Promise.all([
      add.execute(userId, id("S1"), id("S2")),
      add.execute(userId, id("S1"), id("S2")),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual(["added", "already_saved"]);
    expect((await list.execute(userId)).favorites).toHaveLength(1);
    expect(published.filter((e) => e instanceof FavoriteJourneyAdded)).toHaveLength(1);
  });

  it("should keep both the recent and the favourite when a search races with a save", async () => {
    for (let i = 0; i < 10; i++) {
      await container.db.delete(savedJourneys);
      const [, sameJourney] = await Promise.all([
        remember.execute(userId, id("S1"), id("S2")),
        add.execute(userId, id("S1"), id("S2")),
      ]);
      expect(sameJourney.status).toBe("added");
      const [, differentJourney] = await Promise.all([
        remember.execute(userId, id("S3"), id("S4")),
        add.execute(userId, id("S5"), id("S6")),
      ]);
      expect(differentJourney.status).toBe("added");

      // Raw aggregate: the list view hides recents that are also favourites.
      const saved = await container.savedJourneysRepository.findByUserId(userId);
      expect(saved.favorites.map((f) => f.journey.originId.value).sort()).toEqual([
        id("S1"),
        id("S5"),
      ]);
      expect(saved.recents.map((r) => r.journey.originId.value).sort()).toEqual([
        id("S1"),
        id("S3"),
      ]);
    }
  });

  it("should store concurrent different favourites with unique contiguous positions", async () => {
    const destinations = ["S2", "S3", "S4", "S5"];
    const results = await Promise.all(
      destinations.map((code) => add.execute(userId, id("S1"), id(code))),
    );

    expect(results.every((r) => r.status === "added")).toBe(true);
    expect((await list.execute(userId)).favorites).toHaveLength(4);
    expect(await positions(userId, "favorite")).toEqual([0, 1, 2, 3]);
  });

  it("should apply both a rename and a move-up on the same user", async () => {
    await add.execute(userId, id("S1"), id("S2"));
    await add.execute(userId, id("S1"), id("S3"));

    const [renamed, moved] = await Promise.all([
      rename.execute(userId, id("S1"), id("S2"), "Work"),
      moveUp.execute(userId, id("S1"), id("S3")),
    ]);

    expect(renamed.status).toBe("renamed");
    expect(moved.status).toBe("moved");
    const { favorites } = await list.execute(userId);
    expect(favorites.map((f) => [f.destinationId, f.name])).toEqual([
      [id("S3"), null],
      [id("S2"), "Work"],
    ]);
  });

  it("should keep contiguous positions when a remove races with an add and a rename", async () => {
    await add.execute(userId, id("S1"), id("S2"));
    await add.execute(userId, id("S1"), id("S3"));
    await add.execute(userId, id("S1"), id("S4"));

    const [removed, added, renamed] = await Promise.all([
      remove.execute(userId, id("S1"), id("S2")),
      add.execute(userId, id("S1"), id("S5")),
      rename.execute(userId, id("S1"), id("S4"), "Gym"),
    ]);

    expect(removed.status).toBe("removed");
    expect(added.status).toBe("added");
    expect(renamed.status).toBe("renamed");
    const { favorites } = await list.execute(userId);
    expect(favorites.map((f) => f.destinationId).sort()).toEqual([id("S3"), id("S4"), id("S5")]);
    expect(favorites.find((f) => f.destinationId === id("S4"))!.name).toBe("Gym");
    expect(await positions(userId, "favorite")).toEqual([0, 1, 2]);
  });

  it("should report a double remove once and keep contiguous positions", async () => {
    await add.execute(userId, id("S1"), id("S2"));
    await add.execute(userId, id("S1"), id("S3"));

    const results = await Promise.all([
      remove.execute(userId, id("S1"), id("S2")),
      remove.execute(userId, id("S1"), id("S2")),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual(["not_saved", "removed"]);
    expect(await positions(userId, "favorite")).toEqual([0]);
  });

  it("should let different users change their journeys in parallel", async () => {
    const results = await Promise.all([
      add.execute(userId, id("S1"), id("S2")),
      add.execute(otherUserId, id("S1"), id("S2")),
    ]);

    expect(results.map((r) => r.status)).toEqual(["added", "added"]);
    expect((await list.execute(userId)).favorites).toHaveLength(1);
    expect((await list.execute(otherUserId)).favorites).toHaveLength(1);
  });

  it("should lose an update when both read before either saves (no lock)", async () => {
    const repo = container.savedJourneysRepository;
    const first = await repo.findByUserId(userId);
    const second = await repo.findByUserId(userId);
    first.addFavorite(Journey.tryParse(id("S1"), id("S2"))!);
    second.addFavorite(Journey.tryParse(id("S3"), id("S4"))!);

    await repo.save(first);
    await repo.save(second);

    expect((await list.execute(userId)).favorites).toHaveLength(1);
  });
});
