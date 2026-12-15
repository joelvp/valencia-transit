import type { PgTable } from "drizzle-orm/pg-core";
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase } from "tests/helpers/db";
import { TimetableFixture } from "tests/helpers/TimetableFixture";
import { METRO } from "tests/helpers/network";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { StationId } from "@/core/domain/station/StationId";
import { Schedule } from "@/core/domain/timetable/Schedule";
import { ScheduleId } from "@/core/domain/timetable/ScheduleId";
import { ScheduleException } from "@/core/domain/timetable/ScheduleException";
import { Weekdays } from "@/core/domain/timetable/Weekdays";
import { DateRange } from "@/core/domain/timetable/DateRange";
import { TransportType } from "@/core/domain/network/TransportType";
import {
  stations,
  lines,
  lineStations,
  routes,
  routeStations,
  schedules,
  scheduleExceptions,
  trips,
  passingTimes,
} from "@/adapters/out/persistence/drizzle/schema";

const OTHER = new NetworkId("othercity");
const WEEKDAYS = new Weekdays(true, true, true, true, true, false, false);
const schedule = (id: string) =>
  new Schedule(new ScheduleId(id), WEEKDAYS, new DateRange("2024-01-01", "2024-12-31"), [
    new ScheduleException("2024-06-03", true),
  ]);

function fixture(network = METRO, suffix = "") {
  return new TimetableFixture(network)
    .station(`A${suffix}`, `Colón${suffix}`)
    .station(`B${suffix}`, `Xàtiva${suffix}`)
    .line("1", [`A${suffix}`, `B${suffix}`], "FEC601")
    .route("R1", "1")
    .schedule(schedule("WD"))
    .trip("T1", "R1", "WD", "Xàtiva", [
      [`A${suffix}`, "08:00"],
      [`B${suffix}`, "08:07"],
    ]);
}

describe("TimetableStoreDrizzle", () => {
  let container: Container;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearDatabase(container.db);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  async function counts() {
    const count = async (table: PgTable) => (await container.db.select().from(table)).length;
    return {
      stations: await count(stations),
      lines: await count(lines),
      lineStations: await count(lineStations),
      routes: await count(routes),
      routeStations: await count(routeStations),
      schedules: await count(schedules),
      exceptions: await count(scheduleExceptions),
      trips: await count(trips),
      passingTimes: await count(passingTimes),
    };
  }

  it("should store every part of the timetable under the network", async () => {
    await fixture().seed(container.timetableStore);

    expect(await counts()).toEqual({
      stations: 2,
      lines: 1,
      lineStations: 2,
      routes: 1,
      routeStations: 2,
      schedules: 1,
      exceptions: 1,
      trips: 1,
      passingTimes: 2,
    });
    const [station] = await container.db.select().from(stations);
    expect(station!.feedId).toBe("metrovalencia");
    expect(station!.transportTypes).toEqual(["metro"]);
  });

  it("should round-trip stations and lines through the read ports", async () => {
    await fixture().seed(container.timetableStore);

    const station = await container.stationDirectory.findById(StationId.of(METRO, "A"));
    const line = (await container.lineCatalog.findAll())[0]!;

    expect(station!.transportTypes).toEqual([TransportType.METRO]);
    expect(line.id.value).toBe("metrovalencia:1");
    expect(line.color?.value).toBe("FEC601");
    expect(line.stops.map((s) => s.stationId.value)).toEqual([
      "metrovalencia:A",
      "metrovalencia:B",
    ]);
  });

  it("should replace what the network had before", async () => {
    await fixture().seed(container.timetableStore);

    await new TimetableFixture(METRO)
      .station("Z", "Nou")
      .schedule(schedule("WE"))
      .seed(container.timetableStore);

    expect((await container.stationDirectory.findAll()).map((s) => s.id.value)).toEqual([
      "metrovalencia:Z",
    ]);
    expect(await counts()).toMatchObject({ lines: 0, routes: 0, trips: 0, passingTimes: 0, schedules: 1 });
  });

  it("should leave other networks untouched", async () => {
    await fixture(OTHER, "x").seed(container.timetableStore);

    await fixture().seed(container.timetableStore);
    await fixture().seed(container.timetableStore);

    const ids = (await container.stationDirectory.findAll()).map((s) => s.id.value).sort();
    expect(ids).toEqual(["metrovalencia:A", "metrovalencia:B", "othercity:Ax", "othercity:Bx"]);
    expect((await counts()).trips).toBe(2);
  });

  it("should replace one network without touching another that shares every code", async () => {
    const other = () =>
      new TimetableFixture(OTHER)
        .station("A", "Plaza")
        .station("B", "Puerto")
        .line("1", ["A", "B"], "00FF00")
        .route("R1", "1")
        .schedule(schedule("WD"))
        .trip("T1", "R1", "WD", "Puerto", [["A", "10:00"], ["B", "10:30"]]);
    await fixture().seed(container.timetableStore);
    await other().seed(container.timetableStore);
    const before = await counts();

    await fixture().seed(container.timetableStore);

    expect(await counts()).toEqual(before);
    const otherStations = await container.stationDirectory.findByName("Plaza");
    expect(otherStations.map((s) => s.id.value)).toEqual(["othercity:A"]);
    const otherLine = (await container.lineCatalog.findAll()).find((l) => l.id.network.equals(OTHER));
    expect(otherLine!.color?.value).toBe("00FF00");

    await new TimetableFixture(METRO).station("Z", "Nou").seed(container.timetableStore);

    expect((await counts()).trips).toBe(1);
    expect((await container.stationDirectory.findById(StationId.of(OTHER, "B")))!.name.value).toBe(
      "Puerto",
    );
  });

  it("should keep the previous data when the replacement fails midway", async () => {
    await fixture().seed(container.timetableStore);
    // The trip stops at a station that is not in the timetable: the last insert breaks a foreign key.
    const broken = new TimetableFixture(METRO)
      .station("N", "Nou")
      .line("9", ["N"])
      .route("R9", "9")
      .schedule(schedule("WD"))
      .trip("T9", "R9", "WD", "Nowhere", [["MISSING", "09:00"]]);

    await expect(broken.seed(container.timetableStore)).rejects.toThrow();

    expect((await container.stationDirectory.findAll()).map((s) => s.id.value).sort()).toEqual([
      "metrovalencia:A",
      "metrovalencia:B",
    ]);
    expect((await counts()).trips).toBe(1);
  });
});
