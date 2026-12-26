import { describe, it, expect } from "bun:test";
import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { FavoriteStations } from "@/core/domain/favorite/FavoriteStations";
import { StationId } from "@/core/domain/station/StationId";
import { UserId } from "@/core/domain/user/UserId";
import { AddFavoriteStation } from "./AddFavoriteStation";
import {
  makeFavoriteStationsRepo,
  makeStationRepo,
  makeTransactionManager,
} from "./journeyTestSupport";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const station = (code: string) => StationId.of(TEST_NETWORK, code);

function setup(saved: StationId[] = []) {
  const favorites = new FavoriteStations(userId, saved);
  const repo = makeFavoriteStationsRepo(favorites);
  const useCase = new AddFavoriteStation(
    repo,
    makeStationRepo({ A: "Alpha", B: "Beta" }),
    makeTransactionManager(),
  );
  return { favorites, repo, useCase };
}

describe("AddFavoriteStation", () => {
  it("should lock, add and save the station", async () => {
    const { favorites, repo, useCase } = setup();

    expect(await useCase.execute(userId, "test:A")).toEqual({ status: "added" });

    expect(repo.findForChange).toHaveBeenCalledTimes(1);
    expect(repo.save).toHaveBeenCalledWith(favorites);
    expect(favorites.has(station("A"))).toBe(true);
  });

  it("should not save when the station is already a favourite", async () => {
    const { repo, useCase } = setup([station("A")]);

    expect(await useCase.execute(userId, "test:A")).toEqual({ status: "already_saved" });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it("should return limit_reached when the list is full", async () => {
    const full = Array.from({ length: FavoriteStations.MAX_STATIONS }, (_, i) => station(`S${i}`));
    const { repo, useCase } = setup(full);

    expect(await useCase.execute(userId, "test:A")).toEqual({ status: "limit_reached" });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it.each(["test:NOPE", "malformed"])("should reject the unknown station %s", async (id) => {
    const { repo, useCase } = setup();

    expect(await useCase.execute(userId, id)).toEqual({ status: "station_not_found" });
    expect(repo.save).not.toHaveBeenCalled();
  });
});
