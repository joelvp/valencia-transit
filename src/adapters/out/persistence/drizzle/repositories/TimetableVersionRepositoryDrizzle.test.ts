import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase, clearTables } from "tests/helpers/db";
import { TimetableVersionRepositoryDrizzle } from "./TimetableVersionRepositoryDrizzle";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { ServiceDate } from "@/core/domain/time/ServiceDate";
import { ServicePeriod } from "@/core/domain/timetable/ServicePeriod";
import { TimetableVersion } from "@/core/domain/timetable/TimetableVersion";

const metro = new NetworkId("metrovalencia");
const version = (network: NetworkId, checksum: string, importedAt: string) =>
  new TimetableVersion(
    network,
    checksum,
    new ServicePeriod(new ServiceDate("2026-12-13"), new ServiceDate("2027-06-30")),
    { stations: 144, routes: 153, trips: 19004 },
    new Date(importedAt),
  );

describe("TimetableVersionRepositoryDrizzle", () => {
  let container: Container;
  let repo: TimetableVersionRepositoryDrizzle;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearTables(container.db, "timetable_versions");
    repo = new TimetableVersionRepositoryDrizzle(container.db);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  it("should find nothing before the first import", async () => {
    expect(await repo.findLatest(metro)).toBeNull();
  });

  it("should return the most recently imported version of the network", async () => {
    await repo.save(version(metro, "first", "2026-06-01T03:30:00Z"));
    await repo.save(version(metro, "second", "2026-12-17T03:30:00Z"));
    await repo.save(version(new NetworkId("emt"), "other", "2026-12-18T03:30:00Z"));

    const latest = await repo.findLatest(metro);

    expect(latest?.checksum).toBe("second");
    expect(latest?.servicePeriod.to.value).toBe("2027-06-30");
    expect(latest?.size).toEqual({ stations: 144, routes: 153, trips: 19004 });
    expect(latest?.importedAt.toISOString()).toBe("2026-12-17T03:30:00.000Z");
  });
});
