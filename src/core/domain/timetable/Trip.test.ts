import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { Trip } from "./Trip";
import { TripId } from "./TripId";
import { RouteId } from "@/core/domain/timetable/RouteId";
import { ScheduleId } from "@/core/domain/timetable/ScheduleId";
import { PassingTime } from "./PassingTime";
import { StationId } from "@/core/domain/station/StationId";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";

function createTrip(
  passingTimes?: { stationId: string; arrival: string; departure: string; seq: number }[],
): Trip {
  const times = (
    passingTimes ?? [
      { stationId: "A", arrival: "08:00:00", departure: "08:01:00", seq: 1 },
      { stationId: "B", arrival: "08:05:00", departure: "08:06:00", seq: 2 },
      { stationId: "C", arrival: "08:10:00", departure: "08:11:00", seq: 3 },
    ]
  ).map(
    (pt) =>
      new PassingTime(
        StationId.of(TEST_NETWORK, pt.stationId),
        new TimeOfDay(pt.arrival),
        new TimeOfDay(pt.departure),
        pt.seq,
      ),
  );

  return new Trip(new TripId("T1"), new RouteId("R1"), new ScheduleId("SCH1"), times);
}

describe("Trip", () => {
  const trip = createTrip();

  describe("getDepartureTimeAt", () => {
    it("should return the departure time at a station the trip passes through", () => {
      const time = trip.getDepartureTimeAt(StationId.of(TEST_NETWORK, "B"));

      expect(time).toBeDefined();
      expect(time!.value).toBe("08:06:00");
    });

    it("should return undefined for a station the trip does not pass through", () => {
      expect(trip.getDepartureTimeAt(StationId.of(TEST_NETWORK, "X"))).toBeUndefined();
    });
  });

  describe("passesThrough", () => {
    it("should return true for a station on the trip", () => {
      expect(trip.passesThrough(StationId.of(TEST_NETWORK, "B"))).toBe(true);
    });

    it("should return false for a station not on the trip", () => {
      expect(trip.passesThrough(StationId.of(TEST_NETWORK, "X"))).toBe(false);
    });
  });

  describe("stopsInOrder", () => {
    it("should return true when origin comes before destination", () => {
      expect(
        trip.stopsInOrder(StationId.of(TEST_NETWORK, "A"), StationId.of(TEST_NETWORK, "C")),
      ).toBe(true);
    });

    it("should return false when origin comes after destination", () => {
      expect(
        trip.stopsInOrder(StationId.of(TEST_NETWORK, "C"), StationId.of(TEST_NETWORK, "A")),
      ).toBe(false);
    });

    it("should return false when origin equals destination", () => {
      expect(
        trip.stopsInOrder(StationId.of(TEST_NETWORK, "A"), StationId.of(TEST_NETWORK, "A")),
      ).toBe(false);
    });

    it("should return false when origin is not on the trip", () => {
      expect(
        trip.stopsInOrder(StationId.of(TEST_NETWORK, "X"), StationId.of(TEST_NETWORK, "C")),
      ).toBe(false);
    });

    it("should return false when destination is not on the trip", () => {
      expect(
        trip.stopsInOrder(StationId.of(TEST_NETWORK, "A"), StationId.of(TEST_NETWORK, "X")),
      ).toBe(false);
    });
  });

  describe("firstStop", () => {
    it("should return the stop with the lowest sequence", () => {
      expect(trip.firstStop()!.stationId.code).toBe("A");
    });

    it("should return undefined for a trip with no passing times", () => {
      const empty = new Trip(new TripId("T9"), new RouteId("R1"), new ScheduleId("SCH1"), []);
      expect(empty.firstStop()).toBeUndefined();
    });
  });

  describe("isTruncatedCopyOf", () => {
    function run(id: string, stops: [station: string, time: string][], scheduleId = "SCH1"): Trip {
      const times = stops.map(
        ([station, time], index) =>
          new PassingTime(
            StationId.of(TEST_NETWORK, station),
            new TimeOfDay(time),
            new TimeOfDay(time),
            index + 1,
          ),
      );
      return new Trip(new TripId(id), new RouteId("R1"), new ScheduleId(scheduleId), times);
    }

    const short = run("SHORT", [
      ["A", "22:00:00"],
      ["B", "22:10:00"],
    ]);
    const long = run("LONG", [
      ["A", "22:00:00"],
      ["B", "22:10:00"],
      ["C", "22:20:00"],
    ]);

    it("should be true when the shared stops and times match", () => {
      expect(short.isTruncatedCopyOf(long)).toBe(true);
    });

    it("should be false for the longer trip against the shorter one", () => {
      expect(long.isTruncatedCopyOf(short)).toBe(false);
    });

    it("should be false when a shared stop has a different time", () => {
      const shifted = run("SHIFTED", [
        ["A", "22:00:00"],
        ["B", "22:11:00"],
        ["C", "22:20:00"],
      ]);

      expect(short.isTruncatedCopyOf(shifted)).toBe(false);
    });

    it("should be false when they run on different service days", () => {
      const otherDay = run(
        "OTHER_DAY",
        [
          ["A", "22:00:00"],
          ["B", "22:10:00"],
          ["C", "22:20:00"],
        ],
        "SCH2",
      );

      expect(short.isTruncatedCopyOf(otherDay)).toBe(false);
    });

    it("should be false when they start at different stations", () => {
      const fromZ = run("FROM_Z", [
        ["Z", "21:50:00"],
        ["A", "22:00:00"],
        ["B", "22:10:00"],
      ]);

      expect(short.isTruncatedCopyOf(fromZ)).toBe(false);
    });
  });

  describe("equals", () => {
    it("should be equal to another trip with the same id", () => {
      const other = new Trip(new TripId("T1"), new RouteId("R2"), new ScheduleId("SCH2"), []);
      expect(trip.equals(other)).toBe(true);
    });

    it("should not be equal to a trip with a different id", () => {
      const other = createTrip();
      const different = new Trip(
        new TripId("T2"),
        other.routeId,
        other.scheduleId,
        other.passingTimes,
      );
      expect(trip.equals(different)).toBe(false);
    });
  });
});
