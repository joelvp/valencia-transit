import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase, clearTables } from "tests/helpers/db";
import { SystemEventRepositoryDrizzle } from "./SystemEventRepositoryDrizzle";
import { TransitDataImported } from "@/core/application/event/TransitDataImported";
import { LiveStationsSynced } from "@/core/application/event/LiveStationsSynced";
import { LiveDeparturesUnavailable } from "@/core/application/event/LiveDeparturesUnavailable";
import { LiveDeparturesRecovered } from "@/core/application/event/LiveDeparturesRecovered";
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
    expect(result[0]!.body).toMatchObject({ network: "metrovalencia", stationsCount: 10 });
    expect(result[0]!.subjectId).toBe("metrovalencia");
    expect(result[0]!.subjectType).toBe("network");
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

  describe("findLatestBySubjectId", () => {
    const types = [
      ApplicationEventType.LIVE_DEPARTURES_UNAVAILABLE,
      ApplicationEventType.LIVE_DEPARTURES_RECOVERED,
    ];

    it("should return the most recent event of the subject among the given types", async () => {
      await repo.save(new LiveDeparturesUnavailable("proxy", "proxy_refused", "2026-12-14T10:00:00Z", 3));
      await new Promise((resolve) => setTimeout(resolve, 5));
      await repo.save(new LiveDeparturesRecovered("proxy", 20));
      await repo.save(new LiveDeparturesUnavailable("direct", "timeout", "2026-12-14T11:00:00Z", 3));

      const latest = await repo.findLatestBySubjectId("proxy", types);

      expect(latest!.type).toBe(ApplicationEventType.LIVE_DEPARTURES_RECOVERED);
    });

    it("should ignore events of other types and return null when none match", async () => {
      await repo.save(new TransitDataImported("proxy", 1, 1, 1, 1));

      expect(await repo.findLatestBySubjectId("proxy", types)).toBeNull();
    });
  });

  describe("findByTypesSince", () => {
    it("should return events of the given types from that instant on, oldest first", async () => {
      await repo.save(new LiveDeparturesUnavailable("direct", "timeout", "2026-12-20T18:58:00Z", 3));
      await new Promise((resolve) => setTimeout(resolve, 5));
      const since = new Date();
      await new Promise((resolve) => setTimeout(resolve, 5));
      await repo.save(new LiveDeparturesRecovered("direct", 35));
      await new Promise((resolve) => setTimeout(resolve, 5));
      await repo.save(new LiveDeparturesRecovered("proxy", 15));
      await repo.save(new TransitDataImported("metrovalencia", 1, 1, 1, 1));

      const events = await repo.findByTypesSince(
        [ApplicationEventType.LIVE_DEPARTURES_UNAVAILABLE, ApplicationEventType.LIVE_DEPARTURES_RECOVERED],
        since,
      );

      expect(events.map((e) => e.subjectId)).toEqual(["direct", "proxy"]);
    });
  });
});
