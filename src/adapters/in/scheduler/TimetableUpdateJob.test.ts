import { describe, it, expect, mock } from "bun:test";
import { TimetableUpdateJob, type Timers } from "./TimetableUpdateJob";
import type { UpdateNetworkTimetableResult } from "@/core/application/import/UpdateNetworkTimetable";
import { LiveStationMappingReport } from "@/core/domain/live/LiveStationMappingReport";
import { Station } from "@/core/domain/station/Station";
import { StationId } from "@/core/domain/station/StationId";
import { StationLocation } from "@/core/domain/station/StationLocation";
import { StationName } from "@/core/domain/station/StationName";

const imported: UpdateNetworkTimetableResult = {
  type: "imported",
  version: {
    network: "metrovalencia",
    checksum: "abc",
    validFrom: "2026-12-13",
    validTo: "2027-06-30",
    stations: 144,
    routes: 153,
    trips: 19004,
  },
};
const unchanged: UpdateNetworkTimetableResult = { ...imported, type: "unchanged" };

function fakeTimers() {
  let pending: (() => Promise<void>) | undefined;
  const delays: number[] = [];
  const timers: Timers = {
    setTimeout: (fn, ms) => {
      pending = fn;
      delays.push(ms);
      return fn;
    },
    clearTimeout: () => {
      pending = undefined;
    },
  };
  return {
    timers,
    delays,
    fire: () => {
      const fn = pending;
      pending = undefined;
      return fn?.();
    },
    isPending: () => pending !== undefined,
  };
}

function setup({
  result = imported as UpdateNetworkTimetableResult | Error,
  sync = new LiveStationMappingReport([StationId.parse("metrovalencia:1")], []) as
    | LiveStationMappingReport
    | Error,
} = {}) {
  const sent: string[] = [];
  const t = fakeTimers();
  const update = {
    execute: mock(() =>
      result instanceof Error ? Promise.reject(result) : Promise.resolve(result),
    ),
  };
  const liveSync = {
    execute: mock(() => (sync instanceof Error ? Promise.reject(sync) : Promise.resolve(sync))),
  };
  const job = new TimetableUpdateJob({
    networks: ["metrovalencia"],
    update,
    liveSync: { network: "metrovalencia", sync: liveSync },
    admin: { notifier: { notify: async (m) => void sent.push(m) }, appEnv: "dev" },
    schedule: { dailyAt: "04:30", timezone: "Europe/Madrid", startupDelayMs: 60_000 },
    // 19:00 in Madrid
    clock: () => new Date("2026-12-17T18:00:00Z"),
    timers: t.timers,
  });
  return { job, update, liveSync, sent, t };
}

describe("TimetableUpdateJob", () => {
  it("should check shortly after start, then daily at the configured local time", async () => {
    const { job, update, t } = setup({ result: unchanged });

    job.start();
    expect(t.delays).toEqual([60_000]);
    expect(update.execute).not.toHaveBeenCalled();

    await t.fire();

    expect(update.execute).toHaveBeenCalledWith("metrovalencia", expect.any(Date));
    // 19:00 → 04:30 next day in Madrid
    expect(t.delays[1]).toBe(9.5 * 60 * 60_000);
  });

  it("should stop scheduling once stopped", async () => {
    const { job, t } = setup({ result: unchanged });

    job.start();
    job.stop();

    expect(t.isPending()).toBe(false);
  });

  it("should re-link live station ids after a new timetable is imported", async () => {
    const { job, liveSync, sent } = setup();

    await job.runOnce();

    expect(liveSync.execute).toHaveBeenCalledTimes(1);
    expect(sent).toEqual([]);
  });

  it("should not re-link live station ids when nothing changed", async () => {
    const { job, liveSync } = setup({ result: unchanged });

    expect(await job.runOnce()).toEqual(new Map([["metrovalencia", "unchanged"]]));

    expect(liveSync.execute).not.toHaveBeenCalled();
  });

  it("should tell the admin when the live sync leaves stations unlinked", async () => {
    const unlinked = new Station(
      StationId.parse("metrovalencia:2"),
      new StationName("Nova"),
      new StationLocation(39.47, -0.37),
    );
    const { job, sent } = setup({
      sync: new LiveStationMappingReport([StationId.parse("metrovalencia:1")], [], [unlinked]),
    });

    await job.runOnce();

    expect(sent).toEqual([
      "ℹ️ [dev] Ids de FGV sincronizados para metrovalencia: 1 estaciones; 1 sin id y 0 de FGV sin estación (bun run sync:fgv para el detalle)",
    ]);
  });

  it("should tell the admin when the live sync fails, and keep going", async () => {
    const { job, sent } = setup({ sync: new Error("FGV timeout") });

    await job.runOnce();

    expect(sent).toEqual([
      "⚠️ [dev] Horario de metrovalencia actualizado, pero falló la sincronización de ids de FGV (se mantienen los anteriores): FGV timeout",
    ]);
  });

  it("should tell the admin about an unexpected error and keep the schedule", async () => {
    const { job, sent, t } = setup({ result: new Error("db down") });

    expect(await job.runOnce()).toEqual(new Map([["metrovalencia", "crashed"]]));
    sent.length = 0;
    job.start();
    await t.fire();

    expect(sent).toEqual([
      "⚠️ [dev] Error inesperado al actualizar el horario de metrovalencia: db down",
    ]);
    expect(t.isPending()).toBe(true);
  });
});
