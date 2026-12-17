import { describe, it, expect } from "bun:test";
import { ServicePeriod } from "./ServicePeriod";
import { Schedule } from "./Schedule";
import { ScheduleId } from "./ScheduleId";
import { Weekdays } from "./Weekdays";
import { DateRange } from "./DateRange";
import { ScheduleException } from "./ScheduleException";
import { ServiceDate } from "@/core/domain/time/ServiceDate";
import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";

const everyDay = new Weekdays(true, true, true, true, true, true, true);
const noDay = new Weekdays(false, false, false, false, false, false, false);
const weekdaysOnly = new Weekdays(true, true, true, true, true, false, false);
const schedule = (
  id: string,
  weekdays: Weekdays,
  from: string,
  to: string,
  exceptions: ScheduleException[] = [],
) => new Schedule(new ScheduleId(id), weekdays, new DateRange(from, to), exceptions);
const date = (value: string) => new ServiceDate(value);

describe("ServicePeriod", () => {
  describe("of", () => {
    it("should span the earliest start and the latest end", () => {
      const period = ServicePeriod.of([
        schedule("A", everyDay, "2026-12-13", "2027-03-31"),
        schedule("B", everyDay, "2027-01-01", "2027-06-30"),
      ]);

      expect(period?.from.value).toBe("2026-12-13");
      expect(period?.to.value).toBe("2027-06-30");
    });

    it("should extend to dates added by exceptions", () => {
      const period = ServicePeriod.of([
        schedule("A", noDay, "2026-12-01", "2026-12-31", [
          new ScheduleException("2026-12-25", true),
        ]),
      ]);

      expect(period?.from.value).toBe("2026-12-25");
      expect(period?.to.value).toBe("2026-12-25");
    });

    it("should trim days the calendar covers but no schedule runs on", () => {
      // 2027-06-26 and 27 are a weekend
      const period = ServicePeriod.of([schedule("A", weekdaysOnly, "2026-12-12", "2027-06-27")]);

      expect(period?.from.value).toBe("2026-12-14");
      expect(period?.to.value).toBe("2027-06-25");
    });

    it("should be null when nothing ever runs", () => {
      expect(ServicePeriod.of([])).toBeNull();
      expect(ServicePeriod.of([schedule("A", noDay, "2026-12-01", "2026-12-31")])).toBeNull();
    });
  });

  it("should tell whether a day falls inside the period", () => {
    const period = new ServicePeriod(date("2026-12-13"), date("2027-06-30"));

    expect(period.covers(date("2026-12-13"))).toBe(true);
    expect(period.covers(date("2027-06-30"))).toBe(true);
    expect(period.covers(date("2026-12-12"))).toBe(false);
    expect(period.covers(date("2027-07-01"))).toBe(false);
  });

  it("should count the service days left after today", () => {
    const period = new ServicePeriod(date("2026-12-13"), date("2026-12-31"));

    expect(period.daysLeftAfter(date("2026-12-17"))).toBe(14);
    expect(period.daysLeftAfter(date("2026-12-31"))).toBe(0);
    expect(period.daysLeftAfter(date("2027-01-02"))).toBe(-2);
  });

  it("should reject a period that ends before it starts", () => {
    expect(() => new ServicePeriod(date("2026-12-31"), date("2026-12-01"))).toThrow(
      InvalidArgumentError,
    );
  });
});
