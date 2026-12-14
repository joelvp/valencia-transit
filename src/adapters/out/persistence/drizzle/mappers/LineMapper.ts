import { Line } from "@/core/domain/line/Line";
import { LineId } from "@/core/domain/line/LineId";
import { LineName } from "@/core/domain/line/LineName";
import { LineColor } from "@/core/domain/line/LineColor";
import { LineStop } from "@/core/domain/line/LineStop";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { StationId } from "@/core/domain/station/StationId";
import { TransportType } from "@/core/domain/network/TransportType";

type LineRow = {
  id: string;
  feedId: string;
  name: string;
  color: string | null;
  transportType: string;
};

type LineStationRow = {
  stationId: string;
  sequence: number;
};

type LineInsert = {
  id: string;
  feedId: string;
  name: string;
  transportType: string;
  color: string | null;
};

type LineStationInsert = {
  lineId: string;
  stationId: string;
  feedId: string;
  sequence: number;
};

type LinePersistenceResult = {
  line: LineInsert;
  lineStations: LineStationInsert[];
};

export const LineMapper = {
  toDomain(row: LineRow, lineStationRows: LineStationRow[]): Line {
    const network = new NetworkId(row.feedId);
    const stops = lineStationRows
      .map((ls) => new LineStop(StationId.of(network, ls.stationId), ls.sequence))
      .sort((a, b) => a.sequence - b.sequence);

    const color = row.color ? new LineColor(row.color) : null;
    const transportType = new TransportType(row.transportType);
    return new Line(LineId.of(network, row.id), new LineName(row.name), stops, color, transportType);
  },

  toPersistence(line: Line): LinePersistenceResult {
    const feedId = line.id.network.value;
    const lineInsert: LineInsert = {
      id: line.id.code,
      feedId,
      name: line.name.value,
      transportType: line.transportType.value,
      color: line.color?.value ?? null,
    };

    const lineStations: LineStationInsert[] = line.stops.map((stop) => ({
      lineId: line.id.code,
      stationId: stop.stationId.code,
      feedId,
      sequence: stop.sequence,
    }));

    return { line: lineInsert, lineStations };
  },
};
