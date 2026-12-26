import { describe, it, expect } from "bun:test";
import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { FavoriteStations } from "@/core/domain/favorite/FavoriteStations";
import { StationId } from "@/core/domain/station/StationId";
import { UserId } from "@/core/domain/user/UserId";
import { RemoveFavoriteStation } from "./RemoveFavoriteStation";
import { makeFavoriteStationsRepo, makeTransactionManager } from "./journeyTestSupport";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const station = (code: string) => StationId.of(TEST_NETWORK, code);

function setup(saved: StationId[] = []) {
  const favorites = new FavoriteStations(userId, saved);
  const repo = makeFavoriteStationsRepo(favorites);
  return { favorites, repo, useCase: new RemoveFavoriteStation(repo, makeTransactionManager()) };
}

describe("RemoveFavoriteStation", () => {
  it("should lock, remove and save", async () => {
    const { favorites, repo, useCase } = setup([station("A")]);

    expect(await useCase.execute(userId, "test:A")).toEqual({ status: "removed" });

    expect(repo.findForChange).toHaveBeenCalledTimes(1);
    expect(repo.save).toHaveBeenCalledWith(favorites);
    expect(favorites.has(station("A"))).toBe(false);
  });

  it.each(["test:A", "malformed"])("should report %s as not saved", async (id) => {
    const { repo, useCase } = setup();

    expect(await useCase.execute(userId, id)).toEqual({ status: "not_saved" });
    expect(repo.save).not.toHaveBeenCalled();
  });
});
