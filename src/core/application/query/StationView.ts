import type { Station } from "@/core/domain/station/Station";

export interface StationView {
  /** Serialised StationId, `<network>:<code>`. */
  id: string;
  network: string;
  name: string;
}

export function toStationView(s: Station): StationView {
  return { id: s.id.value, network: s.network.value, name: s.name.value };
}
