import type { Line } from "@/core/domain/line/Line";
import { LineRef } from "./LineRef";

export const LineAttribution = {
  /** A trip's line is shown only when it is one of the lines officially serving both stations. */
  of(routeLineId: string | undefined, servingLines: Line[]): LineRef | null {
    if (routeLineId === undefined) return null;
    const line = servingLines.find((l) => l.id.value === routeLineId);
    return line ? new LineRef(line.id, line.color) : null;
  },
};
