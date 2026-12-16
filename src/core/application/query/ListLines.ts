import type { UsageContext } from "@/core/application/analytics/UsageContext";
import type { Line } from "@/core/domain/line/Line";
import type { LineCatalog } from "@/core/domain/line/LineCatalog";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import type { EventBus } from "@/core/application/event/EventBus";
import { LinesBrowsed } from "@/core/application/analytics/LinesBrowsed";

export interface LineWithTerminals {
  line: Line;
  terminalFrom: string;
  terminalTo: string;
}

export class ListLines {
  constructor(
    private readonly lineCatalog: LineCatalog,
    private readonly stationDirectory: StationDirectory,
    private readonly eventBus: EventBus,
  ) {}

  async execute(context: UsageContext): Promise<LineWithTerminals[]> {
    const [lines, stations] = await Promise.all([
      this.lineCatalog.findAll(),
      this.stationDirectory.findAll(),
    ]);

    const stationNames = new Map<string, string>();
    for (const station of stations) {
      stationNames.set(station.id.value, station.name.value);
    }

    const results: LineWithTerminals[] = [];

    for (const line of lines) {
      if (line.stops.length === 0) continue;

      const firstStop = line.stops[0]!;
      const lastStop = line.stops[line.stops.length - 1]!;

      const terminalFrom = stationNames.get(firstStop.stationId.value) ?? firstStop.stationId.value;
      const terminalTo = stationNames.get(lastStop.stationId.value) ?? lastStop.stationId.value;

      results.push({ line, terminalFrom, terminalTo });
    }

    const sorted = results.sort((a, b) => {
      const aNum = parseInt(a.line.id.code, 10);
      const bNum = parseInt(b.line.id.code, 10);
      if (!isNaN(aNum) && !isNaN(bNum)) return aNum - bNum;
      return a.line.id.code.localeCompare(b.line.id.code);
    });

    void this.eventBus.publish(new LinesBrowsed(context));

    return sorted;
  }
}
