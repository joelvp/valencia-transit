import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { IsFavoriteJourney } from "./IsFavoriteJourney";
import { makeSavedRepo } from "../command/journeyTestSupport";
import { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import { Journey } from "@/core/domain/journey/Journey";
import { StationId } from "@/core/domain/station/StationId";
import { UserId } from "@/core/domain/user/UserId";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const j = (o: string, d: string) =>
  new Journey(StationId.of(TEST_NETWORK, o), StationId.of(TEST_NETWORK, d));

describe("IsFavoriteJourney", () => {
  it("should return true for a saved favorite", async () => {
    const saved = SavedJourneys.empty(userId);
    saved.addFavorite(j("A", "B"));
    expect(
      await new IsFavoriteJourney(makeSavedRepo(saved)).execute(userId, "test:A", "test:B"),
    ).toBe(true);
  });

  it("should return false for an unknown or reversed journey", async () => {
    const saved = SavedJourneys.empty(userId);
    saved.addFavorite(j("A", "B"));
    const useCase = new IsFavoriteJourney(makeSavedRepo(saved));
    expect(await useCase.execute(userId, "test:B", "test:A")).toBe(false);
  });

  it("should return false for the same origin and destination", async () => {
    const useCase = new IsFavoriteJourney(makeSavedRepo(SavedJourneys.empty(userId)));
    expect(await useCase.execute(userId, "test:A", "test:A")).toBe(false);
  });
});
