import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect, mock } from "bun:test";
import { RemoveFavoriteJourney } from "./RemoveFavoriteJourney";
import { makeTransactionManager, makeSavedRepo } from "./journeyTestSupport";
import type { EventBus } from "@/core/application/event/EventBus";
import { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import { Journey } from "@/core/domain/journey/Journey";
import { FavoriteJourneyRemoved } from "@/core/domain/journey/FavoriteJourneyRemoved";
import { StationId } from "@/core/domain/station/StationId";
import { UserId } from "@/core/domain/user/UserId";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const journey = new Journey(StationId.of(TEST_NETWORK, "A"), StationId.of(TEST_NETWORK, "B"));

function setup(saved: SavedJourneys) {
  const repo = makeSavedRepo(saved);
  const tx = makeTransactionManager();
  const publishedAfterCommit: boolean[] = [];
  const eventBus: EventBus = {
    publish: mock(() => {
      publishedAfterCommit.push(tx.committed);
      return Promise.resolve();
    }),
  };
  return {
    repo,
    eventBus,
    useCase: new RemoveFavoriteJourney(repo, tx, eventBus),
    saved,
    publishedAfterCommit,
  };
}

describe("RemoveFavoriteJourney", () => {
  it("should remove, save and publish a correlated event", async () => {
    const { repo, eventBus, useCase, saved } = setup(
      new SavedJourneys(userId, [{ journey, name: null }]),
    );

    expect(await useCase.execute(userId, "test:A", "test:B", "trace-1")).toEqual({
      status: "removed",
    });
    expect(repo.save).toHaveBeenCalledWith(saved);
    const published = (eventBus.publish as ReturnType<typeof mock>).mock
      .calls[0]![0] as FavoriteJourneyRemoved;
    expect(published).toBeInstanceOf(FavoriteJourneyRemoved);
    expect(published.traceId).toBe("trace-1");
  });

  it("should lock with findForChange and publish only after the transaction commits", async () => {
    const { repo, useCase, publishedAfterCommit } = setup(
      new SavedJourneys(userId, [{ journey, name: null }]),
    );

    await useCase.execute(userId, "test:A", "test:B");

    expect(repo.findForChange).toHaveBeenCalledTimes(1);
    expect(repo.findByUserId).not.toHaveBeenCalled();
    expect(publishedAfterCommit).toEqual([true]);
  });

  it("should publish nothing when the save fails inside the transaction", async () => {
    const { repo, eventBus, useCase } = setup(new SavedJourneys(userId, [{ journey, name: null }]));
    (repo.save as ReturnType<typeof mock>).mockImplementation(() =>
      Promise.reject(new Error("db down")),
    );

    await expect(useCase.execute(userId, "test:A", "test:B")).rejects.toThrow("db down");
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should return not_saved without saving or publishing", async () => {
    const { repo, eventBus, useCase } = setup(SavedJourneys.empty(userId));

    expect(await useCase.execute(userId, "test:A", "test:B")).toEqual({ status: "not_saved" });
    expect(repo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should return not_saved when origin equals destination", async () => {
    const { useCase } = setup(SavedJourneys.empty(userId));

    expect(await useCase.execute(userId, "test:A", "test:A")).toEqual({ status: "not_saved" });
  });
});
