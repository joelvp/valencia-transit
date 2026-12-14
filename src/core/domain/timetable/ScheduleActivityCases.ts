import { DateRange } from "./DateRange";
import { Schedule } from "./Schedule";
import { ScheduleException } from "./ScheduleException";
import { ScheduleId } from "./ScheduleId";
import { Weekdays } from "./Weekdays";

export interface ScheduleActivityCase {
  name: string;
  schedule: Schedule;
  date: string;
  expected: boolean;
}

const MON_FRI = new Weekdays(true, true, true, true, true, false, false);
const NO_DAYS = new Weekdays(false, false, false, false, false, false, false);
const YEAR_2026 = new DateRange("2026-01-01", "2026-12-31");

const schedule = (weekdays: Weekdays, range: DateRange, exceptions: ScheduleException[] = []) =>
  new Schedule(new ScheduleId("S"), weekdays, range, exceptions);

/** Test support: the same table checks `Schedule.isActiveOn` and every SQL implementation of it. 2026-03-09 is a Monday. */
export const SCHEDULE_ACTIVITY_CASES: ScheduleActivityCase[] = [
  {
    name: "weekday flag set, inside range",
    schedule: schedule(MON_FRI, YEAR_2026),
    date: "2026-03-09",
    expected: true,
  },
  {
    name: "weekday flag unset, inside range",
    schedule: schedule(MON_FRI, YEAR_2026),
    date: "2026-03-08",
    expected: false,
  },
  {
    name: "range start is inclusive",
    schedule: schedule(MON_FRI, new DateRange("2026-03-09", "2026-03-20")),
    date: "2026-03-09",
    expected: true,
  },
  {
    name: "range end is inclusive",
    schedule: schedule(MON_FRI, new DateRange("2026-03-02", "2026-03-09")),
    date: "2026-03-09",
    expected: true,
  },
  {
    name: "day before range",
    schedule: schedule(MON_FRI, new DateRange("2026-03-10", "2026-03-20")),
    date: "2026-03-09",
    expected: false,
  },
  {
    name: "day after range",
    schedule: schedule(MON_FRI, new DateRange("2026-03-02", "2026-03-08")),
    date: "2026-03-09",
    expected: false,
  },
  {
    name: "added exception on a day the weekday flag excludes",
    schedule: schedule(MON_FRI, YEAR_2026, [new ScheduleException("2026-03-08", true)]),
    date: "2026-03-08",
    expected: true,
  },
  {
    name: "added exception outside the range",
    schedule: schedule(MON_FRI, new DateRange("2026-03-02", "2026-03-06"), [
      new ScheduleException("2026-03-09", true),
    ]),
    date: "2026-03-09",
    expected: true,
  },
  {
    name: "removed exception on a weekday",
    schedule: schedule(MON_FRI, YEAR_2026, [new ScheduleException("2026-03-09", false)]),
    date: "2026-03-09",
    expected: false,
  },
  {
    name: "exception for another date is ignored",
    schedule: schedule(MON_FRI, YEAR_2026, [new ScheduleException("2026-03-10", false)]),
    date: "2026-03-09",
    expected: true,
  },
  {
    name: "exception-only schedule, listed date",
    schedule: schedule(NO_DAYS, YEAR_2026, [new ScheduleException("2026-03-09", true)]),
    date: "2026-03-09",
    expected: true,
  },
  {
    name: "exception-only schedule, unlisted date",
    schedule: schedule(NO_DAYS, YEAR_2026, [new ScheduleException("2026-03-09", true)]),
    date: "2026-03-10",
    expected: false,
  },
  {
    name: "exception-only schedule with a removal",
    schedule: schedule(NO_DAYS, YEAR_2026, [new ScheduleException("2026-03-09", false)]),
    date: "2026-03-09",
    expected: false,
  },
];
