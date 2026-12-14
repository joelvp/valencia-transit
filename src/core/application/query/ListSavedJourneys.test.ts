import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { ListSavedJourneys } from "./ListSavedJourneys";
import { makeSavedRepo, makeStationRepo } from "../command/journeyTestSupport";
import { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import { FavoriteName } from "@/core/domain/journey/FavoriteName";
import { Journey } from "@/core/domain/journey/Journey";
import { StationId } from "@/core/domain/station/StationId";
import { UserId } from "@/core/domain/user/UserId";

const userId = new UserId("550e8400-e29b-41d4-a716-446655440000");
const j = (o: string, d: string) =>
  new Journey(StationId.of(TEST_NETWORK, o), StationId.of(TEST_NETWORK, d));
const fav = (o: string, d: string, name: string | null = null) => ({
  journey: j(o, d),
  name: name ? new FavoriteName(name) : null,
});
const rec = (o: string, d: string) => ({ journey: j(o, d), searchCount: 1, suggested: false });
const names = { A: "Alpha", B: "Beta", C: "Gamma" };

describe("ListSavedJourneys", () => {
  it("should return favorites and recents with station names", async () => {
    const saved = new SavedJourneys(userId, [fav("A", "B", "Casa")], [rec("B", "C")]);
    const result = await new ListSavedJourneys(
      makeSavedRepo(saved),
      makeStationRepo(names),
    ).execute(userId);

    expect(result.favorites).toEqual([
      {
        originId: "test:A",
        originName: "Alpha",
        destinationId: "test:B",
        destinationName: "Beta",
        name: "Casa",
      },
    ]);
    expect(result.recents).toEqual([
      {
        originId: "test:B",
        originName: "Beta",
        destinationId: "test:C",
        destinationName: "Gamma",
        name: null,
      },
    ]);
  });

  it("should exclude recents that are favorites", async () => {
    const saved = new SavedJourneys(userId, [fav("A", "B")], [rec("A", "B"), rec("B", "C")]);
    const result = await new ListSavedJourneys(
      makeSavedRepo(saved),
      makeStationRepo(names),
    ).execute(userId);

    expect(result.recents.map((r) => r.originId)).toEqual(["test:B"]);
  });

  it("should skip journeys whose stations no longer exist", async () => {
    const saved = new SavedJourneys(userId, [fav("A", "B"), fav("A", "X")], [rec("X", "C")]);
    const result = await new ListSavedJourneys(
      makeSavedRepo(saved),
      makeStationRepo(names),
    ).execute(userId);

    expect(result.favorites).toHaveLength(1);
    expect(result.recents).toEqual([]);
  });

  it("should look up each station once", async () => {
    const saved = new SavedJourneys(userId, [fav("A", "B"), fav("B", "A")], [rec("A", "C")]);
    const stationRepo = makeStationRepo(names);

    await new ListSavedJourneys(makeSavedRepo(saved), stationRepo).execute(userId);

    expect(stationRepo.findById).toHaveBeenCalledTimes(3);
  });

  it("should return empty lists when nothing is saved", async () => {
    const result = await new ListSavedJourneys(
      makeSavedRepo(SavedJourneys.empty(userId)),
      makeStationRepo(names),
    ).execute(userId);

    expect(result).toEqual({ favorites: [], recents: [] });
  });
});
