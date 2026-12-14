import { describe, it, expect } from "bun:test";
import { DepartureBoard } from "./DepartureBoard";
import { Departure } from "./Departure";
import { LineRef } from "./LineRef";
import { ScheduledRun } from "./ScheduledRun";
import { LineId } from "@/core/domain/line/LineId";
import { LineColor } from "@/core/domain/line/LineColor";
import { LiveArrival } from "@/core/domain/shared/LiveArrival";
import { TimeOfDay } from "@/core/domain/shared/TimeOfDay";
import { StationId } from "@/core/domain/station/StationId";
import { Trip } from "@/core/domain/trip/Trip";
import { TripId } from "@/core/domain/trip/TripId";
import { RouteId } from "@/core/domain/route/RouteId";
import { ScheduleId } from "@/core/domain/schedule/ScheduleId";
import { PassingTime } from "@/core/domain/trip/PassingTime";

const O = new StationId("O");
const D = new StationId("D");
const L1 = new LineRef(new LineId("1"), new LineColor("FF0000"));
const L2 = new LineRef(new LineId("2"));
const tod = (hhmm: string) => new TimeOfDay(`${hhmm}:00`);
const NOW = tod("10:00");

function run(
  depart: string,
  opts: { line?: LineRef | null; headsign?: string | null; duration?: number } = {},
) {
  const { line = L1, headsign = "Xàtiva", duration = 7 } = opts;
  const [h, m] = depart.split(":").map(Number);
  const total = h! * 60 + m! + duration;
  const arrive = `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  const trip = new Trip(
    new TripId(`T${depart}`),
    new RouteId("R"),
    new ScheduleId("S"),
    [
      new PassingTime(O, tod(depart), tod(depart), 1),
      new PassingTime(D, tod(arrive), tod(arrive), 2),
    ],
    headsign,
  );
  return ScheduledRun.fromTrip(trip, O, D, line)!;
}

const live = (minutes: number, headsign: string | null = "Xàtiva", line = "1") =>
  new LiveArrival(new LineId(line), headsign, minutes);

const board = new DepartureBoard();
const input = (over: Partial<Parameters<DepartureBoard["build"]>[0]> = {}) => ({
  today: [],
  crossover: [],
  live: [],
  servingLines: [L1],
  now: NOW,
  ...over,
});
const times = (ds: Departure[]) => ds.map((d) => d.departureTime.value.slice(0, 5));

describe("DepartureBoard.build", () => {
  it("should order scheduled runs by minutes remaining and cap at 5", () => {
    const today = ["10:50", "10:10", "10:40", "10:20", "10:30", "10:05"].map((t) => run(t));
    const result = board.build(input({ today }));
    expect(times(result)).toEqual(["10:05", "10:10", "10:20", "10:30", "10:40"]);
    expect(result[0]).toMatchObject({
      minutesRemaining: 5,
      durationMinutes: 7,
      source: "scheduled",
    });
  });

  it("should honour a custom maxDepartures", () => {
    const result = new DepartureBoard({ maxDepartures: 2 }).build(
      input({ today: ["10:10", "10:20", "10:30"].map((t) => run(t)) }),
    );
    expect(result).toHaveLength(2);
  });

  it("should keep the line and headsign of the run", () => {
    const [d] = board.build(input({ today: [run("10:10", { line: null, headsign: null })] }));
    expect(d!.line).toBeNull();
    expect(d!.headsign).toBeNull();
  });

  it("should measure crossover runs against now plus 24 hours", () => {
    const result = board.build(
      input({ now: tod("00:05"), crossover: [run("24:10"), run("24:40")], today: [run("00:20")] }),
    );
    expect(result.map((d) => [d.departureTime.value.slice(0, 5), d.minutesRemaining])).toEqual([
      ["24:10", 5],
      ["00:20", 15],
      ["24:40", 35],
    ]);
  });

  it("should use only today's runs when there is no crossover", () => {
    expect(times(board.build(input({ today: [run("10:10")] })))).toEqual(["10:10"]);
  });

  describe("with live arrivals", () => {
    const today = ["10:03", "10:08", "10:13", "10:18", "10:23", "10:28"].map((t) => run(t));

    it("should return only live departures when live fills the board", () => {
      const result = board.build(input({ today, live: [2, 5, 8, 11, 14].map((m) => live(m)) }));
      expect(result.map((d) => d.source)).toEqual(Array(5).fill("live"));
      expect(result.map((d) => d.minutesRemaining)).toEqual([2, 5, 8, 11, 14]);
      expect(result[0]).toMatchObject({ durationMinutes: null, headsign: "Xàtiva" });
      expect(result[0]!.line).toBe(L1);
    });

    it("should top up with scheduled departures sorted by time", () => {
      const result = board.build(input({ today, live: [live(2), live(10)] }));
      expect(result.map((d) => d.source)).toEqual([
        "live",
        "live",
        "scheduled",
        "scheduled",
        "scheduled",
      ]);
      expect(times(result)).toEqual(["10:02", "10:10", "10:13", "10:18", "10:23"]);
    });

    it("should suppress a static departure 10 minutes before a delayed live one", () => {
      const result = board.build(input({ today: [run("10:10"), run("10:40")], live: [live(20)] }));
      expect(times(result)).toEqual(["10:20", "10:40"]);
    });

    it("should prune only the closest static duplicate per live arrival", () => {
      const result = board.build(input({ today: [run("10:15"), run("10:18")], live: [live(20)] }));
      expect(times(result)).toEqual(["10:15", "10:20"]);
    });

    it("should keep static departures 35 minutes before and 6 minutes after a live one", () => {
      const result = board.build(input({ today: [run("10:05"), run("10:46")], live: [live(40)] }));
      expect(times(result)).toEqual(["10:05", "10:40", "10:46"]);
    });

    it("should not prune static departures of another line or headsign", () => {
      const result = board.build(
        input({
          servingLines: [L1, L2],
          today: [run("10:10", { line: L2 }), run("10:12", { headsign: "Other" }), run("10:15")],
          live: [live(20)],
        }),
      );
      expect(times(result)).toEqual(["10:10", "10:12", "10:20"]);
    });

    it("should ignore a live arrival on a line that does not serve both stations", () => {
      const result = board.build(input({ today: [run("10:10")], live: [live(2, "Xàtiva", "2")] }));
      expect(result.map((d) => d.source)).toEqual(["scheduled"]);
    });

    it("should ignore a live arrival with a headsign no scheduled run has", () => {
      const result = board.build(input({ today: [run("10:10")], live: [live(2, "Rafelbunyol")] }));
      expect(result.map((d) => d.source)).toEqual(["scheduled"]);
    });

    it("should accept any headsign when no scheduled run has one", () => {
      const result = board.build(
        input({ today: [run("10:10", { headsign: null })], live: [live(2, "Rafelbunyol")] }),
      );
      expect(result.map((d) => d.source)).toEqual(["live", "scheduled"]);
    });

    it("should resolve the live line colour from the serving lines", () => {
      const [d] = board.build(input({ today: [run("10:10")], live: [live(2)] }));
      expect(d!.line?.color?.value).toBe("FF0000");
    });
  });
});

describe("DepartureBoard.firstOf", () => {
  it("should return the earliest run measured from midnight", () => {
    const d = board.firstOf([run("07:00"), run("06:00"), run("08:00")])!;
    expect(d.departureTime.value).toBe("06:00:00");
    expect(d.minutesRemaining).toBe(360);
    expect(d.line).toBe(L1);
    expect(d.durationMinutes).toBe(7);
    expect(d.source).toBe("scheduled");
  });

  it("should return null without runs", () => {
    expect(board.firstOf([])).toBeNull();
  });
});

describe("DepartureBoard.sourceOf", () => {
  const dep = (source: "live" | "scheduled") => new Departure(NOW, L1, null, NOW, null, source);

  it("should be scheduled without live departures", () => {
    expect(DepartureBoard.sourceOf([dep("scheduled")])).toBe("scheduled");
    expect(DepartureBoard.sourceOf([])).toBe("scheduled");
  });

  it("should be live when every departure is live", () => {
    expect(DepartureBoard.sourceOf([dep("live"), dep("live")])).toBe("live");
  });

  it("should be mixed otherwise", () => {
    expect(DepartureBoard.sourceOf([dep("live"), dep("scheduled")])).toBe("mixed");
  });
});

describe("DepartureBoard.whenEmpty", () => {
  const first = new Departure(NOW, L1, null, NOW);

  it("should be no_more_today when there is a first departure tomorrow", () => {
    expect(
      DepartureBoard.whenEmpty({
        servesBothStations: false,
        firstTomorrow: first,
        serviceTomorrow: true,
      }),
    ).toBe("no_more_today");
  });

  it("should be not_connected when no line serves both stations", () => {
    expect(
      DepartureBoard.whenEmpty({
        servesBothStations: false,
        firstTomorrow: null,
        serviceTomorrow: true,
      }),
    ).toBe("not_connected");
  });

  it("should be no_service when tomorrow has service but nothing runs between the stations", () => {
    expect(
      DepartureBoard.whenEmpty({
        servesBothStations: true,
        firstTomorrow: null,
        serviceTomorrow: true,
      }),
    ).toBe("no_service");
  });

  it("should be no_more_today when there is no service tomorrow", () => {
    expect(
      DepartureBoard.whenEmpty({
        servesBothStations: true,
        firstTomorrow: null,
        serviceTomorrow: false,
      }),
    ).toBe("no_more_today");
  });
});
