import type { LineId } from "@/core/domain/line/LineId";
import type { TimeOfDay } from "@/core/domain/time/TimeOfDay";

/** One trip leaving a station (it stops there and goes on), with its time there. */
export interface StationRun {
  departsAt: TimeOfDay;
  routeLineId: LineId | null;
  headsign: string | null;
}
