import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { MoveFavoriteJourneyUp } from "./MoveFavoriteJourneyUp";
import { makeSavedRepo, makeTransactionManager } from "./journeyTestSupport";
import { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import { Journey } from "@/core/domain/journey/Journey";
import { StationId } from "@/core/domain/station/StationId";
import { UserId } from "@/core/domain/user/UserId";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const j = (o: string, d: string) =>
  new Journey(StationId.of(TEST_NETWORK, o), StationId.of(TEST_NETWORK, d));

function savedWithTwo(): SavedJourneys {
  const saved = SavedJourneys.empty(userId);
  saved.addFavorite(j("A", "B"));
  saved.addFavorite(j("C", "D"));
  return saved;
}

describe("MoveFavoriteJourneyUp", () => {
  it("should move the favorite up and save", async () => {
    const saved = savedWithTwo();
    const repo = makeSavedRepo(saved);

    const result = await new MoveFavoriteJourneyUp(repo, makeTransactionManager()).execute(
      userId,
      "test:C",
      "test:D",
    );

    expect(result).toEqual({ status: "moved" });
    expect(saved.favorites[0]!.journey.originId.value).toBe("test:C");
    expect(repo.save).toHaveBeenCalledWith(saved);
  });

  it("should return already_first without saving", async () => {
    const repo = makeSavedRepo(savedWithTwo());
    const result = await new MoveFavoriteJourneyUp(repo, makeTransactionManager()).execute(
      userId,
      "test:A",
      "test:B",
    );
    expect(result).toEqual({ status: "already_first" });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it("should return not_saved without saving", async () => {
    const repo = makeSavedRepo(savedWithTwo());
    const useCase = new MoveFavoriteJourneyUp(repo, makeTransactionManager());
    expect(await useCase.execute(userId, "test:X", "test:Y")).toEqual({ status: "not_saved" });
    expect(await useCase.execute(userId, "test:X", "test:X")).toEqual({ status: "not_saved" });
    expect(repo.save).not.toHaveBeenCalled();
  });
});
