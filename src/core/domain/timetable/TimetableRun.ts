import type { LineId } from "@/core/domain/line/LineId";
import type { TimeOfDay } from "@/core/domain/time/TimeOfDay";

/** One trip that stops at the origin and then at the destination, with its times at those two stops. */
export interface TimetableRun {
  departsAt: TimeOfDay;
  arrivesAt: TimeOfDay;
  routeLineId: LineId | null;
  headsign: string | null;
}
