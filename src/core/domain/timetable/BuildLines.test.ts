import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { BuildLines } from "./BuildLines";
import { Route } from "@/core/domain/timetable/Route";
import { RouteId } from "@/core/domain/timetable/RouteId";
import { Trip } from "@/core/domain/timetable/Trip";
import { TripId } from "@/core/domain/timetable/TripId";
import { PassingTime } from "@/core/domain/timetable/PassingTime";
import { LineId } from "@/core/domain/line/LineId";
import { StationId } from "@/core/domain/station/StationId";
import { ScheduleId } from "@/core/domain/timetable/ScheduleId";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";
import { TransportType } from "@/core/domain/network/TransportType";

const SCHEDULE = new ScheduleId("S1");
const TIME = new TimeOfDay("08:00:00");

function makePt(stationId: string, sequence: number): PassingTime {
  return new PassingTime(StationId.of(TEST_NETWORK, stationId), TIME, TIME, sequence);
}

function makeRoute(routeId: string, lineId: string, transportType = TransportType.METRO): Route {
  return new Route(new RouteId(routeId), LineId.of(TEST_NETWORK, lineId), [], transportType);
}

function makeTrip(tripId: string, routeId: string, stationIds: string[]): Trip {
  const pts = stationIds.map((sid, idx) => makePt(sid, idx + 1));
  return new Trip(new TripId(tripId), new RouteId(routeId), SCHEDULE, pts);
}

