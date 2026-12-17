import type { ServiceDate } from "@/core/domain/time/ServiceDate";
import type { ServicePeriod } from "./ServicePeriod";
import { TIMETABLE_SIZE_PARTS, type TimetableSize } from "./TimetableSize";
import type { TimetableVersion } from "./TimetableVersion";

export type TimetablePart = keyof TimetableSize;

export type TimetableProblem =
  | { type: "no_service" }
  | { type: "not_running_today"; from: string; to: string }
  | { type: "empty"; part: TimetablePart }
  | { type: "shrunk"; part: TimetablePart; previous: number; incoming: number };

export interface IncomingTimetable {
  servicePeriod: ServicePeriod | null;
  size: TimetableSize;
}

/** Decides whether a newly published timetable is safe to replace the current one with. */
export class TimetableUpdatePolicy {
  /** @param minRetainedShare e.g. 0.5: reject if any part drops below half of the current one. */
  constructor(private readonly minRetainedShare: number) {}

  problemsWith(
    incoming: IncomingTimetable,
    current: TimetableVersion | null,
    today: ServiceDate,
  ): TimetableProblem[] {
    const problems: TimetableProblem[] = [];
    const period = incoming.servicePeriod;
    if (period === null) {
      problems.push({ type: "no_service" });
    } else if (!period.covers(today)) {
      problems.push({ type: "not_running_today", from: period.from.value, to: period.to.value });
    }

    for (const part of TIMETABLE_SIZE_PARTS) {
      const count = incoming.size[part];
      if (count === 0) {
        problems.push({ type: "empty", part });
        continue;
      }
      const previous = current?.size[part];
      if (previous !== undefined && count < previous * this.minRetainedShare) {
        problems.push({ type: "shrunk", part, previous, incoming: count });
      }
    }
    return problems;
  }
}
