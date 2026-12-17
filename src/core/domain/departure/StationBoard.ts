import { BoardDirection } from "./BoardDirection";
import { DepartureBoard, type BoardInput } from "./DepartureBoard";
import type { Departure } from "./Departure";
import type { LiveMatchWindow } from "./LiveMatchWindow";

/**
 * Every departure from one station, grouped by line and direction. Pure: no ports.
 * `servingLines` in the input are the lines that stop at the station.
 */
export class StationBoard {
  readonly perDirection: number;
  private readonly merger: DepartureBoard;

  constructor(options: { perDirection?: number; liveMatchWindow?: LiveMatchWindow } = {}) {
    this.perDirection = options.perDirection ?? 3;
    this.merger = new DepartureBoard({
      maxDepartures: Number.POSITIVE_INFINITY,
      liveMatchWindow: options.liveMatchWindow,
    });
  }

  /** Directions ordered by line, then by their next departure. */
  build(input: BoardInput): BoardDirection[] {
    const groups = new Map<string, Departure[]>();
    for (const departure of this.merger.build(input)) {
      const key = `${departure.line?.lineId.value ?? ""}|${departure.headsign ?? ""}`;
      groups.set(key, [...(groups.get(key) ?? []), departure]);
    }
    return [...groups.values()]
      .map((d) => new BoardDirection(d[0]!.line, d[0]!.headsign, d.slice(0, this.perDirection)))
      .sort(byLineThenNext);
  }
}

function byLineThenNext(a: BoardDirection, b: BoardDirection): number {
  const lineA = a.line?.lineId.code;
  const lineB = b.line?.lineId.code;
  if (lineA !== lineB) {
    if (lineA === undefined) return 1;
    if (lineB === undefined) return -1;
    return lineA.localeCompare(lineB, undefined, { numeric: true });
  }
  return a.next.minutesRemaining - b.next.minutesRemaining;
}
