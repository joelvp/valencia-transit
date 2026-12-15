import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect, mock } from "bun:test";
import { AddFavoriteJourney } from "./AddFavoriteJourney";
import { makeTransactionManager, makeSavedRepo, makeStationRepo } from "./journeyTestSupport";
import type { EventBus } from "@/core/application/event/EventBus";
import { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import { Journey } from "@/core/domain/journey/Journey";
import { FavoriteJourneyAdded } from "@/core/domain/journey/FavoriteJourneyAdded";
import { StationId } from "@/core/domain/station/StationId";
import { UserId } from "@/core/domain/user/UserId";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const stations = { A: "Alpha", B: "Beta" };

function setup(saved = SavedJourneys.empty(userId), known: Record<string, string> = stations) {
  const repo = makeSavedRepo(saved);
  const tx = makeTransactionManager();
  const publishedAfterCommit: boolean[] = [];
  const eventBus: EventBus = {
    publish: mock(() => {
      publishedAfterCommit.push(tx.committed);
      return Promise.resolve();
    }),
  };
  const useCase = new AddFavoriteJourney(repo, makeStationRepo(known), tx, eventBus);
  return { repo, eventBus, useCase, saved, publishedAfterCommit };
}

describe("AddFavoriteJourney", () => {
  it("should add, save and publish a correlated event", async () => {
    const { repo, eventBus, useCase, saved } = setup();

    const result = await useCase.execute(userId, "test:A", "test:B", "trace-1");

    expect(result).toEqual({ status: "added" });
    expect(repo.save).toHaveBeenCalledWith(saved);
    const published = (eventBus.publish as ReturnType<typeof mock>).mock
      .calls[0]![0] as FavoriteJourneyAdded;
    expect(published).toBeInstanceOf(FavoriteJourneyAdded);
    expect(published.traceId).toBe("trace-1");
  });

  it("should lock with findForChange and publish only after the transaction commits", async () => {
    const { repo, useCase, publishedAfterCommit } = setup();

    await useCase.execute(userId, "test:A", "test:B");

    expect(repo.findForChange).toHaveBeenCalledTimes(1);
    expect(repo.findByUserId).not.toHaveBeenCalled();
    expect(publishedAfterCommit).toEqual([true]);
  });

  it("should publish nothing when the save fails inside the transaction", async () => {
    const { repo, eventBus, useCase } = setup();
    (repo.save as ReturnType<typeof mock>).mockImplementation(() =>
      Promise.reject(new Error("db down")),
    );

    await expect(useCase.execute(userId, "test:A", "test:B")).rejects.toThrow("db down");
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should return already_saved without saving or publishing", async () => {
    const saved = new SavedJourneys(userId, [
      {
        journey: new Journey(StationId.of(TEST_NETWORK, "A"), StationId.of(TEST_NETWORK, "B")),
        name: null,
      },
    ]);
    const { repo, eventBus, useCase } = setup(saved);

    expect(await useCase.execute(userId, "test:A", "test:B")).toEqual({ status: "already_saved" });
    expect(repo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should return limit_reached when the list is full", async () => {
    const full = Array.from({ length: SavedJourneys.MAX_FAVORITES }, (_, i) => ({
      journey: new Journey(StationId.of(TEST_NETWORK, `O${i}`), StationId.of(TEST_NETWORK, "Z")),
      name: null,
    }));
    const { repo, useCase } = setup(new SavedJourneys(userId, full));

    expect(await useCase.execute(userId, "test:A", "test:B")).toEqual({ status: "limit_reached" });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it("should return station_not_found when a station is unknown", async () => {
    const { repo, eventBus, useCase } = setup(undefined, { A: "Alpha" });

    expect(await useCase.execute(userId, "test:A", "test:B")).toEqual({
      status: "station_not_found",
    });
    expect(repo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should return invalid_journey when origin equals destination", async () => {
    const { repo, useCase } = setup();

    expect(await useCase.execute(userId, "test:A", "test:A")).toEqual({
      status: "invalid_journey",
    });
    expect(repo.save).not.toHaveBeenCalled();
  });
});
