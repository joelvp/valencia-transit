import type { Station } from "@/core/domain/station/Station";

export interface StationView {
  id: string;
  name: string;
}

export function toStationView(s: Station): StationView {
  return { id: s.id.value, name: s.name.value };
}
