import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { SavedJourneys } from "./SavedJourneys.ts";
import { Journey } from "./Journey.ts";
import { FavoriteName } from "./FavoriteName.ts";
import { FavoriteJourneyAdded } from "./FavoriteJourneyAdded.ts";
import { FavoriteJourneyRemoved } from "./FavoriteJourneyRemoved.ts";
import { StationId } from "@/core/domain/station/StationId.ts";
import { UserId } from "@/core/domain/user/UserId.ts";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const j = (o: string, d: string) =>
  new Journey(StationId.of(TEST_NETWORK, o), StationId.of(TEST_NETWORK, d));
const fav = (o: string, d: string, name: string | null = null) => ({
  journey: j(o, d),
  name: name ? new FavoriteName(name) : null,
});
const rec = (o: string, d: string, searchCount = 1, suggested = false) => ({
  journey: j(o, d),
  searchCount,
  suggested,
});
const ids = (list: readonly { journey: Journey }[]) =>
  list.map((x) => `${x.journey.originId.code}>${x.journey.destinationId.code}`);

describe("SavedJourneys", () => {
  it("should start empty", () => {
    const s = SavedJourneys.empty(userId);
    expect(s.favorites).toEqual([]);
    expect(s.recents).toEqual([]);
    expect(s.pullEvents()).toEqual([]);
  });

  it("should record no events when restored", () => {
    const s = new SavedJourneys(userId, [fav("A", "B")], [rec("C", "D")]);
    expect(s.pullEvents()).toEqual([]);
  });

  it("should add a favorite in insertion order and record an event", () => {
    const s = SavedJourneys.empty(userId);
    expect(s.addFavorite(j("A", "B"))).toBe("added");
    expect(s.addFavorite(j("C", "D"))).toBe("added");
    expect(ids(s.favorites)).toEqual(["A>B", "C>D"]);
    const events = s.pullEvents();
    expect(events).toHaveLength(2);
    const first = events[0] as FavoriteJourneyAdded;
    expect(first).toBeInstanceOf(FavoriteJourneyAdded);
    expect([first.userId, first.originStationId, first.destinationStationId]).toEqual([
      userId.value,
      "test:A",
      "test:B",
    ]);
  });

  it("should be idempotent when adding an existing favorite", () => {
    const s = SavedJourneys.empty(userId);
    s.addFavorite(j("A", "B"));
    s.pullEvents();
    expect(s.addFavorite(j("A", "B"))).toBe("already_saved");
    expect(s.favorites).toHaveLength(1);
    expect(s.pullEvents()).toEqual([]);
  });

  it("should return limit_reached beyond MAX_FAVORITES without event", () => {
    const s = SavedJourneys.empty(userId);
    for (let i = 0; i < SavedJourneys.MAX_FAVORITES; i++) s.addFavorite(j(`O${i}`, "Z"));
    s.pullEvents();
    expect(s.addFavorite(j("X", "Y"))).toBe("limit_reached");
    expect(s.favorites).toHaveLength(SavedJourneys.MAX_FAVORITES);
    expect(s.pullEvents()).toEqual([]);
  });

  it("should remove a favorite and record an event", () => {
    const s = new SavedJourneys(userId, [fav("A", "B"), fav("C", "D")]);
    expect(s.removeFavorite(j("A", "B"))).toBe("removed");
    expect(ids(s.favorites)).toEqual(["C>D"]);
    const events = s.pullEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(FavoriteJourneyRemoved);
  });

  it("should return not_saved when removing an unknown favorite", () => {
    const s = SavedJourneys.empty(userId);
    expect(s.removeFavorite(j("A", "B"))).toBe("not_saved");
    expect(s.pullEvents()).toEqual([]);
  });

  it("should tell whether a journey is a favorite", () => {
    const s = new SavedJourneys(userId, [fav("A", "B")]);
    expect(s.isFavorite(j("A", "B"))).toBe(true);
    expect(s.isFavorite(j("B", "A"))).toBe(false);
  });

  it("should remember most recent first, deduplicated, without events", () => {
    const s = SavedJourneys.empty(userId);
    s.remember(j("A", "B"));
    s.remember(j("C", "D"));
    s.remember(j("A", "B"));
    expect(ids(s.recents)).toEqual(["A>B", "C>D"]);
    expect(s.pullEvents()).toEqual([]);
  });

  it("should trim recents to MAX_RECENTS dropping the oldest", () => {
    const s = SavedJourneys.empty(userId);
    for (let i = 0; i < SavedJourneys.MAX_RECENTS + 2; i++) s.remember(j(`O${i}`, "Z"));
    expect(s.recents).toHaveLength(SavedJourneys.MAX_RECENTS);
    expect(s.recents[0]!.journey.originId.code).toBe(`O${SavedJourneys.MAX_RECENTS + 1}`);
  });

  it("should add favorites without a name", () => {
    const s = SavedJourneys.empty(userId);
    s.addFavorite(j("A", "B"));
    expect(s.favorites[0]!.name).toBeNull();
  });

  it("should rename a favorite without events", () => {
    const s = new SavedJourneys(userId, [fav("A", "B"), fav("C", "D")]);
    expect(s.rename(j("C", "D"), new FavoriteName("Work"))).toBe("renamed");
    expect(s.favorites.map((f) => f.name?.value ?? null)).toEqual([null, "Work"]);
    expect(s.pullEvents()).toEqual([]);
  });

  it("should return not_saved when renaming an unknown favorite", () => {
    const s = SavedJourneys.empty(userId);
    expect(s.rename(j("A", "B"), new FavoriteName("X"))).toBe("not_saved");
  });

  it("should move a favorite up one position", () => {
    const s = new SavedJourneys(userId, [fav("A", "B"), fav("C", "D"), fav("E", "F")]);
    expect(s.moveUp(j("E", "F"))).toBe("moved");
    expect(ids(s.favorites)).toEqual(["A>B", "E>F", "C>D"]);
    expect(s.pullEvents()).toEqual([]);
  });

  it("should report already_first for the first favorite", () => {
    const s = new SavedJourneys(userId, [fav("A", "B"), fav("C", "D")]);
    expect(s.moveUp(j("A", "B"))).toBe("already_first");
    expect(ids(s.favorites)).toEqual(["A>B", "C>D"]);
  });

  it("should report not_saved when moving an unknown favorite", () => {
    expect(SavedJourneys.empty(userId).moveUp(j("A", "B"))).toBe("not_saved");
  });

  it("should start a new recent at count 1 without suggestion", () => {
    const s = SavedJourneys.empty(userId);
    expect(s.remember(j("A", "B"))).toEqual({ suggestFavorite: false });
    expect(s.recents).toEqual([rec("A", "B", 1, false)]);
  });

  it("should suggest a favorite once on the third search", () => {
    const s = SavedJourneys.empty(userId);
    expect(s.remember(j("A", "B")).suggestFavorite).toBe(false);
    expect(s.remember(j("A", "B")).suggestFavorite).toBe(false);
    expect(s.remember(j("A", "B")).suggestFavorite).toBe(true);
    expect(s.recents[0]).toEqual(rec("A", "B", 3, true));
    expect(s.remember(j("A", "B")).suggestFavorite).toBe(false);
    expect(s.recents[0]!.searchCount).toBe(4);
  });

  it("should not suggest a journey that is already a favorite", () => {
    const s = new SavedJourneys(userId, [fav("A", "B")], [rec("A", "B", 2)]);
    expect(s.remember(j("A", "B")).suggestFavorite).toBe(false);
    expect(s.recents[0]!.suggested).toBe(false);
  });

  it("should restart the count when a journey dropped out of the recents", () => {
    const s = new SavedJourneys(userId, [], [rec("A", "B", 2)]);
    for (let i = 0; i < SavedJourneys.MAX_RECENTS; i++) s.remember(j(`O${i}`, "Z"));
    expect(ids(s.recents)).not.toContain("A>B");
    s.remember(j("A", "B"));
    expect(s.recents[0]).toEqual(rec("A", "B", 1, false));
  });

  it("should clear pulled events", () => {
    const s = SavedJourneys.empty(userId);
    s.addFavorite(j("A", "B"));
    s.pullEvents();
    expect(s.pullEvents()).toEqual([]);
  });

  it("should be equal by user id", () => {
    expect(SavedJourneys.empty(userId).equals(new SavedJourneys(userId, [fav("A", "B")]))).toBe(
      true,
    );
  });
});
