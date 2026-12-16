import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { clearDatabase, clearTables } from "tests/helpers/db";
import { stations } from "@/adapters/out/persistence/drizzle/schema";
import { StationMother } from "@/adapters/out/persistence/drizzle/repositories/mothers/StationMother";
import { eq } from "drizzle-orm";

const FEED_ID = "metrovalencia";

describe("TransactionManagerDrizzle", () => {
  let container: Container;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearTables(container.db, "stations");
    await container.db.insert(stations).values(StationMother.row({ id: "OLD" }));
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  it("should commit repository writes made inside run", async () => {
    await container.transactionManager.run(async () => {
      await container.db.delete(stations).where(eq(stations.feedId, FEED_ID));
      await container.db.insert(stations).values(StationMother.row({ id: "NEW" }));
    });

    const ids = (await container.db.select().from(stations)).map((s) => s.id);
    expect(ids).toEqual(["NEW"]);
  });

  it("should roll back repository writes when the work throws", async () => {
    const run = container.transactionManager.run(async () => {
      await container.db.delete(stations).where(eq(stations.feedId, FEED_ID));
      await container.db.insert(stations).values(StationMother.row({ id: "NEW" }));
      throw new Error("import failed mid-way");
    });

    await expect(run).rejects.toThrow("import failed mid-way");
    const ids = (await container.db.select().from(stations)).map((s) => s.id);
    expect(ids).toEqual(["OLD"]);
  });

  it("should join the outer transaction when run is nested", async () => {
    const run = container.transactionManager.run(async () => {
      await container.transactionManager.run(() =>
        container.db.delete(stations).where(eq(stations.feedId, FEED_ID)),
      );
      throw new Error("outer failed");
    });

    await expect(run).rejects.toThrow("outer failed");
    const ids = (await container.db.select().from(stations)).map((s) => s.id);
    expect(ids).toEqual(["OLD"]);
  });
});
