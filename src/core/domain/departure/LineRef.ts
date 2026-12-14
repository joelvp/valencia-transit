import type { LineId } from "@/core/domain/line/LineId";
import type { LineColor } from "@/core/domain/line/LineColor";

/** What a departure needs to know about its line: identity and display colour. */
export class LineRef {
  constructor(
    readonly lineId: LineId,
    readonly color: LineColor | null = null,
  ) {}

  equals(other: LineRef): boolean {
    return this.lineId.equals(other.lineId);
  }
}
