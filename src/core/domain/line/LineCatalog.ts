import type { Line } from "./Line";
import type { LineId } from "./LineId";
import type { StationId } from "@/core/domain/station/StationId";

/** Read side: the lines of every network. */
export interface LineCatalog {
  findAll(): Promise<Line[]>;
  findById(id: LineId): Promise<Line | null>;
  /** Lines of the stations' network that stop at both, origin first. */
  servingBoth(origin: StationId, destination: StationId): Promise<Line[]>;
  /** Lines of the station's network that stop there. */
  servingStation(station: StationId): Promise<Line[]>;
}