describe("BuildLines", () => {
  it("should build a line from one route and one trip", () => {
    const routes = [makeRoute("R1", "1")];
    const trips = [makeTrip("T1", "R1", ["A", "B", "C"])];

    const lines = BuildLines.fromRoutesAndTrips(routes, trips);

    expect(lines).toHaveLength(1);
    const line = lines[0]!;
    expect(line.id.code).toBe("1");
    expect(line.name.value).toBe("Línia 1");
    expect(line.stops).toHaveLength(3);
    expect(line.stops.map((s) => s.stationId.code)).toEqual(["A", "B", "C"]);
  });

  it("should take the colour and transport type from the given presentation", () => {
    const routes = [makeRoute("R4", "4")];
    const trips = [makeTrip("T1", "R4", ["A", "B"])];

    const lines = BuildLines.fromRoutesAndTrips(routes, trips, {
      "4": { color: "014A99", transportType: TransportType.TRAM },
    });

    expect(lines[0]!.color?.value).toBe("014A99");
    expect(lines[0]!.transportType.equals(TransportType.TRAM)).toBe(true);
  });

  it("should default the transport type to the route's", () => {
    const routes = [makeRoute("R7", "7", TransportType.BUS)];
    const trips = [makeTrip("T1", "R7", ["A", "B"])];

    const lines = BuildLines.fromRoutesAndTrips(routes, trips, { "7": { color: "112233" } });

    expect(lines[0]!.transportType.equals(TransportType.BUS)).toBe(true);
  });

  it("should assign null color for unknown line id", () => {
    const routes = [makeRoute("R99", "99")];
    const trips = [makeTrip("T1", "R99", ["A", "B"])];

    const lines = BuildLines.fromRoutesAndTrips(routes, trips);

    expect(lines[0]!.color).toBeNull();
  });

  it("should exclude stations appearing in less than 15% of trips", () => {
    // 10 trips through A→B→C, only 1 trip through A→B→C→D
    // D appears in 1/11 ≈ 9% → should be excluded
    const routes = [makeRoute("R1", "1")];
    const mainTrips = Array.from({ length: 10 }, (_, i) =>
      makeTrip(`T${i}`, "R1", ["A", "B", "C"]),
    );
    const rareTrip = makeTrip("T10", "R1", ["A", "B", "C", "D"]);
    const trips = [...mainTrips, rareTrip];

    const lines = BuildLines.fromRoutesAndTrips(routes, trips);

    const stopIds = lines[0]!.stops.map((s) => s.stationId.code);
    expect(stopIds).not.toContain("D");
    expect(stopIds).toEqual(["A", "B", "C"]);
  });

  it("should include stations appearing in exactly 15% of trips", () => {
    // 10 trips: 8 through A→B→C, 2 through A→B→C→D
    // D appears in 2/10 = 20% → should be included
    const routes = [makeRoute("R1", "1")];
    const mainTrips = Array.from({ length: 8 }, (_, i) => makeTrip(`T${i}`, "R1", ["A", "B", "C"]));
    const branchTrips = Array.from({ length: 2 }, (_, i) =>
      makeTrip(`TB${i}`, "R1", ["A", "B", "C", "D"]),
    );
    const trips = [...mainTrips, ...branchTrips];

    const lines = BuildLines.fromRoutesAndTrips(routes, trips);

    const stopIds = lines[0]!.stops.map((s) => s.stationId.code);
    expect(stopIds).toContain("D");
  });

  it("should insert a branch station at the correct position", () => {
    // Reference trip (longest): A→B→C→D (4 stops)
    // Branch trip: A→B→X→C→D — X appears in 2/6 trips ≈ 33% (above threshold)
    // X should be inserted between B and C in the sequence
    const routes = [makeRoute("R1", "1")];
    const mainTrips = Array.from({ length: 4 }, (_, i) =>
      makeTrip(`T${i}`, "R1", ["A", "B", "C", "D"]),
    );
    const branchTrips = Array.from({ length: 2 }, (_, i) =>
      makeTrip(`TB${i}`, "R1", ["A", "B", "X", "C", "D"]),
    );
    const trips = [...mainTrips, ...branchTrips];

    const lines = BuildLines.fromRoutesAndTrips(routes, trips);

    const stopIds = lines[0]!.stops.map((s) => s.stationId.code);
    expect(stopIds).toContain("X");
    const xIdx = stopIds.indexOf("X");
    const bIdx = stopIds.indexOf("B");
    const cIdx = stopIds.indexOf("C");
    expect(xIdx).toBeGreaterThan(bIdx);
    expect(xIdx).toBeLessThan(cIdx);
  });

  it("should skip a line with no trips", () => {
    const routes = [makeRoute("R1", "1")];
    const trips: Trip[] = [];

    const lines = BuildLines.fromRoutesAndTrips(routes, trips);

    expect(lines).toHaveLength(0);
  });

  it("should build multiple lines from routes with different lineIds", () => {
    const routes = [makeRoute("R1", "1"), makeRoute("R2", "2")];
    const trips = [makeTrip("T1", "R1", ["A", "B"]), makeTrip("T2", "R2", ["C", "D"])];

    const lines = BuildLines.fromRoutesAndTrips(routes, trips);

    expect(lines).toHaveLength(2);
    const lineIds = lines.map((l) => l.id.code).sort();
    expect(lineIds).toEqual(["1", "2"]);
  });

  it("should assign correct sequential stop sequences", () => {
    const routes = [makeRoute("R1", "3")];
    const trips = [makeTrip("T1", "R1", ["A", "B", "C"])];

    const lines = BuildLines.fromRoutesAndTrips(routes, trips);

    const sequences = lines[0]!.stops.map((s) => s.sequence);
    expect(sequences).toEqual([1, 2, 3]);
  });
  it("should merge the routes of both directions into a single line", () => {
    const routes = [makeRoute("R1a", "1"), makeRoute("R1b", "1")];
    const trips = [makeTrip("T1", "R1a", ["A", "B", "C"]), makeTrip("T2", "R1b", ["C", "B", "A"])];

    const lines = BuildLines.fromRoutesAndTrips(routes, trips);

    expect(lines).toHaveLength(1);
    expect(lines[0]!.stops).toHaveLength(3);
  });

  it("should ignore trips that belong to routes of other lines", () => {
    const routes = [makeRoute("R1", "1"), makeRoute("R2", "2")];
    const trips = [makeTrip("T1", "R1", ["A", "B"]), makeTrip("T2", "R2", ["X", "Y", "Z"])];

    const lines = BuildLines.fromRoutesAndTrips(routes, trips);

    const line1 = lines.find((l) => l.id.code === "1")!;
    expect(line1.stops.map((s) => s.stationId.code)).toEqual(["A", "B"]);
  });

  it("should order the reference trip by passing-time sequence, not by array order", () => {
    const routes = [makeRoute("R1", "1")];
    const trip = new Trip(new TripId("T1"), new RouteId("R1"), SCHEDULE, [
      makePt("C", 3),
      makePt("A", 1),
      makePt("B", 2),
    ]);

    const lines = BuildLines.fromRoutesAndTrips(routes, [trip]);

    expect(lines[0]!.stops.map((s) => s.stationId.code)).toEqual(["A", "B", "C"]);
  });

  it("should use the longest trip as the reference sequence", () => {
    const routes = [makeRoute("R1", "1")];
    const trips = [
      makeTrip("T1", "R1", ["B", "C"]),
      makeTrip("T2", "R1", ["A", "B", "C", "D"]),
      makeTrip("T3", "R1", ["B", "C"]),
    ];

    const lines = BuildLines.fromRoutesAndTrips(routes, trips);

    expect(lines[0]!.stops.map((s) => s.stationId.code)).toEqual(["A", "B", "C", "D"]);
  });

  describe("branch stations missing from the reference trip", () => {
    const refTrips = (count: number) =>
      Array.from({ length: count }, (_, i) => makeTrip(`REF${i}`, "R1", ["A", "B", "C", "D", "E"]));
    const twice = (ids: string[]) => [makeTrip("B1", "R1", ids), makeTrip("B2", "R1", ids)];
    const stopsOf = (trips: Trip[]) =>
      BuildLines.fromRoutesAndTrips([makeRoute("R1", "1")], trips)[0]!.stops;
    const stopIdsOf = (trips: Trip[]) => stopsOf(trips).map((s) => s.stationId.code);

    it("should insert the station after its preceding neighbour when both neighbours exist", () => {
      expect(stopIdsOf([...refTrips(3), ...twice(["A", "B", "X", "E"])])).toEqual([
        "A",
        "B",
        "X",
        "C",
        "D",
        "E",
      ]);
    });

    it("should insert the station after its preceding neighbour when it ends the branch trip", () => {
      expect(stopIdsOf([...refTrips(3), ...twice(["A", "B", "X"])])).toEqual([
        "A",
        "B",
        "X",
        "C",
        "D",
        "E",
      ]);
    });

    it("should insert the station before its following neighbour when it starts the branch trip", () => {
      expect(stopIdsOf([...refTrips(3), ...twice(["X", "B", "C"])])).toEqual([
        "A",
        "X",
        "B",
        "C",
        "D",
        "E",
      ]);
    });

    it("should pick the furthest insertion point when trips disagree", () => {
      const branch = [makeTrip("B1", "R1", ["A", "X", "B"]), makeTrip("B2", "R1", ["C", "X", "D"])];

      expect(stopIdsOf([...refTrips(3), ...branch])).toEqual(["A", "B", "C", "X", "D", "E"]);
    });

    it("should prepend a covered station that shares no neighbour with the sequence", () => {
      // Y and Z are below the 15% threshold, so X is left with no anchor station
      const branch = [makeTrip("B1", "R1", ["X", "Y"]), makeTrip("B2", "R1", ["X", "Z"])];

      expect(stopIdsOf([...refTrips(10), ...branch])).toEqual(["X", "A", "B", "C", "D", "E"]);
    });

    it("should keep stop sequences contiguous after inserting a branch station", () => {
      const stops = stopsOf([...refTrips(3), ...twice(["A", "B", "X", "E"])]);

      expect(stops.map((s) => s.sequence)).toEqual([1, 2, 3, 4, 5, 6]);
    });
  });

  describe("transport type", () => {
    it("should let the presentation override the route's transport type", () => {
      const lines = BuildLines.fromRoutesAndTrips(
        [makeRoute("R1", "1"), makeRoute("R4", "4")],
        [makeTrip("T1", "R1", ["A", "B"]), makeTrip("T4", "R4", ["C", "D"])],
        { "4": { color: null, transportType: TransportType.TRAM } },
      );

      expect(lines.find((l) => l.id.code === "1")!.transportType).toBe(TransportType.METRO);
      expect(lines.find((l) => l.id.code === "4")!.transportType).toBe(TransportType.TRAM);
    });

    it("should default to the route transport type", () => {
      const lines = BuildLines.fromRoutesAndTrips(
        [makeRoute("R99", "99")],
        [makeTrip("T1", "R99", ["A", "B"])],
      );

      expect(lines[0]!.transportType).toBe(TransportType.METRO);
    });
  });
});
