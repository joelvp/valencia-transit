import { TimeOfDay } from "@/core/domain/shared/TimeOfDay";
import type { LiveArrival } from "@/core/domain/shared/LiveArrival";
import { Departure, sameLine } from "./Departure";
import type { LineRef } from "./LineRef";
import { LiveMatchWindow } from "./LiveMatchWindow";
import type { ScheduledRun } from "./ScheduledRun";

export type BoardSource = "live" | "scheduled" | "mixed";
export type EmptyBoardReason = "no_more_today" | "not_connected" | "no_service";

export interface BoardInput {
  today: ScheduledRun[];
  crossover: ScheduledRun[];
  live: LiveArrival[];
  servingLines: LineRef[];
  now: TimeOfDay;
}

/** Merges scheduled and live data into the next departures. Pure: no ports. */
export class DepartureBoard {
  readonly maxDepartures: number;
  private readonly liveMatchWindow: LiveMatchWindow;

  constructor(options: { maxDepartures?: number; liveMatchWindow?: LiveMatchWindow } = {}) {
    this.maxDepartures = options.maxDepartures ?? 5;
    this.liveMatchWindow = options.liveMatchWindow ?? LiveMatchWindow.DEFAULT;
  }

  build(input: BoardInput): Departure[] {
    const { now } = input;
    const crossoverNow = TimeOfDay.of(now.hours + 24, now.minutes, now.seconds);

    const scheduled = [
      ...input.crossover.map((run) => this.scheduledDeparture(run, crossoverNow)),
      ...input.today.map((run) => this.scheduledDeparture(run, now)),
    ].sort(byMinutesRemaining);

    const live = this.liveDepartures(input);
    const pruned = this.pruneStaticDuplicates(live, scheduled);

    return [...live, ...pruned].sort(byMinutesRemaining).slice(0, this.maxDepartures);
  }

  /** Earliest run, measured from midnight (first departure of tomorrow). */
  firstOf(runs: ScheduledRun[]): Departure | null {
    const midnight = new TimeOfDay("00:00:00");
    let earliest: ScheduledRun | null = null;
    for (const run of runs) {
      if (!earliest || run.departsAt.isBefore(earliest.departsAt)) earliest = run;
    }
    return earliest ? this.scheduledDeparture(earliest, midnight) : null;
  }

  static sourceOf(departures: Departure[]): BoardSource {
    const live = departures.filter((d) => d.source === "live").length;
    if (live === 0) return "scheduled";
    return live === departures.length ? "live" : "mixed";
  }

  static whenEmpty(input: {
    servesBothStations: boolean;
    firstTomorrow: Departure | null;
    serviceTomorrow: boolean;
  }): EmptyBoardReason {
    if (input.firstTomorrow) return "no_more_today";
    if (!input.servesBothStations) return "not_connected";
    return input.serviceTomorrow ? "no_service" : "no_more_today";
  }

  private scheduledDeparture(run: ScheduledRun, reference: TimeOfDay): Departure {
    return new Departure(
      run.departsAt,
      run.line,
      run.headsign,
      reference,
      run.durationMinutes(),
      "scheduled",
    );
  }

  /** Trusts a live arrival only when its line serves both stations and its direction matches a scheduled run. */
  private liveDepartures(input: BoardInput): Departure[] {
    const { now, servingLines } = input;
    const headsigns = new Set(
      [...input.crossover, ...input.today]
        .map((run) => run.headsign)
        .filter((h): h is string => h !== null),
    );
    const lineOf = (arrival: LiveArrival): LineRef | undefined =>
      servingLines.find((l) => l.lineId.equals(arrival.lineId));

    return input.live
      .filter(
        (a) =>
          lineOf(a) !== undefined &&
          (headsigns.size === 0 || (a.headsign !== null && headsigns.has(a.headsign))),
      )
      .sort((a, b) => a.minutesRemaining - b.minutesRemaining)
      .map(
        (a) =>
          new Departure(
            now.plusMinutes(a.minutesRemaining),
            lineOf(a)!,
            a.headsign,
            now,
            null,
            "live",
          ),
      );
  }

  /**
   * Removes the single closest static departure per live one (same line and headsign, inside the
   * match window). Approximate: no cross-source trip id exists, and a wrong match never hides a
   * real departure because the board is topped up from what remains.
   */
  private pruneStaticDuplicates(live: Departure[], scheduled: Departure[]): Departure[] {
    const remaining = [...scheduled];
    for (const l of live) {
      let bestIndex = -1;
      let bestDistance = Infinity;
      remaining.forEach((candidate, i) => {
        if (!sameLine(candidate.line, l.line) || candidate.headsign !== l.headsign) return;
        if (!this.liveMatchWindow.contains(candidate.departureTime, l.departureTime)) return;
        const distance = this.liveMatchWindow.distance(candidate.departureTime, l.departureTime);
        if (distance < bestDistance) {
          bestDistance = distance;
          bestIndex = i;
        }
      });
      if (bestIndex !== -1) remaining.splice(bestIndex, 1);
    }
    return remaining;
  }
}

function byMinutesRemaining(a: Departure, b: Departure): number {
  return a.minutesRemaining - b.minutesRemaining;
}
