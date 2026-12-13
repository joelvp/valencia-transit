import { describe, it, expect, mock } from "bun:test";
import { PersistAuditEventsSubscriber } from "./PersistAuditEventsSubscriber";
import { TransitDataImported } from "./TransitDataImported";
import type { AuditEventRepository } from "./AuditEventRepository";
import { UserRegistered } from "@/core/domain/user/UserRegistered";
import { DepartureSearched } from "@/core/application/analytics/DepartureSearched";

const TG = { channel: "telegram" } as const;

function makeMockRepository(): AuditEventRepository {
  return {
    save: mock(() => Promise.resolve()),
    findAll: mock(() => Promise.resolve([])),
    findByType: mock(() => Promise.resolve([])),
    findBySubjectId: mock(() => Promise.resolve([])),
  };
}

describe("PersistAuditEventsSubscriber", () => {
  it("should save an application event", async () => {
    const repository = makeMockRepository();
    const event = new TransitDataImported("metrovalencia", 10, 3, 5, 120, "trace-abc");

    await new PersistAuditEventsSubscriber(repository).handle(event);

    expect(repository.save).toHaveBeenCalledTimes(1);
    expect(repository.save).toHaveBeenCalledWith(event);
  });

  it("should save a domain event", async () => {
    const repository = makeMockRepository();
    const event = new UserRegistered("u1", "es");

    await new PersistAuditEventsSubscriber(repository).handle(event);

    expect(repository.save).toHaveBeenCalledWith(event);
  });

  it("should not save an analytics event", async () => {
    const repository = makeMockRepository();
    const event = new DepartureSearched("s1", "s2", 3, "live", "command", TG);

    await new PersistAuditEventsSubscriber(repository).handle(event);

    expect(repository.save).not.toHaveBeenCalled();
  });
});
