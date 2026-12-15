import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase, clearTables } from "tests/helpers/db";
import { StationDirectoryDrizzle } from "./StationDirectoryDrizzle";
import { StationId } from "@/core/domain/station/StationId";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { stations } from "@/adapters/out/persistence/drizzle/schema";
import { StationMother } from "@/adapters/out/persistence/drizzle/repositories/mothers/StationMother";

const METRO = new NetworkId("metrovalencia");
const OTHER = "othercity";

describe("StationDirectoryDrizzle", () => {
  let container: Container;
  let directory: StationDirectoryDrizzle;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearTables(container.db, "stations");
    // Fresh instance per test: the fuzzy index is cached.
    directory = new StationDirectoryDrizzle(container.db);
    await container.db.insert(stations).values([
      StationMother.row({ id: "ST1", name: "Colón" }),
      StationMother.row({ id: "ST2", name: "Xàtiva", longitude: -0.38 }),
      StationMother.row({ id: "ST3", name: "Nou d'Octubre", longitude: -0.39 }),
    ]);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  describe("findById", () => {
    it("should return the station with a network-qualified id", async () => {
      const result = await directory.findById(StationId.of(METRO, "ST1"));

      expect(result!.id.value).toBe("metrovalencia:ST1");
      expect(result!.name.value).toBe("Colón");
    });

    it("should return null when the code does not exist", async () => {
      expect(await directory.findById(StationId.of(METRO, "NONE"))).toBeNull();
    });

    it("should not match the same code of another network", async () => {
      expect(await directory.findById(StationId.of(new NetworkId(OTHER), "ST1"))).toBeNull();
    });
  });

  describe("findByName", () => {
    it("should return the exact match", async () => {
      const result = await directory.findByName("Xàtiva");

      expect(result.map((s) => s.id.value)).toEqual(["metrovalencia:ST2"]);
    });

    it("should return every network's station sharing the name", async () => {
      await container.db
        .insert(stations)
        .values([StationMother.row({ id: "X1", feedId: OTHER, name: "Xàtiva" })]);

      const result = await directory.findByName("Xàtiva");

      expect(result.map((s) => s.id.value).sort()).toEqual(["metrovalencia:ST2", "othercity:X1"]);
    });

    it("should return an empty array when nothing matches", async () => {
      expect(await directory.findByName("Alameda")).toEqual([]);
    });
  });

  describe("findByNetwork", () => {
    it("should return only that network's stations", async () => {
      await container.db
        .insert(stations)
        .values([StationMother.row({ id: "X1", feedId: OTHER, name: "Patraix" })]);

      const metro = await directory.findByNetwork(METRO);
      const other = await directory.findByNetwork(new NetworkId(OTHER));

      expect(metro.map((s) => s.id.value).sort()).toEqual([
        "metrovalencia:ST1",
        "metrovalencia:ST2",
        "metrovalencia:ST3",
      ]);
      expect(other.map((s) => s.id.value)).toEqual(["othercity:X1"]);
    });

    it("should return an empty array for a network without stations", async () => {
      expect(await directory.findByNetwork(new NetworkId("nowhere"))).toEqual([]);
    });
  });

  describe("searchByName", () => {
    it("should find matches case-insensitively", async () => {
      const result = await directory.searchByName("col");

      expect(result.map((s) => s.id.value)).toEqual(["metrovalencia:ST1"]);
    });

    it("should be accent-insensitive and typo tolerant", async () => {
      expect((await directory.searchByName("xativa"))[0]!.id.code).toBe("ST2");
      expect((await directory.searchByName("xatifa"))[0]!.id.code).toBe("ST2");
    });

    it("should ignore apostrophes in partial matches", async () => {
      const result = await directory.searchByName("nou octubre");

      expect(result.map((s) => s.id.code)).toContain("ST3");
    });

    it("should search across networks", async () => {
      await container.db
        .insert(stations)
        .values([StationMother.row({ id: "X9", feedId: OTHER, name: "Patraix" })]);
      const fresh = new StationDirectoryDrizzle(container.db);

      const result = await fresh.searchByName("patraix");

      expect(result.map((s) => s.id.value)).toEqual(["othercity:X9"]);
    });

    it("should return no more than 5 results", async () => {
      await container.db.insert(stations).values(
        ["Nord", "Sud", "Est", "Oest", "Centre", "Alt"].map((n, i) =>
          StationMother.row({ id: `C${i}`, name: `Alameda ${n}`, longitude: -0.5 - i / 100 }),
        ),
      );
      const fresh = new StationDirectoryDrizzle(container.db);

      expect((await fresh.searchByName("alameda")).length).toBeLessThanOrEqual(5);
    });
  });

  describe("with the same codes in two networks", () => {
    const TRAM = new NetworkId("tramcity");

    beforeEach(async () => {
      await container.db.insert(stations).values([
        StationMother.row({ id: "ST1", feedId: "tramcity", name: "Plaza" }),
        StationMother.row({ id: "ST2", feedId: "tramcity", name: "Xàtiva" }),
      ]);
      directory = new StationDirectoryDrizzle(container.db);
    });

    it("should find each network's own station by id", async () => {
      const metro = await directory.findById(StationId.of(METRO, "ST1"));
      const tram = await directory.findById(StationId.of(TRAM, "ST1"));

      expect([metro!.id.value, metro!.name.value]).toEqual(["metrovalencia:ST1", "Colón"]);
      expect([tram!.id.value, tram!.name.value]).toEqual(["tramcity:ST1", "Plaza"]);
    });

    it("should keep each network's id when searching by name", async () => {
      expect((await directory.findByName("Colón")).map((s) => s.id.value)).toEqual([
        "metrovalencia:ST1",
      ]);
      expect((await directory.findByName("Plaza")).map((s) => s.id.value)).toEqual([
        "tramcity:ST1",
      ]);
      expect((await directory.searchByName("plaza")).map((s) => s.id.value)).toEqual([
        "tramcity:ST1",
      ]);
    });

    it("should return both stations sharing code and name, each with its own network", async () => {
      const ids = (await directory.findByName("Xàtiva")).map((s) => s.id.value).sort();

      expect(ids).toEqual(["metrovalencia:ST2", "tramcity:ST2"]);
    });
  });

  it("should return all stations of every network", async () => {
    await container.db
      .insert(stations)
      .values([StationMother.row({ id: "X9", feedId: OTHER, name: "Patraix" })]);

    const ids = (await directory.findAll()).map((s) => s.id.value).sort();

    expect(ids).toEqual([
      "metrovalencia:ST1",
      "metrovalencia:ST2",
      "metrovalencia:ST3",
      "othercity:X9",
    ]);
  });
});
