import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { GetNextDepartures } from "@/core/application/query/GetNextDepartures";
import { createContainer, type Container } from "@/adapters/container";
import { NetworkCatalogConfig } from "@/adapters/out/network/NetworkCatalogConfig";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { StationId } from "@/core/domain/station/StationId";
import { Schedule } from "@/core/domain/timetable/Schedule";
import { ScheduleId } from "@/core/domain/timetable/ScheduleId";
import { Weekdays } from "@/core/domain/timetable/Weekdays";
import { DateRange } from "@/core/domain/timetable/DateRange";
import { clearDatabase } from "../helpers/db";
import { serviceInstant } from "../helpers/serviceTime";
import { TimetableFixture } from "../helpers/TimetableFixture";
import { METRO } from "../helpers/network";

const TRAM = new NetworkId("tramcity");
const MONDAY = "2024-06-03";
const context = { channel: "telegram" } as const;

// Two networks reusing every code (stations, line, route, schedule, trip) with different data.
function network(id: NetworkId, names: [string, string], depart: [string, string], line: string) {
  return new TimetableFixture(id)
    .station("1", names[0])
    .station("2", names[1])
    .line("L", ["1", "2"], line)
    .route("R", "L")
    .schedule(
      new Schedule(
        new ScheduleId("WD"),
        new Weekdays(true, true, true, true, true, false, false),
        new DateRange("2024-01-01", "2024-12-31"),
        [],
      ),
    )
    .trip("T", "R", "WD", names[1], [
      ["1", depart[0]],
      ["2", depart[1]],
    ]);
}

describe("GetNextDepartures across networks sharing codes", () => {
  let container: Container;
  let useCase: GetNextDepartures;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearDatabase(container.db);
    await network(METRO, ["Colón", "Xàtiva"], ["08:00", "08:07"], "FF0000").seed(
      container.timetableStore,
    );
    await network(TRAM, ["Plaza", "Puerto"], ["08:10", "08:40"], "00FF00").seed(
      container.timetableStore,
    );
    useCase = new GetNextDepartures(
      container.stationDirectory,
      container.lineCatalog,
      container.timetableQuery,
      new NetworkCatalogConfig([
        { id: METRO.value, name: "Metro", timezone: "Europe/Madrid" },
        { id: TRAM.value, name: "Tram", timezone: "Europe/Madrid" },
      ]),
      container.eventBus,
    );
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  it("should return the second network's own departure and line", async () => {
    const now = serviceInstant(MONDAY, "07:50:00");

    const result = await useCase.execute(
      StationId.of(TRAM, "1").value,
      StationId.of(TRAM, "2").value,
      now,
      context,
    );

    if (result.type !== "departures") throw new Error(`got ${result.type}`);
    expect(result.origin.name).toBe("Plaza");
    expect(result.destination.name).toBe("Puerto");
    expect(result.departures.map((d) => [d.time, d.headsign, d.line?.color])).toEqual([
      ["08:10", "Puerto", "00FF00"],
    ]);
  });

  it("should keep the first network unaffected by the second", async () => {
    const now = serviceInstant(MONDAY, "07:50:00");

    const result = await useCase.execute(
      StationId.of(METRO, "1").value,
      StationId.of(METRO, "2").value,
      now,
      context,
    );

    if (result.type !== "departures") throw new Error(`got ${result.type}`);
    expect(result.departures.map((d) => [d.time, d.headsign, d.line?.color])).toEqual([
      ["08:00", "Xàtiva", "FF0000"],
    ]);
  });

  it("should not connect stations of different networks with equal codes", async () => {
    const result = await useCase.execute(
      StationId.of(METRO, "1").value,
      StationId.of(TRAM, "2").value,
      serviceInstant(MONDAY, "07:50:00"),
      context,
    );

    expect(result.type).toBe("not_connected");
  });
});
