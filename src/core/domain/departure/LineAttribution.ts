import type { Line } from "@/core/domain/line/Line";
import type { LineId } from "@/core/domain/line/LineId";
import { LineRef } from "./LineRef";

export const LineAttribution = {
  /** A trip's line is shown only when it is one of the lines officially serving both stations. */
  of(routeLineId: LineId | null, servingLines: Line[]): LineRef | null {
    if (routeLineId === null) return null;
    const line = servingLines.find((l) => l.id.equals(routeLineId));
    return line ? new LineRef(line.id, line.color) : null;
  },
};
