import { describe, it, expect } from "bun:test";
import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { StationId } from "@/core/domain/station/StationId";
import { UserId } from "@/core/domain/user/UserId";
import { FavoriteStations } from "./FavoriteStations";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const station = (code: string) => StationId.of(TEST_NETWORK, code);
const codes = (f: FavoriteStations) => f.stationIds.map((id) => id.code);

describe("FavoriteStations", () => {
  it("should keep stations in the order they were added", () => {
    const favorites = new FavoriteStations(userId);

    expect(favorites.add(station("B"))).toBe("added");
    expect(favorites.add(station("A"))).toBe("added");

    expect(codes(favorites)).toEqual(["B", "A"]);
    expect(favorites.has(station("A"))).toBe(true);
    expect(favorites.has(station("C"))).toBe(false);
  });

  it("should not add the same station twice", () => {
    const favorites = new FavoriteStations(userId, [station("A")]);

    expect(favorites.add(station("A"))).toBe("already_saved");
    expect(codes(favorites)).toEqual(["A"]);
  });

  it("should refuse a station past the limit", () => {
    const full = Array.from({ length: FavoriteStations.MAX_STATIONS }, (_, i) => station(`S${i}`));
    const favorites = new FavoriteStations(userId, full);

    expect(favorites.add(station("X"))).toBe("limit_reached");
    expect(favorites.stationIds).toHaveLength(FavoriteStations.MAX_STATIONS);
  });

  it("should remove a saved station and report one that is not saved", () => {
    const favorites = new FavoriteStations(userId, [station("A"), station("B")]);

    expect(favorites.remove(station("A"))).toBe("removed");
    expect(favorites.remove(station("A"))).toBe("not_saved");
    expect(codes(favorites)).toEqual(["B"]);
  });
});
