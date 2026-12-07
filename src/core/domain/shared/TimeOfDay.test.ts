import { describe, it, expect } from "bun:test";
import { TimeOfDay } from "./TimeOfDay";
import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";

describe("TimeOfDay", () => {
  it("should parse a valid time", () => {
    const time = new TimeOfDay("14:30:00");
    expect(time.hours).toBe(14);
    expect(time.minutes).toBe(30);
    expect(time.seconds).toBe(0);
    expect(time.value).toBe("14:30:00");
  });

  it("should accept midnight", () => {
    const time = new TimeOfDay("0:00:00");
    expect(time.hours).toBe(0);
    expect(time.minutes).toBe(0);
    expect(time.seconds).toBe(0);
  });

  it("should accept GTFS next-day times (>24:00:00)", () => {
    const time = new TimeOfDay("25:30:00");
    expect(time.hours).toBe(25);
    expect(time.minutes).toBe(30);
    expect(time.seconds).toBe(0);
  });

  it("should accept times up to 48 hours (GTFS edge case)", () => {
    expect(() => new TimeOfDay("47:59:59")).not.toThrow();
  });

  it("should reject invalid format", () => {
    expect(() => new TimeOfDay("")).toThrow(InvalidArgumentError);
    expect(() => new TimeOfDay("14:30")).toThrow(InvalidArgumentError);
    expect(() => new TimeOfDay("abc")).toThrow(InvalidArgumentError);
    expect(() => new TimeOfDay("14:30:00:00")).toThrow(InvalidArgumentError);
  });

  it("should reject negative hours", () => {
    expect(() => new TimeOfDay("-1:00:00")).toThrow(InvalidArgumentError);
    expect(() => TimeOfDay.of(-1, 0, 0)).toThrow(InvalidArgumentError);
  });

  it("should reject invalid minutes", () => {
    expect(() => new TimeOfDay("14:60:00")).toThrow(InvalidArgumentError);
  });

  it("should reject invalid seconds", () => {
    expect(() => new TimeOfDay("14:30:60")).toThrow(InvalidArgumentError);
  });

  describe("isAfter", () => {
    it("should return true when time is after", () => {
      const a = new TimeOfDay("14:30:00");
      const b = new TimeOfDay("14:00:00");
      expect(a.isAfter(b)).toBe(true);
    });

    it("should return false when time is before", () => {
      const a = new TimeOfDay("14:00:00");
      const b = new TimeOfDay("14:30:00");
      expect(a.isAfter(b)).toBe(false);
    });

    it("should return false when times are equal", () => {
      const a = new TimeOfDay("14:30:00");
      const b = new TimeOfDay("14:30:00");
      expect(a.isAfter(b)).toBe(false);
    });
  });

  describe("isBefore", () => {
    it("should return true when time is before", () => {
      const a = new TimeOfDay("14:00:00");
      const b = new TimeOfDay("14:30:00");
      expect(a.isBefore(b)).toBe(true);
    });

    it("should return false when time is after", () => {
      const a = new TimeOfDay("14:30:00");
      const b = new TimeOfDay("14:00:00");
      expect(a.isBefore(b)).toBe(false);
    });
  });

  describe("minutesUntilFrom", () => {
    it("should calculate positive minutes", () => {
      const departure = new TimeOfDay("14:30:00");
      const now = new TimeOfDay("14:00:00");
      expect(departure.minutesUntilFrom(now)).toBe(30);
    });

    it("should calculate negative minutes when in the past", () => {
      const departure = new TimeOfDay("14:00:00");
      const now = new TimeOfDay("14:30:00");
      expect(departure.minutesUntilFrom(now)).toBe(-30);
    });

    it("should return zero for same time", () => {
      const time = new TimeOfDay("14:30:00");
      expect(time.minutesUntilFrom(time)).toBe(0);
    });

    it("should floor partial minutes", () => {
      const departure = new TimeOfDay("14:30:45");
      const now = new TimeOfDay("14:30:00");
      expect(departure.minutesUntilFrom(now)).toBe(0); // 45 seconds < 1 minute
    });

    it("should handle GTFS next-day times", () => {
      const departure = new TimeOfDay("25:30:00");
      const now = new TimeOfDay("23:30:00");
      expect(departure.minutesUntilFrom(now)).toBe(120); // 2 hours
    });
  });

  describe("of", () => {
    it("should create a TimeOfDay from numeric components", () => {
      const time = TimeOfDay.of(14, 30, 0);
      expect(time.hours).toBe(14);
      expect(time.minutes).toBe(30);
      expect(time.seconds).toBe(0);
      expect(time.value).toBe("14:30:00");
    });

    it("should create extended-hour times for GTFS crossover (hours >= 24)", () => {
      const time = TimeOfDay.of(24, 12, 0);
      expect(time.hours).toBe(24);
      expect(time.minutes).toBe(12);
      expect(time.value).toBe("24:12:00");
    });
  });

  describe("plusMinutes", () => {
    it("should add minutes", () => {
      expect(new TimeOfDay("14:30:00").plusMinutes(5).value).toBe("14:35:00");
    });

    it("should carry into the next hour", () => {
      expect(new TimeOfDay("14:50:00").plusMinutes(20).value).toBe("15:10:00");
    });

    it("should preserve seconds", () => {
      expect(new TimeOfDay("14:30:45").plusMinutes(3).value).toBe("14:33:45");
    });

    it("should round fractional minutes", () => {
      expect(new TimeOfDay("14:30:00").plusMinutes(2.4).value).toBe("14:32:00");
      expect(new TimeOfDay("14:30:00").plusMinutes(2.6).value).toBe("14:33:00");
    });

    it("should not wrap past 24h", () => {
      expect(new TimeOfDay("23:50:00").plusMinutes(20).value).toBe("24:10:00");
    });

    it("should return an equal time for zero minutes", () => {
      expect(new TimeOfDay("14:30:00").plusMinutes(0).equals(new TimeOfDay("14:30:00"))).toBe(true);
    });

    it("should clamp at midnight when result is negative", () => {
      expect(new TimeOfDay("00:05:00").plusMinutes(-10).value).toBe("00:00:00");
    });
  });

  describe("equals", () => {
    it("should be equal when values match", () => {
      const a = new TimeOfDay("14:30:00");
      const b = new TimeOfDay("14:30:00");
      expect(a.equals(b)).toBe(true);
    });

    it("should not be equal when values differ", () => {
      const a = new TimeOfDay("14:30:00");
      const b = new TimeOfDay("14:31:00");
      expect(a.equals(b)).toBe(false);
    });
  });

  describe("toString", () => {
    it("should return the HH:MM:SS value", () => {
      expect(new TimeOfDay("25:30:00").toString()).toBe("25:30:00");
    });

    it("should return the normalised value for a time built with of()", () => {
      expect(TimeOfDay.of(7, 5, 9).toString()).toBe("07:05:09");
    });
  });
});
