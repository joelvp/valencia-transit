import type { Line } from "@/core/domain/line/Line";
import type { TransportType } from "@/core/domain/network/TransportType";
import type { Station } from "./Station";

export class DeriveStationTransportTypes {
  /** Returns each station with the transport types of the lines that stop at it. */
  static apply(stations: Station[], lines: Line[]): Station[] {
    const typesByStation = new Map<string, TransportType[]>();
    for (const line of lines) {
      for (const stop of line.stops) {
        const types = typesByStation.get(stop.stationId.value) ?? [];
        if (!types.some((t) => t.equals(line.transportType))) types.push(line.transportType);
        typesByStation.set(stop.stationId.value, types);
      }
    }
    return stations.map((s) => s.withTransportTypes(typesByStation.get(s.id.value) ?? []));
  }
}
