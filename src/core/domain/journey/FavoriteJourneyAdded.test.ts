import { describe, it, expect } from "bun:test";
import { FavoriteJourneyAdded } from "./FavoriteJourneyAdded.ts";
import { DomainEventType } from "@/core/domain/shared/DomainEventType.ts";

describe("FavoriteJourneyAdded", () => {
  it("should carry the payload and event name", () => {
    const e = new FavoriteJourneyAdded("u1", "A", "B");
    expect(e.eventName).toBe(DomainEventType.FAVORITE_JOURNEY_ADDED);
    expect(e.userId).toBe("u1");
    expect(e.originStationId).toBe("A");
    expect(e.destinationStationId).toBe("B");
    expect(e.aggregateId).toBe("u1");
    expect(e.aggregateType).toBe("saved_journeys");
  });
});
