import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase, clearTables } from "tests/helpers/db";
import { SystemEventRepositoryDrizzle } from "./SystemEventRepositoryDrizzle";
import { TransitDataImported } from "@/core/application/event/TransitDataImported";
import { LiveStationsSynced } from "@/core/application/event/LiveStationsSynced";
import { ApplicationEventType } from "@/core/application/event/ApplicationEventType";

describe("SystemEventRepositoryDrizzle", () => {
  let container: Container;
  let repo: SystemEventRepositoryDrizzle;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearTables(container.db, "system_events");
    repo = new SystemEventRepositoryDrizzle(container.db);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  it("should return empty array when no events have been saved", async () => {
    expect(await repo.findAll()).toEqual([]);
  });

  it("should persist and read back an application event", async () => {
    await repo.save(new TransitDataImported("metrovalencia", 10, 3, 5, 120, "trace-1"));

    const result = await repo.findAll();

    expect(result).toHaveLength(1);
    expect(result[0]!.type).toBe(ApplicationEventType.TRANSIT_DATA_IMPORTED);
    expect(result[0]!.body).toMatchObject({ feedId: "metrovalencia", stationsCount: 10 });
    expect(result[0]!.subjectId).toBe("metrovalencia");
    expect(result[0]!.subjectType).toBe("feed");
    expect(result[0]!.traceId).toBe("trace-1");
    expect(result[0]!.id).toBeNumber();
  });

  it("should persist an application event without subject", async () => {
    await repo.save(new LiveStationsSynced(10, 1, 2));

    const [stored] = await repo.findByType(ApplicationEventType.LIVE_STATIONS_SYNCED);

    expect(stored!.subjectId).toBeNull();
    expect(stored!.body).toMatchObject({ mappedCount: 10 });
  });

  it("should return only events of the requested type", async () => {
    await repo.save(new LiveStationsSynced(10, 1, 2));
    await repo.save(new TransitDataImported("metrovalencia", 1, 1, 1, 1));

    const result = await repo.findByType(ApplicationEventType.TRANSIT_DATA_IMPORTED);

    expect(result).toHaveLength(1);
  });

  it("should return empty array when no events match the requested type", async () => {
    expect(await repo.findByType(ApplicationEventType.LIVE_STATIONS_SYNCED)).toEqual([]);
  });

  it("should return only events of the requested subject via findBySubjectId", async () => {
    await repo.save(new TransitDataImported("metrovalencia", 1, 1, 1, 1));
    await repo.save(new TransitDataImported("other", 1, 1, 1, 1));
    await repo.save(new LiveStationsSynced(1, 1, 1));

    const results = await repo.findBySubjectId("metrovalencia");

    expect(results).toHaveLength(1);
    expect(results[0]!.subjectId).toBe("metrovalencia");
  });

  it("should return empty array when no events match the requested subject", async () => {
    expect(await repo.findBySubjectId("nonexistent")).toEqual([]);
  });
});
