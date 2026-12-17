import { describe, it, expect, beforeAll } from "bun:test";
import { initI18n, getT } from "@/adapters/in/telegram/i18n";
import type { DepartureView } from "@/core/application/query/DepartureView";
import { formatStationBoard, stationBoardText } from "./stationBoardMessage";

beforeAll(async () => {
  await initI18n();
});

const L3 = { id: "3", key: "metrovalencia:3", color: "DD052C" };
const dep = (minutes: number, time: string, source: DepartureView["source"]): DepartureView => ({
  time,
  minutesRemaining: minutes,
  line: L3,
  headsign: "Rafelbunyol",
  durationMinutes: null,
  source,
});
const station = { id: "metrovalencia:15", network: "metrovalencia", name: "Xàtiva" };
const board = (liveDown = false) => ({
  type: "departures" as const,
  station,
  directions: [
    {
      line: L3,
      headsign: "Rafelbunyol",
      departures: [
        dep(2, "14:02", "live"),
        dep(10, "14:10", "scheduled"),
        dep(75, "15:15", "scheduled"),
      ],
    },
  ],
  windowMinutes: 90,
  timezone: "Europe/Madrid",
  searchedAt: new Date(),
  liveDown,
});

describe("formatStationBoard", () => {
  it("should show one line per direction with waits, then clock times past an hour", () => {
    const text = formatStationBoard(getT("es"), board());

    expect(text).toContain("🚉 <b>Xàtiva</b>");
    expect(text).toContain("Salidas en los próximos 90 min:");
    expect(text).toContain("🔴 <b>L3</b> → Rafelbunyol: 📡 2 min · 🕒 10 min · 🕒 15:15");
    expect(text).toContain(getT("es")("legendMixed"));
  });

  it("should warn when the live source is down", () => {
    expect(formatStationBoard(getT("es"), board(true))).toContain(getT("es")("liveDown"));
  });
});

describe("stationBoardText", () => {
  it("should say nothing leaves soon", () => {
    const text = stationBoardText(getT("es"), {
      type: "no_departures",
      station,
      windowMinutes: 90,
    });

    expect(text).toContain("No sale ningún tren en los próximos 90 min.");
  });
});
