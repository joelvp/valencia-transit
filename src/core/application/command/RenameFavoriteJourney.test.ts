import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { RenameFavoriteJourney } from "./RenameFavoriteJourney";
import { makeSavedRepo, makeTransactionManager } from "./journeyTestSupport";
import { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import { Journey } from "@/core/domain/journey/Journey";
import { StationId } from "@/core/domain/station/StationId";
import { UserId } from "@/core/domain/user/UserId";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const j = (o: string, d: string) =>
  new Journey(StationId.of(TEST_NETWORK, o), StationId.of(TEST_NETWORK, d));

describe("RenameFavoriteJourney", () => {
  it("should rename a favorite and save", async () => {
    const saved = SavedJourneys.empty(userId);
    saved.addFavorite(j("A", "B"));
    const repo = makeSavedRepo(saved);

    const result = await new RenameFavoriteJourney(repo, makeTransactionManager()).execute(
      userId,
      "test:A",
      "test:B",
      "  Casa ",
    );

    expect(result).toEqual({ status: "renamed" });
    expect(saved.favorites[0]!.name?.value).toBe("Casa");
    expect(repo.save).toHaveBeenCalledWith(saved);
  });

  it("should return not_saved without saving", async () => {
    const repo = makeSavedRepo(SavedJourneys.empty(userId));

    const result = await new RenameFavoriteJourney(repo, makeTransactionManager()).execute(
      userId,
      "test:A",
      "test:B",
      "Casa",
    );

    expect(result).toEqual({ status: "not_saved" });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it("should return invalid_name for blank or too long names without loading", async () => {
    const repo = makeSavedRepo(SavedJourneys.empty(userId));
    const useCase = new RenameFavoriteJourney(repo, makeTransactionManager());

    expect(await useCase.execute(userId, "test:A", "test:B", "   ")).toEqual({
      status: "invalid_name",
    });
    expect(await useCase.execute(userId, "test:A", "test:B", "x".repeat(31))).toEqual({
      status: "invalid_name",
    });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it("should return not_saved for the same origin and destination", async () => {
    const repo = makeSavedRepo(SavedJourneys.empty(userId));
    const result = await new RenameFavoriteJourney(repo, makeTransactionManager()).execute(
      userId,
      "test:A",
      "test:A",
      "Casa",
    );
    expect(result).toEqual({ status: "not_saved" });
  });
});
