import { describe, it, expect, mock } from "bun:test";
import AdmZip from "adm-zip";
import * as path from "path";
import { GtfsHttpTimetableSource, type DownloadFetch } from "./GtfsHttpTimetableSource";
import { TimetableSourceError } from "@/core/domain/error/TimetableSourceError";
import { NetworkId } from "@/core/domain/network/NetworkId";

const NETWORK = new NetworkId("metrovalencia");
const URL = "http://example.test/google_transit.zip";
const FIXTURES_DIR = path.join(import.meta.dir, "fixtures");
const FILES = [
  "stops.txt",
  "routes.txt",
  "trips.txt",
  "stop_times.txt",
  "calendar.txt",
  "calendar_dates.txt",
];

function gtfsZip(files = FILES): Buffer {
  const zip = new AdmZip();
  for (const file of files) zip.addLocalFile(path.join(FIXTURES_DIR, file));
  return zip.toBuffer();
}

function setup(responses: Array<Response | Error>, attempts = 3) {
  const fetchFn = mock<DownloadFetch>(() => {
    const next = responses.shift() ?? new Error("no more responses");
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  const sleep = mock((ms: number) => Promise.resolve(void ms));
  const source = new GtfsHttpTimetableSource(
    new Map([["metrovalencia", URL]]),
    { attempts, retryDelayMs: 60_000, timeoutMs: 1_000 },
    fetchFn,
    sleep,
  );
  return { source, fetchFn, sleep };
}

describe("GtfsHttpTimetableSource", () => {
  it("should download the network's feed and read it on demand", async () => {
    const { source, fetchFn } = setup([new Response(gtfsZip())]);

    const fetched = await source.fetch(NETWORK);

    expect(fetchFn.mock.calls[0]![0]).toBe(URL);
    expect(fetched.checksum).toMatch(/^[0-9a-f]{64}$/);
    const timetable = fetched.read();
    expect(timetable.network.equals(NETWORK)).toBe(true);
    expect(timetable.stations.length).toBeGreaterThan(0);
  });

  it("should give the same file the same checksum", async () => {
    const zip = gtfsZip();
    const { source } = setup([new Response(zip), new Response(zip)]);

    const first = await source.fetch(NETWORK);
    const second = await source.fetch(NETWORK);

    expect(first.checksum).toBe(second.checksum);
  });

  it("should retry a failed download after a pause", async () => {
    const { source, fetchFn, sleep } = setup([
      new Error("connect timeout"),
      new Response("busy", { status: 503 }),
      new Response(gtfsZip()),
    ]);

    await source.fetch(NETWORK);

    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep.mock.calls[0]).toEqual([60_000]);
  });

  it("should give up after the last attempt with the last reason", async () => {
    const { source, sleep } = setup(
      [new Error("connect timeout"), new Response("busy", { status: 503 })],
      2,
    );

    const failure = source.fetch(NETWORK);

    await expect(failure).rejects.toThrow(TimetableSourceError);
    await expect(failure).rejects.toThrow("after 2 attempts: HTTP 503");
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it("should not accept a response that isn't a ZIP file", async () => {
    const { source } = setup([new Response("<html>maintenance</html>")], 1);

    await expect(source.fetch(NETWORK)).rejects.toThrow("not a ZIP file");
  });

  it("should report a ZIP that isn't a complete GTFS feed when read", async () => {
    const { source } = setup([new Response(gtfsZip(["stops.txt"]))]);

    const fetched = await source.fetch(NETWORK);

    expect(() => fetched.read()).toThrow(TimetableSourceError);
    expect(() => fetched.read()).toThrow("Missing required GTFS file");
  });

  it("should fail for a network without a configured feed", async () => {
    const { source, fetchFn } = setup([]);

    await expect(source.fetch(new NetworkId("emt"))).rejects.toThrow("no GTFS feed URL");
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
