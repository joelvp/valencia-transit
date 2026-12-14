import { describe, it, expect } from "bun:test";
import { SavedJourneys } from "./SavedJourneys.ts";
import { Journey } from "./Journey.ts";
import { FavoriteJourneyAdded } from "./FavoriteJourneyAdded.ts";
import { FavoriteJourneyRemoved } from "./FavoriteJourneyRemoved.ts";
import { StationId } from "@/core/domain/station/StationId.ts";
import { UserId } from "@/core/domain/user/UserId.ts";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const j = (o: string, d: string) => new Journey(new StationId(o), new StationId(d));
const ids = (list: readonly Journey[]) =>
  list.map((x) => `${x.originId.value}>${x.destinationId.value}`);

describe("SavedJourneys", () => {
  it("should start empty", () => {
    const s = SavedJourneys.empty(userId);
    expect(s.favorites).toEqual([]);
    expect(s.recents).toEqual([]);
    expect(s.pullEvents()).toEqual([]);
  });

  it("should record no events when restored", () => {
    const s = new SavedJourneys(userId, [j("A", "B")], [j("C", "D")]);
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
      "A",
      "B",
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
    const s = new SavedJourneys(userId, [j("A", "B"), j("C", "D")]);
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
    const s = new SavedJourneys(userId, [j("A", "B")]);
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
    expect(s.recents[0]!.originId.value).toBe(`O${SavedJourneys.MAX_RECENTS + 1}`);
  });

  it("should clear pulled events", () => {
    const s = SavedJourneys.empty(userId);
    s.addFavorite(j("A", "B"));
    s.pullEvents();
    expect(s.pullEvents()).toEqual([]);
  });

  it("should be equal by user id", () => {
    expect(SavedJourneys.empty(userId).equals(new SavedJourneys(userId, [j("A", "B")]))).toBe(true);
  });
});
