import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase } from "tests/helpers/db";
import { TimetableFixture } from "tests/helpers/TimetableFixture";
import { METRO } from "tests/helpers/network";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { StationId } from "@/core/domain/station/StationId";
import { ServiceDate } from "@/core/domain/time/ServiceDate";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";
import { Schedule } from "@/core/domain/timetable/Schedule";
import { ScheduleId } from "@/core/domain/timetable/ScheduleId";
import { ScheduleException } from "@/core/domain/timetable/ScheduleException";
import { Weekdays } from "@/core/domain/timetable/Weekdays";
import { DateRange } from "@/core/domain/timetable/DateRange";
import { SCHEDULE_ACTIVITY_CASES } from "@/core/domain/timetable/ScheduleActivityCases";

const MONDAY = new ServiceDate("2024-06-03");
const MON_FRI = new Weekdays(true, true, true, true, true, false, false);
const A = StationId.of(METRO, "A");
const B = StationId.of(METRO, "B");
const at = (hhmm: string) => new TimeOfDay(`${hhmm}:00`);

describe("TimetableQueryDrizzle", () => {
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

  const weekdaySchedule = (id: string, exceptions: ScheduleException[] = []) =>
    new Schedule(new ScheduleId(id), MON_FRI, new DateRange("2024-01-01", "2024-12-31"), exceptions);

  function base(network = METRO) {
    return new TimetableFixture(network)
      .station("A", "Colón")
      .station("B", "Xàtiva")
      .station("C", "Alameda")
      .line("1", ["A", "B", "C"])
      .line("2", ["A", "B"])
      .route("R1", "1")
      .route("R2", "2")
      .schedule(weekdaySchedule("WD"));
  }

  describe("runsFrom", () => {
    it("should return every line and direction leaving the station inside the window", async () => {
      await base()
        .trip("T1", "R1", "WD", "Alameda", [["A", "08:00"], ["B", "08:07"], ["C", "08:12"]])
        .trip("T2", "R2", "WD", "Colón", [["B", "08:10"], ["A", "08:16"]])
        .trip("T3", "R1", "WD", "Alameda", [["A", "09:30"], ["B", "09:37"]])
        .seed(container.timetableStore);

      const runs = await container.timetableQuery.runsFrom(B, MONDAY, at("08:00"), at("09:00"));

      expect(runs.map((r) => [r.departsAt.value, r.routeLineId?.value, r.headsign])).toEqual([
        ["08:07:00", "metrovalencia:1", "Alameda"],
        ["08:10:00", "metrovalencia:2", "Colón"],
      ]);
    });

    it("should skip trips that end at the station", async () => {
      await base()
        .trip("T1", "R2", "WD", "Xàtiva", [["A", "08:00"], ["B", "08:06"]])
        .seed(container.timetableStore);

      expect(await container.timetableQuery.runsFrom(B, MONDAY, at("07:00"), at("09:00"))).toEqual(
        [],
      );
    });
  });

  describe("runsBetween", () => {
    it("should return runs after the given time, ordered by departure, with line and headsign", async () => {
      await base()
        .trip("T3", "R2", "WD", "Xàtiva", [["A", "09:00"], ["B", "09:06"]])
        .trip("T1", "R1", "WD", "Alameda", [["A", "08:00"], ["B", "08:07"], ["C", "08:12"]])
        .trip("T2", "R1", "WD", "Alameda", [["A", "08:30"], ["B", "08:37"]])
        .seed(container.timetableStore);

      const runs = await container.timetableQuery.runsBetween(A, B, MONDAY, at("07:00"));

      expect(
        runs.map((r) => [r.departsAt.value, r.arrivesAt.value, r.routeLineId?.value, r.headsign]),
      ).toEqual([
        ["08:00:00", "08:07:00", "metrovalencia:1", "Alameda"],
        ["08:30:00", "08:37:00", "metrovalencia:1", "Alameda"],
        ["09:00:00", "09:06:00", "metrovalencia:2", "Xàtiva"],
      ]);
    });

    it("should exclude a departure at exactly the given time", async () => {
      await base()
        .trip("T1", "R1", "WD", "x", [["A", "08:00"], ["B", "08:07"]])
        .seed(container.timetableStore);

      expect(await container.timetableQuery.runsBetween(A, B, MONDAY, at("08:00"))).toEqual([]);
    });

    it("should only return trips that reach the destination after the origin", async () => {
      await base()
        .trip("TF", "R1", "WD", "forward", [["A", "08:00"], ["B", "08:07"]])
        .trip("TR", "R1", "WD", "reverse", [["B", "08:10"], ["A", "08:17"]])
        .trip("TS", "R1", "WD", "short", [["A", "08:20"], ["C", "08:30"]])
        .seed(container.timetableStore);

      const runs = await container.timetableQuery.runsBetween(A, B, MONDAY, at("07:00"));

      expect(runs.map((r) => r.headsign)).toEqual(["forward"]);
    });

    it("should handle next-day times past 24:00", async () => {
      await base()
        .trip("TL", "R1", "WD", "late", [["A", "24:10"], ["B", "24:17"]])
        .seed(container.timetableStore);

      const runs = await container.timetableQuery.runsBetween(A, B, MONDAY, at("23:00"));

      expect(runs.map((r) => r.departsAt.value)).toEqual(["24:10:00"]);
    });

    it("should skip trips whose schedule is not active that day", async () => {
      await base()
        .schedule(
          new Schedule(
            new ScheduleId("WE"),
            new Weekdays(false, false, false, false, false, true, true),
            new DateRange("2024-01-01", "2024-12-31"),
            [],
          ),
        )
        .trip("TW", "R1", "WE", "weekend", [["A", "08:00"], ["B", "08:07"]])
        .seed(container.timetableStore);

      expect(await container.timetableQuery.runsBetween(A, B, MONDAY, at("07:00"))).toEqual([]);
    });

    it("should never mix networks that reuse the same station codes", async () => {
      const other = new NetworkId("othercity");
      await base()
        .trip("T1", "R1", "WD", "metro", [["A", "08:00"], ["B", "08:07"]])
        .seed(container.timetableStore);
      await base(other)
        .trip("T1", "R1", "WD", "other", [["A", "08:05"], ["B", "08:09"]])
        .seed(container.timetableStore);

      const metro = await container.timetableQuery.runsBetween(A, B, MONDAY, at("07:00"));
      const foreign = await container.timetableQuery.runsBetween(
        StationId.of(other, "A"),
        StationId.of(other, "B"),
        MONDAY,
        at("07:00"),
      );

      expect(metro.map((r) => r.headsign)).toEqual(["metro"]);
      expect(foreign.map((r) => r.headsign)).toEqual(["other"]);
      expect(foreign[0]!.routeLineId!.value).toBe("othercity:1");
    });

    describe("with every code shared by two networks", () => {
      const TRAM = new NetworkId("tramcity");
      const SATURDAY = new ServiceDate("2024-06-08");
      const weekend = new Schedule(
        new ScheduleId("WD"),
        new Weekdays(false, false, false, false, false, true, true),
        new DateRange("2024-01-01", "2024-12-31"),
        [],
      );

      // Same station, line, route, schedule and trip codes; only names, times and calendar differ.
      async function seedBoth() {
        await base()
          .trip("T1", "R1", "WD", "metro", [["A", "08:00"], ["B", "08:07"]])
          .seed(container.timetableStore);
        await new TimetableFixture(TRAM)
          .station("A", "Plaza")
          .station("B", "Puerto")
          .line("1", ["A", "B"])
          .route("R1", "1")
          .schedule(weekend)
          .trip("T1", "R1", "WD", "tram", [["A", "09:00"], ["B", "09:20"]])
          .seed(container.timetableStore);
      }

      it("should evaluate each network's runs against its own schedule", async () => {
        await seedBoth();
        const tramA = StationId.of(TRAM, "A");
        const tramB = StationId.of(TRAM, "B");
        const { timetableQuery: query } = container;

        const monday = {
          metro: await query.runsBetween(A, B, MONDAY, at("00:00")),
          tram: await query.runsBetween(tramA, tramB, MONDAY, at("00:00")),
        };
        const saturday = {
          metro: await query.runsBetween(A, B, SATURDAY, at("00:00")),
          tram: await query.runsBetween(tramA, tramB, SATURDAY, at("00:00")),
        };

        expect(monday.metro.map((r) => [r.headsign, r.arrivesAt.value])).toEqual([
          ["metro", "08:07:00"],
        ]);
        expect(monday.tram).toEqual([]);
        expect(saturday.metro).toEqual([]);
        expect(saturday.tram.map((r) => [r.headsign, r.arrivesAt.value])).toEqual([
          ["tram", "09:20:00"],
        ]);
        expect(saturday.tram[0]!.routeLineId!.value).toBe("tramcity:1");
      });

      it("should apply a schedule exception only to its own network", async () => {
        const closedOnMonday = new Schedule(
          new ScheduleId("WD"),
          MON_FRI,
          new DateRange("2024-01-01", "2024-12-31"),
          [new ScheduleException("2024-06-03", false)],
        );
        await base()
          .trip("T1", "R1", "WD", "metro", [["A", "08:00"], ["B", "08:07"]])
          .seed(container.timetableStore);
        await new TimetableFixture(TRAM)
          .station("A", "Plaza")
          .station("B", "Puerto")
          .line("1", ["A", "B"])
          .route("R1", "1")
          .schedule(closedOnMonday)
          .trip("T1", "R1", "WD", "tram", [["A", "08:00"], ["B", "08:07"]])
          .seed(container.timetableStore);

        const metro = await container.timetableQuery.runsBetween(A, B, MONDAY, at("07:00"));
        const tram = await container.timetableQuery.runsBetween(
          StationId.of(TRAM, "A"),
          StationId.of(TRAM, "B"),
          MONDAY,
          at("07:00"),
        );

        expect(metro.map((r) => r.headsign)).toEqual(["metro"]);
        expect(tram).toEqual([]);
      });

      it("should report service per network", async () => {
        await seedBoth();

        expect(await container.timetableQuery.hasServiceOn(METRO, MONDAY)).toBe(true);
        expect(await container.timetableQuery.hasServiceOn(TRAM, MONDAY)).toBe(false);
        expect(await container.timetableQuery.hasServiceOn(TRAM, SATURDAY)).toBe(true);
        expect(await container.timetableQuery.hasServiceOn(METRO, SATURDAY)).toBe(false);
      });
    });

    it("should return nothing when origin and destination belong to different networks", async () => {
      await base()
        .trip("T1", "R1", "WD", "x", [["A", "08:00"], ["B", "08:07"]])
        .seed(container.timetableStore);

      const foreign = StationId.of(new NetworkId("othercity"), "B");

      expect(await container.timetableQuery.runsBetween(A, foreign, MONDAY, at("07:00"))).toEqual([]);
    });
  });

  describe("hasServiceOn", () => {
    it("should report service on an active day and none on an inactive one", async () => {
      await base().seed(container.timetableStore);

      expect(await container.timetableQuery.hasServiceOn(METRO, MONDAY)).toBe(true);
      expect(await container.timetableQuery.hasServiceOn(METRO, new ServiceDate("2024-06-02"))).toBe(
        false,
      );
    });

    it("should be scoped to the network", async () => {
      await base().seed(container.timetableStore);

      expect(await container.timetableQuery.hasServiceOn(new NetworkId("othercity"), MONDAY)).toBe(
        false,
      );
    });
  });

  describe("service activity matches Schedule.isActiveOn", () => {
    for (const { name, schedule, date, expected } of SCHEDULE_ACTIVITY_CASES) {
      it(`should agree with the domain: ${name}`, async () => {
        await new TimetableFixture(METRO)
          .station("A", "Colón")
          .station("B", "Xàtiva")
          .line("1", ["A", "B"])
          .route("R1", "1")
          .schedule(schedule)
          .trip("T1", "R1", schedule.id.value, "x", [["A", "08:00"], ["B", "08:07"]])
          .seed(container.timetableStore);
        const day = new ServiceDate(date);

        const runs = await container.timetableQuery.runsBetween(A, B, day, at("07:00"));
        const hasService = await container.timetableQuery.hasServiceOn(METRO, day);

        expect(schedule.isActiveOn(day)).toBe(expected);
        expect(runs.length > 0).toBe(expected);
        expect(hasService).toBe(expected);
      });
    }
  });
});
