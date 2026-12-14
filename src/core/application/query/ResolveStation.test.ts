import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect, mock } from "bun:test";
import { ResolveStation } from "./ResolveStation";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import type { EventBus } from "@/core/application/event/EventBus";
import { StationDisambiguationShown } from "@/core/application/analytics/StationDisambiguationShown";
import { DepartureSearchFailed } from "@/core/application/analytics/DepartureSearchFailed";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { Station } from "@/core/domain/station/Station";
import { StationId } from "@/core/domain/station/StationId";
import { StationName } from "@/core/domain/station/StationName";
import { StationLocation } from "@/core/domain/station/StationLocation";

const TG = { channel: "telegram" } as const;
const station = (id: string, name: string) =>
  new Station(
    StationId.of(TEST_NETWORK, id),
    new StationName(name),
    new StationLocation(39.47, -0.37),
  );

function setup(exact: Station | Station[] | null, search: Station[] = []) {
  const repo = {
    findByName: mock(() => Promise.resolve(exact === null ? [] : [exact].flat())),
    searchByName: mock(() => Promise.resolve(search)),
  } as unknown as StationDirectory;
  const eventBus: EventBus = { publish: mock(() => Promise.resolve()) };
  return { repo, eventBus, useCase: new ResolveStation(repo, eventBus) };
}

describe("ResolveStation", () => {
  it("should return the exact match without searching", async () => {
    const { useCase, repo } = setup(station("S1", "Colón"));

    expect(await useCase.execute("Colón")).toEqual({
      type: "found",
      station: { id: "test:S1", network: "test", name: "Colón" },
    });
    expect(repo.searchByName).not.toHaveBeenCalled();
  });

  it("should fall back to a unique fuzzy match", async () => {
    const { useCase } = setup(null, [station("S1", "Colón")]);

    expect(await useCase.execute("colon")).toEqual({
      type: "found",
      station: { id: "test:S1", network: "test", name: "Colón" },
    });
  });

  it("should return the first 5 candidates when ambiguous", async () => {
    const many = Array.from({ length: 7 }, (_, i) => station(`P${i}`, `Paterna ${i}`));
    const { useCase } = setup(null, many);

    const result = await useCase.execute("Paterna");

    expect(result.type === "ambiguous" && result.candidates).toHaveLength(5);
  });

  it("should be ambiguous when the exact name exists in several networks", async () => {
    const other = new Station(
      StationId.of(new NetworkId("other"), "9"),
      new StationName("Colón"),
      new StationLocation(40, -3),
    );
    const { useCase, repo } = setup([station("S1", "Colón"), other]);

    const result = await useCase.execute("Colón");

    expect(result.type === "ambiguous" && result.candidates.map((c) => c.id)).toEqual([
      "test:S1",
      "other:9",
    ]);
    expect(repo.searchByName).not.toHaveBeenCalled();
  });

  it("should return not_found when nothing matches", async () => {
    const { useCase } = setup(null);

    expect(await useCase.execute("Zzz")).toEqual({ type: "not_found" });
  });

  it("should publish nothing when no role is given", async () => {
    const { useCase, eventBus } = setup(null);

    await useCase.execute("Zzz", TG);

    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should publish StationDisambiguationShown for an ambiguous role", async () => {
    const { useCase, eventBus } = setup(null, [
      station("A", "Alboraya 1"),
      station("B", "Alboraya 2"),
    ]);

    await useCase.execute("Alboraya", { ...TG, role: "destination", mode: "wizard" });

    const event = (eventBus.publish as ReturnType<typeof mock>).mock.calls[0]![0];
    expect(event).toBeInstanceOf(StationDisambiguationShown);
    expect(event).toMatchObject({ field: "destination", candidatesCount: 2 });
  });

  it("should publish station_not_found with the other station id for a destination", async () => {
    const { useCase, eventBus } = setup(null);

    await useCase.execute("Zzz", { ...TG, role: "destination", otherStationId: "test:S1" });

    const event = (eventBus.publish as ReturnType<typeof mock>).mock.calls[0]![0];
    expect(event).toBeInstanceOf(DepartureSearchFailed);
    expect(event).toMatchObject({
      reason: "station_not_found",
      mode: "command",
      originStationId: "test:S1",
    });
  });

  it("should publish station_not_found without ids for an origin", async () => {
    const { useCase, eventBus } = setup(null);

    await useCase.execute("Zzz", { ...TG, role: "origin" });

    const event = (eventBus.publish as ReturnType<typeof mock>).mock.calls[0]![0];
    expect(event.originStationId).toBeUndefined();
  });
});
