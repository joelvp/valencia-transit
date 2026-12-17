import type { Departure } from "./Departure";
import type { LineRef } from "./LineRef";

/** The next departures of one line in one direction, soonest first. */
export class BoardDirection {
  constructor(
    readonly line: LineRef | null,
    readonly headsign: string | null,
    readonly departures: Departure[],
  ) {}

  get next(): Departure {
    return this.departures[0]!;
  }
}
