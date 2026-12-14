import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import AdmZip from "adm-zip";
import { writeFileSync, unlinkSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { GtfsParser } from "@/adapters/out/transit-data/gtfs/GtfsParser";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { StationId } from "@/core/domain/station/StationId";
import { ServiceDate } from "@/core/domain/time/ServiceDate";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";
import { ImportTransitData } from "@/core/application/import/ImportTransitData";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase } from "../helpers/db";

const NETWORK = new NetworkId("metrovalencia");

/**
 * Creates a minimal valid GTFS ZIP buffer in memory.
 * Contains:
 * - stops.txt: 2 stations
 * - routes.txt: 1 route
 * - trips.txt: 2 trips (one per direction)
 * - stop_times.txt: stop times for trips
 * - calendar.txt: 1 schedule (weekdays)
 * - calendar_dates.txt: empty (no exceptions)
 */
function createMinimalGtfsZip(): Buffer {
  const stopsCsv = [
    "stop_id,stop_name,stop_lat,stop_lon",
    "ST1,Colón,39.4682,-0.3765",
    "ST2,Xàtiva,39.4676,-0.3789",
  ].join("\n");

  const routesCsv = ["route_id,route_short_name,route_long_name,route_type", "L1,1,Línea 1,1"].join(
    "\n",
  );

  const tripsCsv = [
    "route_id,service_id,trip_id,direction_id",
    "L1,weekday,T1,0",
    "L1,weekday,T2,1",
  ].join("\n");

  const stopTimesCsv = [
    "trip_id,stop_id,arrival_time,departure_time,stop_sequence",
    "T1,ST1,06:00:00,06:00:00,1",
    "T1,ST2,06:05:00,06:05:00,2",
    "T2,ST2,06:10:00,06:10:00,1",
    "T2,ST1,06:15:00,06:15:00,2",
  ].join("\n");

  const calendarCsv = [
    "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date",
    "weekday,1,1,1,1,1,0,0,20240101,20241231",
  ].join("\n");

  const calendarDatesCsv = "service_id,date,exception_type";

  const zip = new AdmZip();
  zip.addFile("stops.txt", Buffer.from(stopsCsv, "utf-8"));
  zip.addFile("routes.txt", Buffer.from(routesCsv, "utf-8"));
  zip.addFile("trips.txt", Buffer.from(tripsCsv, "utf-8"));
  zip.addFile("stop_times.txt", Buffer.from(stopTimesCsv, "utf-8"));
  zip.addFile("calendar.txt", Buffer.from(calendarCsv, "utf-8"));
  zip.addFile("calendar_dates.txt", Buffer.from(calendarDatesCsv, "utf-8"));

  return zip.toBuffer();
}

describe("ImportTransitData Component Test", () => {
  let container: Container;
  let zipBuffer: Buffer;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearDatabase(container.db);
    zipBuffer = createMinimalGtfsZip();
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  function parseMinimalGtfs(network = NETWORK) {
    const tempPath = join(tmpdir(), `test-gtfs-${network.value}-${process.pid}.zip`);
    writeFileSync(tempPath, zipBuffer);
    try {
      return new GtfsParser().parse(tempPath, network);
    } finally {
      unlinkSync(tempPath);
    }
  }

  function importUseCase(): ImportTransitData {
    return new ImportTransitData(
      container.timetableStore,
      container.networkCatalog,
      container.eventBus,
    );
  }

  it("should parse GTFS ZIP into a network timetable", () => {
    const timetable = parseMinimalGtfs();

    expect(timetable.network.value).toBe("metrovalencia");
    expect(timetable.stations).toHaveLength(2);
    expect(timetable.schedules).toHaveLength(1);
    expect(timetable.trips).toHaveLength(2);
  });

  it("should import GTFS data into the database and report the counts", async () => {
    const result = await importUseCase().execute(parseMinimalGtfs());

    expect(result.type).toBe("imported");
    if (result.type !== "imported") return;
    expect(result.summary).toEqual({
      network: "metrovalencia",
      stationsImported: 2,
      routesImported: 1,
      linesImported: 1, // 1 route_id = 1 line
      schedulesImported: 1,
      tripsImported: 2,
    });
  });

  it("should make the imported timetable queryable end to end", async () => {
    await importUseCase().execute(parseMinimalGtfs());

    const colon = StationId.of(NETWORK, "ST1");
    const xativa = StationId.of(NETWORK, "ST2");
    const monday = new ServiceDate("2024-06-03");

    expect((await container.stationDirectory.findAll()).map((s) => s.id.value).sort()).toEqual([
      "metrovalencia:ST1",
      "metrovalencia:ST2",
    ]);
    const runs = await container.timetableQuery.runsBetween(
      colon,
      xativa,
      monday,
      new TimeOfDay("05:00:00"),
    );
    expect(runs.map((r) => [r.departsAt.value, r.routeLineId?.value])).toEqual([
      ["06:00:00", "metrovalencia:1"],
    ]);
    expect((await container.lineCatalog.servingBoth(colon, xativa)).map((l) => l.id.value)).toEqual(
      ["metrovalencia:1"],
    );
  });

  it("should replace existing data when re-importing the same network", async () => {
    const timetable = parseMinimalGtfs();

    await importUseCase().execute(timetable);
    const second = await importUseCase().execute(timetable);

    expect(second.type).toBe("imported");
    expect(await container.stationDirectory.findAll()).toHaveLength(2);
  });

  it("should reject a network that is not declared in config and store nothing", async () => {
    const result = await importUseCase().execute(parseMinimalGtfs(new NetworkId("atlantis")));

    expect(result).toEqual({ type: "unknown_network", network: "atlantis" });
    expect(await container.stationDirectory.findAll()).toHaveLength(0);
  });
});
