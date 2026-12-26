import { describe, it, expect } from "bun:test";
import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { FavoriteStations } from "@/core/domain/favorite/FavoriteStations";
import { StationId } from "@/core/domain/station/StationId";
import { UserId } from "@/core/domain/user/UserId";
import { makeFavoriteStationsRepo } from "@/core/application/command/journeyTestSupport";
import { IsFavoriteStation } from "./IsFavoriteStation";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const station = (code: string) => StationId.of(TEST_NETWORK, code);

describe("IsFavoriteStation", () => {
  it("should tell whether the user saved the station", async () => {
    const repo = makeFavoriteStationsRepo(new FavoriteStations(userId, [station("A")]));
    const useCase = new IsFavoriteStation(repo);

    expect(await useCase.execute(userId, "test:A")).toBe(true);
    expect(await useCase.execute(userId, "test:B")).toBe(false);
    expect(await useCase.execute(userId, "malformed")).toBe(false);
  });
});
