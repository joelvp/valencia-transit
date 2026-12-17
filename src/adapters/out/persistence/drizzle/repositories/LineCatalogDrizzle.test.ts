import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase, clearTables } from "tests/helpers/db";
import { LineCatalogDrizzle } from "./LineCatalogDrizzle";
import { LineId } from "@/core/domain/line/LineId";
import { StationId } from "@/core/domain/station/StationId";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { stations, lines, lineStations } from "@/adapters/out/persistence/drizzle/schema";
import { StationMother } from "@/adapters/out/persistence/drizzle/repositories/mothers/StationMother";
import { LineMother } from "@/adapters/out/persistence/drizzle/repositories/mothers/LineMother";

const METRO = new NetworkId("metrovalencia");
const OTHER = "othercity";
const station = (code: string) => StationId.of(METRO, code);

describe("LineCatalogDrizzle", () => {
  let container: Container;
  let catalog: LineCatalogDrizzle;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearTables(container.db, "line_stations", "lines", "stations");
    catalog = new LineCatalogDrizzle(container.db);

    await container.db.insert(stations).values([
      StationMother.row(),
      StationMother.row({ id: "ST2", name: "Xàtiva", longitude: -0.38 }),
      StationMother.row({ id: "ST3", name: "Alameda", latitude: 39.48, longitude: -0.36 }),
    ]);
    await container.db
      .insert(lines)
      .values([LineMother.row(), LineMother.row({ id: "L2", name: "Línia 2" })]);
    await container.db.insert(lineStations).values([
      LineMother.stopRow({ stationId: "ST2", sequence: 2 }),
      LineMother.stopRow({ stationId: "ST1", sequence: 1 }),
      LineMother.stopRow({ lineId: "L2", stationId: "ST2", sequence: 1 }),
      LineMother.stopRow({ lineId: "L2", stationId: "ST3", sequence: 2 }),
    ]);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  describe("findById", () => {
    it("should return the line with qualified ids and its stops in sequence order", async () => {
      const result = await catalog.findById(LineId.of(METRO, "L1"));

      expect(result!.id.value).toBe("metrovalencia:L1");
      expect(result!.stops.map((s) => s.stationId.value)).toEqual([
        "metrovalencia:ST1",
        "metrovalencia:ST2",
      ]);
    });

    it("should return null for an unknown code or another network's code", async () => {
      expect(await catalog.findById(LineId.of(METRO, "NONE"))).toBeNull();
      expect(await catalog.findById(LineId.of(new NetworkId(OTHER), "L1"))).toBeNull();
    });
  });

  it("should return every line of every network with its own stops", async () => {
    await container.db.insert(stations).values([StationMother.row({ id: "O1", feedId: OTHER })]);
    await container.db.insert(lines).values([LineMother.row({ id: "L1", feedId: OTHER })]);
    await container.db
      .insert(lineStations)
      .values([LineMother.stopRow({ stationId: "O1", feedId: OTHER, sequence: 1 })]);

    const result = await catalog.findAll();

    const byId = new Map(result.map((l) => [l.id.value, l.stops.length]));
    expect(byId).toEqual(
      new Map([
        ["metrovalencia:L1", 2],
        ["metrovalencia:L2", 2],
        ["othercity:L1", 1],
      ]),
    );
  });

  describe("servingBoth", () => {
    it("should return the lines that stop at both stations", async () => {
      const result = await catalog.servingBoth(station("ST1"), station("ST2"));

      expect(result.map((l) => l.id.value)).toEqual(["metrovalencia:L1"]);
    });

    it("should return every line serving both when several do", async () => {
      const result = await catalog.servingBoth(station("ST2"), station("ST3"));

      expect(result.map((l) => l.id.value)).toEqual(["metrovalencia:L2"]);
    });

    it("should return an empty array when no line serves both", async () => {
      expect(await catalog.servingBoth(station("ST1"), station("ST3"))).toEqual([]);
    });

    it("should ignore a line of another network with the same codes", async () => {
      await container.db.insert(stations).values([
        StationMother.row({ id: "ST1", feedId: OTHER }),
        StationMother.row({ id: "ST3", feedId: OTHER }),
      ]);
      await container.db.insert(lines).values([LineMother.row({ id: "L1", feedId: OTHER })]);
      await container.db.insert(lineStations).values([
        LineMother.stopRow({ stationId: "ST1", feedId: OTHER, sequence: 1 }),
        LineMother.stopRow({ stationId: "ST3", feedId: OTHER, sequence: 2 }),
      ]);

      const result = await catalog.servingBoth(station("ST1"), station("ST3"));

      expect(result).toEqual([]);
    });

    it("should return nothing for stations of different networks", async () => {
      const foreign = StationId.of(new NetworkId(OTHER), "ST2");

      expect(await catalog.servingBoth(station("ST1"), foreign)).toEqual([]);
    });
  });

  describe("servingStation", () => {
    it("should return every line that stops at the station", async () => {
      const result = await catalog.servingStation(station("ST2"));

      expect(result.map((l) => l.id.value).sort()).toEqual([
        "metrovalencia:L1",
        "metrovalencia:L2",
      ]);
    });

    it("should return an empty array for a station no line serves", async () => {
      expect(await catalog.servingStation(station("NOPE"))).toEqual([]);
    });
  });
});
