import { describe, it, expect, mock } from "bun:test";
import { ImportTransitData } from "./ImportTransitData";
import type { EventBus } from "@/core/application/event/EventBus";
import { TransitDataImported } from "@/core/application/event/TransitDataImported";
import { Line } from "@/core/domain/line/Line";
import { LineId } from "@/core/domain/line/LineId";
import { Network } from "@/core/domain/network/Network";
import type { NetworkCatalog } from "@/core/domain/network/NetworkCatalog";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { TransportType } from "@/core/domain/network/TransportType";
import { Station } from "@/core/domain/station/Station";
import { StationId } from "@/core/domain/station/StationId";
import { StationLocation } from "@/core/domain/station/StationLocation";
import { StationName } from "@/core/domain/station/StationName";
import { DateRange } from "@/core/domain/timetable/DateRange";
import type { NetworkTimetable } from "@/core/domain/timetable/NetworkTimetable";
import { PassingTime } from "@/core/domain/timetable/PassingTime";
import { Route } from "@/core/domain/timetable/Route";
import { RouteId } from "@/core/domain/timetable/RouteId";
import { RouteStation } from "@/core/domain/timetable/RouteStation";
import { Schedule } from "@/core/domain/timetable/Schedule";
import { ScheduleId } from "@/core/domain/timetable/ScheduleId";
import type { TimetableStore } from "@/core/domain/timetable/TimetableStore";
import { Trip } from "@/core/domain/timetable/Trip";
import { TripId } from "@/core/domain/timetable/TripId";
import { Weekdays } from "@/core/domain/timetable/Weekdays";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";

const metro = new NetworkId("metrovalencia");
const sid = (code: string) => new StationId(metro, code);
const at = (code: string, time: string, sequence: number) =>
  new PassingTime(sid(code), new TimeOfDay(time), new TimeOfDay(time), sequence);
const station = (code: string, name: string) =>
  new Station(sid(code), new StationName(name), new StationLocation(39.47, -0.37));

function makeTimetable(trips?: Trip[]): NetworkTimetable {
  return {
    network: metro,
    stations: [station("S1", "Xàtiva"), station("S2", "Colón")],
    routes: [
      new Route(
        new RouteId("R1"),
        new LineId(metro, "1"),
        [new RouteStation(sid("S1")), new RouteStation(sid("S2"))],
        TransportType.METRO,
      ),
    ],
    schedules: [
      new Schedule(
        new ScheduleId("SC1"),
        new Weekdays(true, true, true, true, true, false, false),
        new DateRange("2026-01-01", "2026-12-31"),
        [],
      ),
    ],
    trips: trips ?? [
      new Trip(new TripId("T1"), new RouteId("R1"), new ScheduleId("SC1"), [
        at("S1", "08:00:00", 1),
        at("S2", "08:10:00", 2),
      ]),
    ],
  };
}

function setup(known = true) {
  const timetableStore: TimetableStore = { replace: mock(() => Promise.resolve()) };
  const networkCatalog: NetworkCatalog = {
    find: mock(() => (known ? new Network(metro, "Metrovalencia", "Europe/Madrid") : null)),
    all: mock(() => []),
  };
  const eventBus: EventBus = { publish: mock(() => Promise.resolve()) };
  return {
    timetableStore,
    eventBus,
    useCase: new ImportTransitData(timetableStore, networkCatalog, eventBus),
  };
}

describe("ImportTransitData", () => {
  it("should replace the network's data and report counts", async () => {
    const { useCase, timetableStore } = setup();

    const result = await useCase.execute(makeTimetable());

    expect(result).toEqual({
      type: "imported",
      summary: {
        network: "metrovalencia",
        stationsImported: 2,
        routesImported: 1,
        linesImported: 1,
        schedulesImported: 1,
        tripsImported: 1,
      },
    });
    expect(timetableStore.replace).toHaveBeenCalledTimes(1);
  });

  it("should hand the store stations with transport types derived from the lines", async () => {
    const { useCase, timetableStore } = setup();

    await useCase.execute(makeTimetable());

    const [stored, lines] = (timetableStore.replace as ReturnType<typeof mock>).mock.calls[0] as [
      NetworkTimetable,
      Line[],
    ];
    expect(lines.map((l) => l.id.value)).toEqual(["metrovalencia:1"]);
    expect(stored.stations.map((s) => s.transportTypes)).toEqual([
      [TransportType.METRO],
      [TransportType.METRO],
    ]);
  });

  it("should drop truncated copies of longer trips before storing", async () => {
    const { useCase, timetableStore } = setup();
    const full = new Trip(new TripId("FULL"), new RouteId("R1"), new ScheduleId("SC1"), [
      at("S1", "08:00:00", 1),
      at("S2", "08:10:00", 2),
    ]);
    const truncated = new Trip(new TripId("CUT"), new RouteId("R1"), new ScheduleId("SC1"), [
      at("S1", "08:00:00", 1),
    ]);

    const result = await useCase.execute(makeTimetable([truncated, full]));

    expect(result.type === "imported" && result.summary.tripsImported).toBe(1);
    const [stored] = (timetableStore.replace as ReturnType<typeof mock>).mock.calls[0] as [
      NetworkTimetable,
    ];
    expect(stored.trips.map((t) => t.id.value)).toEqual(["FULL"]);
  });

  it("should publish TransitDataImported for the network after storing", async () => {
    const { useCase, eventBus } = setup();

    await useCase.execute(makeTimetable());

    const published = (eventBus.publish as ReturnType<typeof mock>).mock.calls[0]![0];
    expect(published).toBeInstanceOf(TransitDataImported);
    expect(published.network).toBe("metrovalencia");
  });

  it("should not publish when the store fails", async () => {
    const { useCase, timetableStore, eventBus } = setup();
    (timetableStore.replace as ReturnType<typeof mock>).mockImplementation(() =>
      Promise.reject(new Error("db down")),
    );

    await expect(useCase.execute(makeTimetable())).rejects.toThrow("db down");
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should refuse a network that is not configured", async () => {
    const { useCase, timetableStore, eventBus } = setup(false);

    const result = await useCase.execute(makeTimetable());

    expect(result).toEqual({ type: "unknown_network", network: "metrovalencia" });
    expect(timetableStore.replace).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });
});
