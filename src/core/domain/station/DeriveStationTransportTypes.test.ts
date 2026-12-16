import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { DeriveStationTransportTypes } from "./DeriveStationTransportTypes";
import { Station } from "./Station";
import { StationId } from "./StationId";
import { StationName } from "./StationName";
import { StationLocation } from "./StationLocation";
import { Line } from "@/core/domain/line/Line";
import { LineId } from "@/core/domain/line/LineId";
import { LineName } from "@/core/domain/line/LineName";
import { LineStop } from "@/core/domain/line/LineStop";
import { TransportType } from "@/core/domain/network/TransportType";

const sid = (code: string) => StationId.of(TEST_NETWORK, code);
const station = (code: string) =>
  new Station(sid(code), new StationName(code), new StationLocation(39.47, -0.37));

function makeLine(id: string, type: TransportType, codes: string[]): Line {
  const stops = codes.map((c, i) => new LineStop(sid(c), i + 1));
  return new Line(LineId.of(TEST_NETWORK, id), new LineName(`Línia ${id}`), stops, null, type);
}

const typesOf = (stations: Station[]) => stations.map((s) => s.transportTypes);

describe("DeriveStationTransportTypes", () => {
  it("should collect both types for a station on lines of different types", () => {
    const result = DeriveStationTransportTypes.apply(
      [station("A"), station("B"), station("C")],
      [
        makeLine("1", TransportType.METRO, ["A", "B"]),
        makeLine("4", TransportType.TRAM, ["B", "C"]),
      ],
    );

    expect(typesOf(result)).toEqual([
      [TransportType.METRO],
      [TransportType.METRO, TransportType.TRAM],
      [TransportType.TRAM],
    ]);
  });

  it("should keep one entry for a station on lines of the same type", () => {
    const result = DeriveStationTransportTypes.apply(
      [station("B")],
      [makeLine("1", TransportType.METRO, ["B"]), makeLine("2", TransportType.METRO, ["B"])],
    );

    expect(typesOf(result)).toEqual([[TransportType.METRO]]);
  });

  it("should leave stations without lines with no types and not mutate the input", () => {
    const original = station("A");

    const [result] = DeriveStationTransportTypes.apply([original], []);

    expect(result!.transportTypes).toEqual([]);
    expect(result).not.toBe(original);
  });
});
