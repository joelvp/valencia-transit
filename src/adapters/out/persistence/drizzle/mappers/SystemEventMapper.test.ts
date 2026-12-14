import { describe, it, expect } from "bun:test";
import { SystemEventMapper } from "./SystemEventMapper";
import { ApplicationEventType } from "@/core/application/event/ApplicationEventType";
import { StoredSystemEvent } from "@/core/application/event/StoredSystemEvent";
import { TransitDataImported } from "@/core/application/event/TransitDataImported";
import { LiveStationsSynced } from "@/core/application/event/LiveStationsSynced";

describe("SystemEventMapper", () => {
  describe("toDomain", () => {
    it("should convert a DB row with all fields to a StoredSystemEvent", () => {
      const occurredOn = new Date("2026-03-16T10:00:00Z");
      const row = {
        id: 1,
        type: "transit_data.imported",
        occurredOn,
        body: { network: "metrovalencia", stationsCount: 10 },
        subjectId: "metrovalencia",
        subjectType: "network",
        traceId: "trace-abc",
      };

      const result = SystemEventMapper.toDomain(row);

      expect(result).toBeInstanceOf(StoredSystemEvent);
      expect(result.id).toBe(1);
      expect(result.type).toBe(ApplicationEventType.TRANSIT_DATA_IMPORTED);
      expect(result.occurredOn).toBe(occurredOn);
      expect(result.body).toEqual({ network: "metrovalencia", stationsCount: 10 });
      expect(result.subjectId).toBe("metrovalencia");
      expect(result.subjectType).toBe("network");
      expect(result.traceId).toBe("trace-abc");
    });

    it("should map null optional fields to null", () => {
      const row = {
        id: 2,
        type: "live_stations.synced",
        occurredOn: new Date(),
        body: {},
        subjectId: null,
        subjectType: null,
        traceId: null,
      };

      const result = SystemEventMapper.toDomain(row);

      expect(result.subjectId).toBeNull();
      expect(result.subjectType).toBeNull();
      expect(result.traceId).toBeNull();
    });
  });

  describe("toPersistence", () => {
    it("should map an application event subject and body", () => {
      const event = new TransitDataImported("metrovalencia", 10, 3, 5, 120, "trace-xyz");

      const result = SystemEventMapper.toPersistence(event);

      expect(result.type).toBe(ApplicationEventType.TRANSIT_DATA_IMPORTED);
      expect(result.occurredOn).toBeInstanceOf(Date);
      expect(result.body).toMatchObject({ network: "metrovalencia", stationsCount: 10 });
      expect(result.subjectId).toBe("metrovalencia");
      expect(result.subjectType).toBe("network");
      expect(result.traceId).toBe("trace-xyz");
    });

    it("should store null subject for an application event without one", () => {
      const result = SystemEventMapper.toPersistence(new LiveStationsSynced(1, 2, 3));

      expect(result.subjectId).toBeNull();
      expect(result.subjectType).toBeNull();
      expect(result.traceId).toBeNull();
    });
  });
});
