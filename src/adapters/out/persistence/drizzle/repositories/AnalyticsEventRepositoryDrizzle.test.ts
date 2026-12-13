import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearTables } from "tests/helpers/db";
import { AnalyticsEventRepositoryDrizzle } from "./AnalyticsEventRepositoryDrizzle";
import { DepartureSearched } from "@/core/application/analytics/DepartureSearched";
import { LinesBrowsed } from "@/core/application/analytics/LinesBrowsed";
import { AnalyticsEventType } from "@/core/application/analytics/AnalyticsEventType";
import { DepartureSearchFailed } from "@/core/application/analytics/DepartureSearchFailed";
import { StationDisambiguationShown } from "@/core/application/analytics/StationDisambiguationShown";
import { PrivacyViewed } from "@/core/application/analytics/PrivacyViewed";

const TG = { channel: "telegram" } as const;

const validUserId = "550e8400-e29b-41d4-a716-446655440000";
const otherUserId = "6ba7b810-9dad-41d4-80b4-00c04fd430c8";

describe("AnalyticsEventRepositoryDrizzle", () => {
  let container: Container;
  let repo: AnalyticsEventRepositoryDrizzle;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearTables(container.db, "analytics_events");
    repo = new AnalyticsEventRepositoryDrizzle(container.db);
  });

  afterAll(async () => {
    await clearTables(container.db, "analytics_events");
    await container.dispose();
  });

  it("should return empty array when no events have been saved", async () => {
    const result = await repo.findAll();

    expect(result).toEqual([]);
  });

  it("should save an event and retrieve it via findAll", async () => {
    const event = new DepartureSearched("station-1", "station-2", 3, "live", "command", { ...TG, userId: validUserId });

    await repo.save(event);
    const result = await repo.findAll();

    expect(result).toHaveLength(1);
    expect(result[0]!.type).toBe(AnalyticsEventType.DEPARTURE_SEARCHED);
    expect(result[0]!.userId).toBe(validUserId);
    expect(result[0]!.id).toBeNumber();
  });

  it("should save an event without userId", async () => {
    const event = new DepartureSearched("station-1", "station-2", 3, "live", "command", TG);

    await repo.save(event);
    const result = await repo.findAll();

    expect(result).toHaveLength(1);
    expect(result[0]!.userId).toBeNull();
  });

  it("should return only events matching the requested type via findByType", async () => {
    const searchEvent = new DepartureSearched("station-1", "station-2", 3, "live", "command", TG);
    const browseEvent = new LinesBrowsed(TG);

    await repo.save(searchEvent);
    await repo.save(searchEvent);
    await repo.save(browseEvent);

    const results = await repo.findByType(AnalyticsEventType.DEPARTURE_SEARCHED);

    expect(results).toHaveLength(2);
    expect(results.every((e) => e.type === AnalyticsEventType.DEPARTURE_SEARCHED)).toBe(true);
  });

  it("should return empty array when no events match the requested type", async () => {
    const results = await repo.findByType(AnalyticsEventType.HELP_REQUESTED);

    expect(results).toEqual([]);
  });

  it("should return only events matching the requested userId via findByUserId", async () => {
    const targetEvent = new DepartureSearched("station-1", "station-2", 3, "live", "command", { ...TG, userId: validUserId });
    const otherEvent = new DepartureSearched("station-3", "station-4", 1, "live", "command", { ...TG, userId: otherUserId });

    await repo.save(targetEvent);
    await repo.save(otherEvent);

    const results = await repo.findByUserId(validUserId);

    expect(results).toHaveLength(1);
    expect(results[0]!.userId).toBe(validUserId);
  });

  it("should return empty array when no events match the requested userId", async () => {
    const results = await repo.findByUserId("nonexistent-uuid");

    expect(results).toEqual([]);
  });

  it("should persist the channel and the payload of the new usage events", async () => {
    await repo.save(new DepartureSearchFailed("no_service", "text", TG, "station-1", "station-2"));
    await repo.save(new StationDisambiguationShown("origin", 3, "wizard", TG));
    await repo.save(new PrivacyViewed({ channel: "web" }));

    const [failed] = await repo.findByType(AnalyticsEventType.DEPARTURE_SEARCH_FAILED);
    const [shown] = await repo.findByType(AnalyticsEventType.STATION_DISAMBIGUATION_SHOWN);
    const [privacy] = await repo.findByType(AnalyticsEventType.PRIVACY_VIEWED);

    expect(failed!.body).toMatchObject({
      channel: "telegram",
      reason: "no_service",
      mode: "text",
      originStationId: "station-1",
      destinationStationId: "station-2",
    });
    expect(shown!.body).toMatchObject({ field: "origin", candidatesCount: 3, mode: "wizard" });
    expect(privacy!.body).toMatchObject({ channel: "web" });
  });
});
