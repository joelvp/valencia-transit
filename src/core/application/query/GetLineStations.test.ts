import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect, mock } from "bun:test";
import type { EventBus } from "@/core/application/event/EventBus";
import { GetLineStations } from "./GetLineStations";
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

describe("GetLineStations", () => {
  it("should return the line with stations in sequence order", async () => {
    const s1 = makeStation("S1", "Llíria");
    const s2 = makeStation("S2", "Bétera");
    const s3 = makeStation("S3", "Empalme");

    // Stops intentionally out of order to verify sorting
    const stops = [
      new LineStop(StationId.of(TEST_NETWORK, "S3"), 3),
      new LineStop(StationId.of(TEST_NETWORK, "S1"), 1),
      new LineStop(StationId.of(TEST_NETWORK, "S2"), 2),
    ];
    const line = new Line(LineId.of(TEST_NETWORK, "1"), new LineName("Line 1"), stops);

    const useCase = new GetLineStations(
      makeLineRepo([line]),
      makeStationRepo([s1, s2, s3]),
      mockEventBus,
    );

    const result = await useCase.execute("test:1", TG);

    expect(result).not.toBeNull();
    expect(result!.line.id.code).toBe("1");
    expect(result!.stations).toHaveLength(3);
    expect(result!.stations[0]!.name).toBe("Llíria");
    expect(result!.stations[0]!.sequence).toBe(1);
    expect(result!.stations[1]!.name).toBe("Bétera");
    expect(result!.stations[1]!.sequence).toBe(2);
    expect(result!.stations[2]!.name).toBe("Empalme");
    expect(result!.stations[2]!.sequence).toBe(3);
  });

  it("should return null when line is not found", async () => {
    const useCase = new GetLineStations(makeLineRepo([]), makeStationRepo([]), mockEventBus);
    const result = await useCase.execute("test:99", TG);
    expect(result).toBeNull();
  });
});
