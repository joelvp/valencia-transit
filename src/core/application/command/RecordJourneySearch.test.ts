import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { RecordJourneySearch } from "./RecordJourneySearch";
import { makeSavedRepo, makeTransactionManager } from "./journeyTestSupport";
import { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import { Journey } from "@/core/domain/journey/Journey";
import { StationId } from "@/core/domain/station/StationId";
import { UserId } from "@/core/domain/user/UserId";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const j = (o: string, d: string) =>
  new Journey(StationId.of(TEST_NETWORK, o), StationId.of(TEST_NETWORK, d));

describe("RecordJourneySearch", () => {
  it("should remember the journey and save once", async () => {
    const saved = SavedJourneys.empty(userId);
    const repo = makeSavedRepo(saved);

    const result = await new RecordJourneySearch(repo, makeTransactionManager()).execute(
      userId,
      "test:A",
      "test:B",
    );

    expect(result).toEqual({ isFavorite: false, suggestFavorite: false });
    expect(saved.recents.map((r) => r.journey.originId.value)).toEqual(["test:A"]);
    expect(repo.findForChange).toHaveBeenCalledTimes(1);
    expect(repo.save).toHaveBeenCalledWith(saved);
  });

  it("should suggest a favorite on the third search", async () => {
    const saved = SavedJourneys.empty(userId);
    const useCase = new RecordJourneySearch(makeSavedRepo(saved), makeTransactionManager());

    await useCase.execute(userId, "test:A", "test:B");
    await useCase.execute(userId, "test:A", "test:B");
    const third = await useCase.execute(userId, "test:A", "test:B");
    const fourth = await useCase.execute(userId, "test:A", "test:B");

    expect(third).toEqual({ isFavorite: false, suggestFavorite: true });
    expect(fourth.suggestFavorite).toBe(false);
  });

  it("should report a favorite journey and never suggest it", async () => {
    const saved = SavedJourneys.empty(userId);
    saved.addFavorite(j("A", "B"));
    const useCase = new RecordJourneySearch(makeSavedRepo(saved), makeTransactionManager());

    await useCase.execute(userId, "test:A", "test:B");
    await useCase.execute(userId, "test:A", "test:B");
    const result = await useCase.execute(userId, "test:A", "test:B");

    expect(result).toEqual({ isFavorite: true, suggestFavorite: false });
  });

  it("should ignore a journey with the same origin and destination", async () => {
    const repo = makeSavedRepo(SavedJourneys.empty(userId));

    const result = await new RecordJourneySearch(repo, makeTransactionManager()).execute(
      userId,
      "test:A",
      "test:A",
    );

    expect(result).toEqual({ isFavorite: false, suggestFavorite: false });
    expect(repo.save).not.toHaveBeenCalled();
  });
});
