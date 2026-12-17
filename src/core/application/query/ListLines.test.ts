import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect, mock } from "bun:test";
import type { EventBus } from "@/core/application/event/EventBus";
import { ListLines } from "./ListLines";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import type { LineCatalog } from "@/core/domain/line/LineCatalog";
import { Station } from "@/core/domain/station/Station";
import { StationId } from "@/core/domain/station/StationId";
import { StationName } from "@/core/domain/station/StationName";
import { StationLocation } from "@/core/domain/station/StationLocation";
import { Line } from "@/core/domain/line/Line";
import { LineId } from "@/core/domain/line/LineId";
import { LineName } from "@/core/domain/line/LineName";
import { LineStop } from "@/core/domain/line/LineStop";
import { TransportType } from "@/core/domain/network/TransportType";

const TG = { channel: "telegram" } as const;

function makeStation(id: string, name: string): Station {
  return new Station(
    StationId.of(TEST_NETWORK, id),
    new StationName(name),
    new StationLocation(39.47, -0.37),
    [TransportType.METRO],
  );
}

function makeLine(id: string, stationIds: string[]): Line {
  const stops = stationIds.map((sid, i) => new LineStop(StationId.of(TEST_NETWORK, sid), i + 1));
  return new Line(LineId.of(TEST_NETWORK, id), new LineName(`Line ${id}`), stops);
}

function makeStationRepo(stations: Station[]): StationDirectory {
  return {
    findAll: mock(() => Promise.resolve(stations)),
    findByNetwork: mock(() => Promise.resolve(stations)),
    findById: mock(() => Promise.resolve(null)),
    findByName: mock(() => Promise.resolve([])),
    searchByName: mock(() => Promise.resolve([])),
  };
}

function makeLineRepo(lines: Line[]): LineCatalog {
  return {
    findAll: mock(() => Promise.resolve(lines)),
    findById: mock((id: LineId) => Promise.resolve(lines.find((l) => l.id.equals(id)) ?? null)),
    servingBoth: mock(() => Promise.resolve([])),
    servingStation: mock(() => Promise.resolve([])),
  };
}

const mockEventBus: EventBus = { publish: mock(() => Promise.resolve()) };

describe("ListLines", () => {
  it("should return lines sorted numerically with correct terminal names", async () => {
    const s1 = makeStation("S1", "Llíria");
    const s2 = makeStation("S2", "Empalme");
    const s3 = makeStation("S3", "Torrent");
    const s4 = makeStation("S4", "Marítim");

    const line1 = makeLine("1", ["S1", "S2"]);
    const line2 = makeLine("2", ["S3", "S4"]);

    const useCase = new ListLines(
      makeLineRepo([line2, line1]),
      makeStationRepo([s1, s2, s3, s4]),
      mockEventBus,
    );

    const result = await useCase.execute(TG);

    expect(result).toHaveLength(2);
    expect(result[0]!.line.id.code).toBe("1");
    expect(result[0]!.terminalFrom).toBe("Llíria");
    expect(result[0]!.terminalTo).toBe("Empalme");
    expect(result[1]!.line.id.code).toBe("2");
    expect(result[1]!.terminalFrom).toBe("Torrent");
    expect(result[1]!.terminalTo).toBe("Marítim");
  });

  it("should exclude lines with no stops", async () => {
    const s1 = makeStation("S1", "Xàtiva");
    const lineWithStops = makeLine("1", ["S1"]);
    const lineWithoutStops = new Line(LineId.of(TEST_NETWORK, "2"), new LineName("Line 2"), []);

    const useCase = new ListLines(
      makeLineRepo([lineWithStops, lineWithoutStops]),
      makeStationRepo([s1]),
      mockEventBus,
    );

    const result = await useCase.execute(TG);

    expect(result).toHaveLength(1);
    expect(result[0]!.line.id.code).toBe("1");
  });

  it("should return empty array when there are no lines", async () => {
    const useCase = new ListLines(makeLineRepo([]), makeStationRepo([]), mockEventBus);
    const result = await useCase.execute(TG);
    expect(result).toHaveLength(0);
  });

  it("should sort lines with non-numeric ids alphabetically", async () => {
    const s1 = makeStation("S1", "Xàtiva");
    const useCase = new ListLines(
      makeLineRepo([makeLine("B", ["S1"]), makeLine("A", ["S1"])]),
      makeStationRepo([s1]),
      mockEventBus,
    );

    const result = await useCase.execute(TG);

    expect(result.map((r) => r.line.id.code)).toEqual(["A", "B"]);
  });
});
