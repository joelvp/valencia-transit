import type { NetworkTimetable } from "./NetworkTimetable";

/** How much a timetable holds, compared between versions to catch truncated feeds. */
export interface TimetableSize {
  stations: number;
  routes: number;
  trips: number;
}

export const TIMETABLE_SIZE_PARTS = ["stations", "routes", "trips"] as const;

export function sizeOf(timetable: NetworkTimetable): TimetableSize {
  return {
    stations: timetable.stations.length,
    routes: timetable.routes.length,
    trips: timetable.trips.length,
  };
}
