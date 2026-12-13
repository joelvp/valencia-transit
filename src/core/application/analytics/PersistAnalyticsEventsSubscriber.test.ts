import { describe, it, expect, mock } from "bun:test";
import { PersistAnalyticsEventsSubscriber } from "./PersistAnalyticsEventsSubscriber";
import { DepartureSearched } from "./DepartureSearched";
import { TransitDataImported } from "@/core/application/event/TransitDataImported";
import type { AnalyticsEventRepository } from "./AnalyticsEventRepository";

const TG = { channel: "telegram" } as const;

function makeMockRepository(): AnalyticsEventRepository {
  return {
    save: mock(() => Promise.resolve()),
    findAll: mock(() => Promise.resolve([])),
    findByType: mock(() => Promise.resolve([])),
    findByUserId: mock(() => Promise.resolve([])),
  };
}

describe("PersistAnalyticsEventsSubscriber", () => {
  it("should call repository.save exactly once with the received AnalyticsEvent", async () => {
    const repository = makeMockRepository();
    const subscriber = new PersistAnalyticsEventsSubscriber(repository);
    const event = new DepartureSearched("station-1", "station-2", 3, "live", "command", TG);

    await subscriber.handle(event);

    expect(repository.save).toHaveBeenCalledTimes(1);
    expect(repository.save).toHaveBeenCalledWith(event);
  });

  it("should forward traceId from event.traceId to repository.save", async () => {
    const repository = makeMockRepository();
    const subscriber = new PersistAnalyticsEventsSubscriber(repository);
    const event = new DepartureSearched("station-1", "station-2", 3, "live", "command", {
      ...TG,
      traceId: "trace-xyz",
    });

    await subscriber.handle(event);

    expect(repository.save).toHaveBeenCalledWith(event);
  });

  it("should not call repository.save for a non-analytics event", async () => {
    const repository = makeMockRepository();
    const subscriber = new PersistAnalyticsEventsSubscriber(repository);
    const event = new TransitDataImported("metrovalencia", 10, 3, 5, 120);

    await subscriber.handle(event);

    expect(repository.save).not.toHaveBeenCalled();
  });
});
