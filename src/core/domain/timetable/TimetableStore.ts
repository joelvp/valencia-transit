import type { Line } from "@/core/domain/line/Line";
import type { NetworkTimetable } from "./NetworkTimetable";

/** Write side of the import. */
export interface TimetableStore {
  /**
   * Atomically replaces everything stored for `timetable.network`: stations (transport types
   * already derived), lines, routes, schedules and trips. On failure the previous data stays.
   */
  replace(timetable: NetworkTimetable, lines: Line[]): Promise<void>;
}
