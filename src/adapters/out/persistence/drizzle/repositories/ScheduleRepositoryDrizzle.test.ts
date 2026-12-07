import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase, clearTables } from "tests/helpers/db";
import { ScheduleRepositoryDrizzle } from "./ScheduleRepositoryDrizzle";
import { ScheduleId } from "@/core/domain/schedule/ScheduleId";
import { Schedule } from "@/core/domain/schedule/Schedule";
import { Weekdays } from "@/core/domain/schedule/Weekdays";
import { DateRange } from "@/core/domain/schedule/DateRange";
import { ScheduleException } from "@/core/domain/schedule/ScheduleException";
import { schedules, scheduleExceptions } from "@/adapters/out/persistence/drizzle/schema";
import { ScheduleMother } from "@/adapters/out/persistence/drizzle/repositories/mothers/ScheduleMother";
import { ServiceDate } from "@/core/domain/shared/ServiceDate";

const FEED_ID = "metrovalencia";

// SC1: active Mon–Fri within 2025, no exceptions
// SC2: active only on weekends within 2025
describe("ScheduleRepositoryDrizzle", () => {
  let container: Container;
  let repo: ScheduleRepositoryDrizzle;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearTables(container.db, "schedule_exceptions", "schedules");
    repo = new ScheduleRepositoryDrizzle(container.db);
    await container.db.insert(schedules).values([ScheduleMother.row(), ScheduleMother.weekendRow()]);
    await container.db.insert(scheduleExceptions).values([
      { scheduleId: "SC1", feedId: FEED_ID, date: "2025-03-03", isActive: true },
      { scheduleId: "SC1", feedId: FEED_ID, date: "2025-03-10", isActive: false },
    ]);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  it("should return schedule with exceptions when found by id", async () => {
    const result = await repo.findById(new ScheduleId("SC1"));

    expect(result).not.toBeNull();
    expect(result!.id.value).toBe("SC1");
    expect(result!.exceptions.length).toBe(2);
  });

  it("should return null when schedule id does not exist", async () => {
    const result = await repo.findById(new ScheduleId("NONE"));

    expect(result).toBeNull();
  });

  it("should return schedules active on a weekday (Monday 2025-03-03)", async () => {
    // 2025-03-03 is a Monday — SC1 (Mon–Fri) should match, SC2 (Sat–Sun) should not
    const monday = new ServiceDate("2025-03-03");
    const result = await repo.findActiveOn(monday);

    expect(result.length).toBe(1);
    expect(result[0]!.id.value).toBe("SC1");
  });

  it("should exclude schedule removed by exception on that date", async () => {
    // 2025-03-10 is a Monday but SC1 has an exception marking it inactive
    const mondayWithException = new ServiceDate("2025-03-10");
    const result = await repo.findActiveOn(mondayWithException);

    expect(result).toEqual([]);
  });

  it("should return empty array when no schedule matches the given date", async () => {
    // Out of range entirely
    const outOfRange = new ServiceDate("2030-01-01");
    const result = await repo.findActiveOn(outOfRange);

    expect(result).toEqual([]);
  });

  it("should insert schedule and allow retrieval after save", async () => {
    const schedule = new Schedule(
      new ScheduleId("SC3"),
      new Weekdays(true, false, false, false, false, false, false),
      new DateRange("2026-01-01", "2026-12-31"),
      [],
    );

    await repo.save(schedule, FEED_ID);

    const result = await repo.findById(new ScheduleId("SC3"));
    expect(result).not.toBeNull();
    expect(result!.id.value).toBe("SC3");
    expect(result!.weekdays.monday).toBe(true);
    expect(result!.weekdays.tuesday).toBe(false);
  });

  it("should upsert without error when saving an already-existing schedule", async () => {
    const schedule = new Schedule(
      new ScheduleId("SC1"),
      new Weekdays(false, false, false, false, false, true, true),
      new DateRange("2025-01-01", "2025-12-31"),
      [],
    );

    await repo.save(schedule, FEED_ID);

    const result = await repo.findById(new ScheduleId("SC1"));
    expect(result).not.toBeNull();
    expect(result!.weekdays.monday).toBe(false);
    expect(result!.weekdays.saturday).toBe(true);
  });

  it("should remove all schedules for the given feedId", async () => {
    await repo.deleteByFeedId(FEED_ID);

    const rows = await container.db.select().from(schedules);
    expect(rows).toEqual([]);
  });

  it("should not remove schedules belonging to a different feedId", async () => {
    const OTHER_FEED = "other-feed";
    await container.db.insert(schedules).values([ScheduleMother.row({ id: "SCO1", feedId: OTHER_FEED })]);

    await repo.deleteByFeedId(FEED_ID);

    const rows = await container.db.select().from(schedules);
    expect(rows.length).toBe(1);
    expect(rows[0]!.feedId).toBe(OTHER_FEED);
  });

  describe("saveAll", () => {
    it("should save all schedules and make them retrievable", async () => {
      await clearTables(container.db, "schedule_exceptions", "schedules");

      const scheduleA = new Schedule(
        new ScheduleId("SA1"),
        new Weekdays(true, true, true, true, true, false, false),
        new DateRange("2026-01-01", "2026-12-31"),
        [],
      );
      const scheduleB = new Schedule(
        new ScheduleId("SA2"),
        new Weekdays(false, false, false, false, false, true, true),
        new DateRange("2026-01-01", "2026-12-31"),
        [],
      );

      await repo.saveAll([scheduleA, scheduleB], FEED_ID);

      const resultA = await repo.findById(new ScheduleId("SA1"));
      expect(resultA).not.toBeNull();
      expect(resultA!.weekdays.monday).toBe(true);
      expect(resultA!.weekdays.saturday).toBe(false);

      const resultB = await repo.findById(new ScheduleId("SA2"));
      expect(resultB).not.toBeNull();
      expect(resultB!.weekdays.saturday).toBe(true);
      expect(resultB!.weekdays.monday).toBe(false);
    });

    it("should handle empty array without error", async () => {
      await repo.saveAll([], FEED_ID);

      const rows = await container.db.select().from(schedules);
      expect(rows.length).toBe(2); // pre-seeded rows still present
    });
  });

  it("should persist exceptions when saving a schedule", async () => {
    const schedule = new Schedule(
      new ScheduleId("SC3"),
      new Weekdays(true, false, false, false, false, false, false),
      new DateRange("2026-01-01", "2026-12-31"),
      [new ScheduleException("2026-05-04", true), new ScheduleException("2026-05-11", false)],
    );

    await repo.save(schedule, FEED_ID);

    const result = await repo.findById(new ScheduleId("SC3"));
    expect(result!.exceptions.map((e) => [e.date, e.isActive])).toEqual([
      ["2026-05-04", true],
      ["2026-05-11", false],
    ]);
  });

  it("should update an existing exception when the schedule is saved again", async () => {
    const schedule = new Schedule(
      new ScheduleId("SC3"),
      new Weekdays(true, false, false, false, false, false, false),
      new DateRange("2026-01-01", "2026-12-31"),
      [new ScheduleException("2026-05-04", true)],
    );
    await repo.save(schedule, FEED_ID);

    const cancelled = new Schedule(
      new ScheduleId("SC3"),
      new Weekdays(true, false, false, false, false, false, false),
      new DateRange("2026-01-01", "2026-12-31"),
      [new ScheduleException("2026-05-04", false)],
    );
    await repo.save(cancelled, FEED_ID);

    const result = await repo.findById(new ScheduleId("SC3"));
    expect(result!.exceptions.map((e) => [e.date, e.isActive])).toEqual([["2026-05-04", false]]);
  });
});
