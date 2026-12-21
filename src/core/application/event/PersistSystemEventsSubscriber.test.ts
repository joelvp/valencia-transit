import { describe, it, expect, mock } from "bun:test";
import { PersistSystemEventsSubscriber } from "./PersistSystemEventsSubscriber";
import { TransitDataImported } from "./TransitDataImported";
import type { SystemEventRepository } from "./SystemEventRepository";
import { UserRegistered } from "@/core/domain/user/UserRegistered";
import { DepartureSearched } from "@/core/application/analytics/DepartureSearched";

const TG = { channel: "telegram" } as const;

function makeMockRepository(): SystemEventRepository {
  return {
    save: mock(() => Promise.resolve()),
    findAll: mock(() => Promise.resolve([])),
    findByType: mock(() => Promise.resolve([])),
    findBySubjectId: mock(() => Promise.resolve([])),
    findByTypesSince: mock(() => Promise.resolve([])),
    findLatestBySubjectId: mock(() => Promise.resolve(null)),
  };
}

describe("PersistSystemEventsSubscriber", () => {
  it("should save an application event", async () => {
    const repository = makeMockRepository();
    const event = new TransitDataImported("metrovalencia", 10, 3, 5, 120, "trace-abc");

    await new PersistSystemEventsSubscriber(repository).handle(event);

    expect(repository.save).toHaveBeenCalledTimes(1);
    expect(repository.save).toHaveBeenCalledWith(event);
  });

  it("should not save a domain event", async () => {
    const repository = makeMockRepository();
    const event = new UserRegistered("u1", "es");

    await new PersistSystemEventsSubscriber(repository).handle(event);

    expect(repository.save).not.toHaveBeenCalled();
  });

  it("should not save an analytics event", async () => {
    const repository = makeMockRepository();
    const event = new DepartureSearched("s1", "s2", 3, "live", "command", TG);

    await new PersistSystemEventsSubscriber(repository).handle(event);

    expect(repository.save).not.toHaveBeenCalled();
  });
});
