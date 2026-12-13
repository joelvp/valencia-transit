import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase, clearTables } from "tests/helpers/db";
import { AuditEventRepositoryDrizzle } from "./AuditEventRepositoryDrizzle";
import { TransitDataImported } from "@/core/application/event/TransitDataImported";
import { LiveStationsSynced } from "@/core/application/event/LiveStationsSynced";
import { ApplicationEventType } from "@/core/application/event/ApplicationEventType";
import { DomainEventType } from "@/core/domain/shared/DomainEventType";
import { UserRegistered } from "@/core/domain/user/UserRegistered";
import { UserLanguageChanged } from "@/core/domain/user/UserLanguageChanged";

describe("AuditEventRepositoryDrizzle", () => {
  let container: Container;
  let repo: AuditEventRepositoryDrizzle;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearTables(container.db, "domain_events");
    repo = new AuditEventRepositoryDrizzle(container.db);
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

  it("should persist and read back domain events", async () => {
    const changed = new UserLanguageChanged("en", "user-1");
    changed.correlateWith("trace-2");
    await repo.save(new UserRegistered("user-1", "es"));
    await repo.save(changed);

    const registered = await repo.findByType(DomainEventType.USER_REGISTERED);
    const languageChanged = await repo.findByType(DomainEventType.USER_LANGUAGE_CHANGED);

    expect(registered).toHaveLength(1);
    expect(registered[0]!.body).toMatchObject({ userId: "user-1", language: "es" });
    expect(languageChanged[0]!.subjectType).toBe("user");
    expect(languageChanged[0]!.traceId).toBe("trace-2");
  });

  it("should return empty array when no events match the requested type", async () => {
    expect(await repo.findByType(DomainEventType.USER_LANGUAGE_CHANGED)).toEqual([]);
  });

  it("should return only events of the requested subject via findBySubjectId", async () => {
    await repo.save(new UserRegistered("user-1", "es"));
    await repo.save(new UserRegistered("user-2", "en"));
    await repo.save(new TransitDataImported("metrovalencia", 1, 1, 1, 1));

    const results = await repo.findBySubjectId("user-1");

    expect(results).toHaveLength(1);
    expect(results[0]!.subjectId).toBe("user-1");
  });

  it("should return empty array when no events match the requested subject", async () => {
    expect(await repo.findBySubjectId("nonexistent")).toEqual([]);
  });
});
