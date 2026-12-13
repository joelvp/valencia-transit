import { describe, it, expect } from "bun:test";
import { StationLocationRequested } from "./StationLocationRequested";
import { AnalyticsEventType } from "./AnalyticsEventType";

const TG = { channel: "telegram" } as const;

describe("StationLocationRequested", () => {
  it("should carry the station, user and trace ids", () => {
    const event = new StationLocationRequested("S1", {
      ...TG,
      userId: "user-1",
      traceId: "trace-1",
    });

    expect(event.eventName).toBe(AnalyticsEventType.STATION_LOCATION_REQUESTED);
    expect(event.stationId).toBe("S1");
    expect(event.userId).toBe("user-1");
    expect(event.traceId).toBe("trace-1");
    expect(event.channel).toBe("telegram");
  });

  it("should leave user and trace ids undefined when omitted", () => {
    const event = new StationLocationRequested("S1", TG);

    expect(event.userId).toBeUndefined();
    expect(event.traceId).toBeUndefined();
  });

  it("should record when it occurred", () => {
    const before = Date.now();
    const event = new StationLocationRequested("S1", TG);

    expect(event.occurredOn.getTime()).toBeGreaterThanOrEqual(before);
  });
});
