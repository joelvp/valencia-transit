import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase, clearTables } from "tests/helpers/db";
import { FgvStationIdRepositoryDrizzle } from "./FgvStationIdRepositoryDrizzle";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { StationId } from "@/core/domain/station/StationId";
import { LiveStationLink } from "@/core/domain/live/LiveStationLink";
import { stations } from "@/adapters/out/persistence/drizzle/schema";
import { StationMother } from "@/adapters/out/persistence/drizzle/repositories/mothers/StationMother";

const NETWORK = new NetworkId("metrovalencia");
const id = (code: string) => StationId.of(NETWORK, code);

describe("FgvStationIdRepositoryDrizzle", () => {
  let container: Container;
  let repo: FgvStationIdRepositoryDrizzle;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearTables(container.db, "fgv_station_ids", "stations");
    repo = new FgvStationIdRepositoryDrizzle(container.db, NETWORK);
    await container.db.insert(stations).values([
      StationMother.row({ id: "ST1", name: "Colón" }),
      StationMother.row({ id: "ST2", name: "Xàtiva", longitude: -0.38 }),
    ]);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  it("should return null when no link exists for the station", async () => {
    expect(await repo.findLiveId(id("ST1"))).toBeNull();
  });

  it("should save links and retrieve the live id by station id", async () => {
    await repo.replaceForNetwork(NETWORK, [
      new LiveStationLink(id("ST1"), "51"),
      new LiveStationLink(id("ST2"), "43"),
    ]);

    expect(await repo.findLiveId(id("ST1"))).toBe("51");
    expect(await repo.findLiveId(id("ST2"))).toBe("43");
  });

  it("should replace existing links on replaceForNetwork (truncate + re-insert)", async () => {
    await repo.replaceForNetwork(NETWORK, [new LiveStationLink(id("ST1"), "51")]);
    await repo.replaceForNetwork(NETWORK, [new LiveStationLink(id("ST2"), "43")]);

    expect(await repo.findLiveId(id("ST1"))).toBeNull();
    expect(await repo.findLiveId(id("ST2"))).toBe("43");
  });

  it("should clear all links when given an empty array", async () => {
    await repo.replaceForNetwork(NETWORK, [new LiveStationLink(id("ST1"), "51")]);
    await repo.replaceForNetwork(NETWORK, []);

    expect(await repo.findLiveId(id("ST1"))).toBeNull();
  });

  it("should reject a non-integer live id and keep the previous links", async () => {
    await repo.replaceForNetwork(NETWORK, [new LiveStationLink(id("ST1"), "51")]);

    await expect(
      repo.replaceForNetwork(NETWORK, [new LiveStationLink(id("ST2"), "abc")]),
    ).rejects.toThrow("integer");

    expect(await repo.findLiveId(id("ST1"))).toBe("51");
  });

  it("should not resolve a station of another network", async () => {
    await repo.replaceForNetwork(NETWORK, [new LiveStationLink(id("ST1"), "51")]);

    expect(await repo.findLiveId(StationId.of(new NetworkId("other-feed"), "ST1"))).toBeNull();
  });

  it("should leave other networks' links alone when syncing one", async () => {
    const OTHER = new NetworkId("other-feed");
    await container.db.insert(stations).values([StationMother.row({ id: "ST1", feedId: "other-feed" })]);
    const other = new FgvStationIdRepositoryDrizzle(container.db, OTHER);
    await other.replaceForNetwork(OTHER, [new LiveStationLink(StationId.of(OTHER, "ST1"), "99")]);

    await repo.replaceForNetwork(NETWORK, [new LiveStationLink(id("ST1"), "51")]);
    await repo.replaceForNetwork(NETWORK, []);

    expect(await repo.findLiveId(id("ST1"))).toBeNull();
    expect(await other.findLiveId(StationId.of(OTHER, "ST1"))).toBe("99");
  });

  it("should only touch links of its own feed", async () => {
    await repo.replaceForNetwork(NETWORK, [new LiveStationLink(id("ST1"), "51")]);
    const other = new FgvStationIdRepositoryDrizzle(container.db, new NetworkId("other-feed"));

    expect(await other.findLiveId(id("ST1"))).toBeNull();
  });
});
