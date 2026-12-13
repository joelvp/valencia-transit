import { describe, it, expect } from "bun:test";
import { AuditEventMapper } from "./AuditEventMapper";
import { ApplicationEventType } from "@/core/application/event/ApplicationEventType";
import { StoredAuditEvent } from "@/core/application/event/StoredAuditEvent";
import { TransitDataImported } from "@/core/application/event/TransitDataImported";
import { LiveStationsSynced } from "@/core/application/event/LiveStationsSynced";
import { DomainEventType } from "@/core/domain/shared/DomainEventType";
import { UserLanguageChanged } from "@/core/domain/user/UserLanguageChanged";

describe("AuditEventMapper", () => {
  describe("toDomain", () => {
    it("should convert a DB row with all fields to a StoredAuditEvent", () => {
      const occurredOn = new Date("2026-03-16T10:00:00Z");
      const row = {
        id: 1,
        type: "transit_data.imported",
        occurredOn,
        body: { feedId: "metrovalencia", stationsCount: 10 },
        aggregateId: "metrovalencia",
        aggregateType: "feed",
        traceId: "trace-abc",
      };

      const result = AuditEventMapper.toDomain(row);

      expect(result).toBeInstanceOf(StoredAuditEvent);
      expect(result.id).toBe(1);
      expect(result.type).toBe(ApplicationEventType.TRANSIT_DATA_IMPORTED);
      expect(result.occurredOn).toBe(occurredOn);
      expect(result.body).toEqual({ feedId: "metrovalencia", stationsCount: 10 });
      expect(result.subjectId).toBe("metrovalencia");
      expect(result.subjectType).toBe("feed");
      expect(result.traceId).toBe("trace-abc");
    });

    it("should map null optional fields to null", () => {
      const row = {
        id: 2,
        type: "live_stations.synced",
        occurredOn: new Date(),
        body: {},
        aggregateId: null,
        aggregateType: null,
        traceId: null,
      };

      const result = AuditEventMapper.toDomain(row);

      expect(result.subjectId).toBeNull();
      expect(result.subjectType).toBeNull();
      expect(result.traceId).toBeNull();
    });
  });

  describe("toPersistence", () => {
    it("should map an application event subject and body", () => {
      const event = new TransitDataImported("metrovalencia", 10, 3, 5, 120, "trace-xyz");

      const result = AuditEventMapper.toPersistence(event);

      expect(result.type).toBe(ApplicationEventType.TRANSIT_DATA_IMPORTED);
      expect(result.occurredOn).toBeInstanceOf(Date);
      expect(result.body).toMatchObject({ feedId: "metrovalencia", stationsCount: 10 });
      expect(result.aggregateId).toBe("metrovalencia");
      expect(result.aggregateType).toBe("feed");
      expect(result.traceId).toBe("trace-xyz");
    });

    it("should store null subject for an application event without one", () => {
      const result = AuditEventMapper.toPersistence(new LiveStationsSynced(1, 2, 3));

      expect(result.aggregateId).toBeNull();
      expect(result.aggregateType).toBeNull();
      expect(result.traceId).toBeNull();
    });

    it("should map a domain event aggregate and keep the private trace field out of the body", () => {
      const event = new UserLanguageChanged("en", "user-1");
      event.correlateWith("trace-1");

      const result = AuditEventMapper.toPersistence(event);

      expect(result.type).toBe(DomainEventType.USER_LANGUAGE_CHANGED);
      expect(result.aggregateId).toBe("user-1");
      expect(result.aggregateType).toBe("user");
      expect(result.traceId).toBe("trace-1");
      expect(result.body).toMatchObject({ language: "en", userId: "user-1" });
      expect(result.body).not.toHaveProperty("_traceId");
    });
  });
});
