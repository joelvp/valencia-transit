import { describe, it, expect } from "bun:test";
import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { FavoriteStations } from "@/core/domain/favorite/FavoriteStations";
import { StationId } from "@/core/domain/station/StationId";
import { UserId } from "@/core/domain/user/UserId";
import {
  makeFavoriteStationsRepo,
  makeStationRepo,
} from "@/core/application/command/journeyTestSupport";
import { ListFavoriteStations } from "./ListFavoriteStations";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const station = (code: string) => StationId.of(TEST_NETWORK, code);

describe("ListFavoriteStations", () => {
  it("should list them with their names in saved order, skipping stations that no longer exist", async () => {
    const favorites = new FavoriteStations(userId, [station("B"), station("GONE"), station("A")]);
    const useCase = new ListFavoriteStations(
      makeFavoriteStationsRepo(favorites),
      makeStationRepo({ A: "Alpha", B: "Beta" }),
    );

    expect(await useCase.execute(userId)).toEqual([
      { id: "test:B", network: "test", name: "Beta" },
      { id: "test:A", network: "test", name: "Alpha" },
    ]);
  });
});
