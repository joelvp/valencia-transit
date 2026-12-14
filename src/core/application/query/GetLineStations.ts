import type { UsageContext } from "@/core/application/analytics/UsageContext";
import type { Line } from "@/core/domain/line/Line";
import { LineId } from "@/core/domain/line/LineId";
import type { LineCatalog } from "@/core/domain/line/LineCatalog";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import type { EventBus } from "@/core/application/event/EventBus";
import { LineStationsViewed } from "@/core/application/analytics/LineStationsViewed";

export interface LineStation {
  id: string;
  name: string;
  sequence: number;
  latitude: number;
  longitude: number;
}

export interface GetLineStationsResult {
  line: Line;
  stations: LineStation[];
}

export class GetLineStations {
  constructor(
    private readonly lineCatalog: LineCatalog,
    private readonly stationDirectory: StationDirectory,
    private readonly eventBus: EventBus,
  ) {}

  async execute(lineId: string, context: UsageContext): Promise<GetLineStationsResult | null> {
    const parsedId = LineId.tryParse(lineId);
    if (!parsedId) return null;
    const [line, stations] = await Promise.all([
      this.lineCatalog.findById(parsedId),
      this.stationDirectory.findAll(),
    ]);
    if (!line) return null;

    const stationMap = new Map<string, { name: string; latitude: number; longitude: number }>();
    for (const station of stations) {
      stationMap.set(station.id.value, {
        name: station.name.value,
        latitude: station.location.latitude,
        longitude: station.location.longitude,
      });
    }

    const lineStations: LineStation[] = line.stops
      .map((stop) => {
        const info = stationMap.get(stop.stationId.value);
        return {
          id: stop.stationId.value,
          name: info?.name ?? stop.stationId.value,
          sequence: stop.sequence,
          latitude: info?.latitude ?? 0,
          longitude: info?.longitude ?? 0,
        };
      })
      .sort((a, b) => a.sequence - b.sequence);

    void this.eventBus.publish(new LineStationsViewed(line.id.value, context));

    return { line, stations: lineStations };
  }
}
