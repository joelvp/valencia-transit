import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { AddFavoriteStation } from "@/core/application/command/AddFavoriteStation";
import { makeStationRepo } from "@/core/application/command/journeyTestSupport";
import { FavoriteStations } from "@/core/domain/favorite/FavoriteStations";
import type { FavoriteStationsRepository } from "@/core/domain/favorite/FavoriteStationsRepository";
import { StationId } from "@/core/domain/station/StationId";
import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import { UserIdentity } from "@/core/domain/user/UserIdentity";
import { clearTables } from "tests/helpers/db";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const station = (code: string) => StationId.parse(`metrovalencia:${code}`);

describe("FavoriteStationsRepositoryDrizzle", () => {
  let container: Container;
  let repo: FavoriteStationsRepository;

  const savedCodes = async () => (await repo.findByUserId(userId)).stationIds.map((id) => id.code);

  beforeAll(() => {
    container = createContainer();
    repo = container.favoriteStationsRepository;
  });

  beforeEach(async () => {
    await clearTables(container.db, "users");
    await container.userRepository.save(
      User.register(userId, new UserIdentity("telegram", "1"), new Date()),
    );
  });

  afterAll(async () => {
    await clearTables(container.db, "users");
    await container.dispose();
  });

  it("should return an empty aggregate when nothing is saved", async () => {
    expect(await savedCodes()).toEqual([]);
  });

  it("should keep the saved order and replace the previous state", async () => {
    await repo.save(new FavoriteStations(userId, [station("9"), station("1"), station("5")]));
    expect(await savedCodes()).toEqual(["9", "1", "5"]);

    await repo.save(new FavoriteStations(userId, [station("5")]));
    expect(await savedCodes()).toEqual(["5"]);

    await repo.save(new FavoriteStations(userId, []));
    expect(await savedCodes()).toEqual([]);
  });

  it("should go away with the user", async () => {
    await repo.save(new FavoriteStations(userId, [station("1")]));
    await clearTables(container.db, "users");
    expect(await savedCodes()).toEqual([]);
  });

  it("should keep every station when several are saved at once", async () => {
    const codes = ["1", "2", "3", "4"];
    const stations = makeStationRepo(Object.fromEntries(codes.map((c) => [c, `Station ${c}`])));
    const add = new AddFavoriteStation(repo, stations, container.transactionManager);

    await Promise.all(codes.map((c) => add.execute(userId, `metrovalencia:${c}`)));

    expect((await savedCodes()).sort()).toEqual(codes);
  });
});
