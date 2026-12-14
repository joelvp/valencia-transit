import { describe, it, expect } from "bun:test";
import { FavoriteJourneyRemoved } from "./FavoriteJourneyRemoved.ts";
import { DomainEventType } from "@/core/domain/shared/DomainEventType.ts";

describe("FavoriteJourneyRemoved", () => {
  it("should carry the payload and event name", () => {
    const e = new FavoriteJourneyRemoved("u1", "A", "B");
    expect(e.eventName).toBe(DomainEventType.FAVORITE_JOURNEY_REMOVED);
    expect(e.userId).toBe("u1");
    expect(e.originStationId).toBe("A");
    expect(e.destinationStationId).toBe("B");
    expect(e.aggregateId).toBe("u1");
    expect(e.aggregateType).toBe("saved_journeys");
  });
});
