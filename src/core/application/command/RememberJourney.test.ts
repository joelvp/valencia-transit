import { describe, it, expect } from "bun:test";
import { RememberJourney } from "./RememberJourney";
import { makeSavedRepo } from "./journeyTestSupport";
import { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import { UserId } from "@/core/domain/user/UserId";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");

describe("RememberJourney", () => {
  it("should remember the journey and save", async () => {
    const saved = SavedJourneys.empty(userId);
    const repo = makeSavedRepo(saved);

    await new RememberJourney(repo).execute(userId, "A", "B");

    expect(saved.recents.map((j) => j.originId.value)).toEqual(["A"]);
    expect(repo.save).toHaveBeenCalledWith(saved);
  });

  it("should ignore a journey with the same origin and destination", async () => {
    const repo = makeSavedRepo(SavedJourneys.empty(userId));

    await new RememberJourney(repo).execute(userId, "A", "A");

    expect(repo.save).not.toHaveBeenCalled();
  });
});
