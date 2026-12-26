import { describe, it, expect } from "bun:test";
import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { LineId } from "@/core/domain/line/LineId";
import { LiveArrival } from "@/core/domain/live/LiveArrival";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";
import { LineRef } from "./LineRef";
import { ScheduledRun } from "./ScheduledRun";
import { StationBoard } from "./StationBoard";
import type { BoardDirection } from "./BoardDirection";

const L1 = new LineRef(LineId.of(TEST_NETWORK, "1"));
const L3 = new LineRef(LineId.of(TEST_NETWORK, "3"));
const L10 = new LineRef(LineId.of(TEST_NETWORK, "10"));
const tod = (hhmm: string) => new TimeOfDay(`${hhmm}:00`);

const run = (depart: string, line: LineRef | null, headsign: string) =>
  ScheduledRun.fromStationRun({ departsAt: tod(depart), routeLineId: null, headsign }, line);

const summary = (directions: BoardDirection[]) =>
  directions.map((d) => [
    d.line?.lineId.code ?? null,
    d.headsign,
    d.departures.map((x) => `${x.minutesRemaining}${x.source === "live" ? "L" : ""}`),
  ]);

const board = new StationBoard();
const input = (over: Partial<Parameters<StationBoard["build"]>[0]> = {}) => ({
  today: [],
  crossover: [],
  live: [],
  servingLines: [L1, L3, L10],
  now: tod("10:00"),
  ...over,
});

describe("StationBoard", () => {
  it("should group departures by line and direction, ordered by next departure", () => {
    const result = board.build(
      input({
        today: [
          run("10:05", L3, "Rafelbunyol"),
          run("10:02", L10, "Natzaret"),
          run("10:04", L1, "Bétera"),
          run("10:08", L1, "Castelló"),
          run("10:14", L1, "Bétera"),
        ],
      }),
    );

    expect(summary(result)).toEqual([
      ["10", "Natzaret", ["2"]],
      ["1", "Bétera", ["4", "14"]],
      ["3", "Rafelbunyol", ["5"]],
      ["1", "Castelló", ["8"]],
    ]);
  });

  it("should keep only the next three of each direction", () => {
    const today = ["10:01", "10:05", "10:09", "10:13"].map((t) => run(t, L1, "Bétera"));

    expect(summary(board.build(input({ today })))).toEqual([["1", "Bétera", ["1", "5", "9"]]]);
  });

  it("should replace a scheduled time with the live one of the same line and direction", () => {
    const result = board.build(
      input({
        today: [run("10:04", L1, "Bétera"), run("10:20", L1, "Bétera")],
        live: [new LiveArrival(L1.lineId, "Bétera", 6)],
      }),
    );

    expect(summary(result)).toEqual([["1", "Bétera", ["6L", "20"]]]);
  });

  it("should order by the live time when it changes which direction leaves first", () => {
    const result = board.build(
      input({
        today: [run("10:04", L1, "Bétera"), run("10:05", L3, "Rafelbunyol")],
        live: [new LiveArrival(L1.lineId, "Bétera", 7)],
      }),
    );

    expect(summary(result)).toEqual([
      ["3", "Rafelbunyol", ["5"]],
      ["1", "Bétera", ["7L"]],
    ]);
  });

  it("should break ties by line number, with unknown lines last", () => {
    const today = [
      run("10:05", null, "Somewhere"),
      run("10:05", L10, "Natzaret"),
      run("10:05", L3, "Rafelbunyol"),
    ];

    expect(summary(board.build(input({ today }))).map((d) => d[0])).toEqual(["3", "10", null]);
  });

  it("should return no directions when nothing leaves", () => {
    expect(board.build(input())).toEqual([]);
  });
});
