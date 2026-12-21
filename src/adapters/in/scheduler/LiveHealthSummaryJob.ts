import type { SendLiveHealthSummary } from "@/core/application/event/SendLiveHealthSummary";
import { createLogger } from "@/config/logger";
import { nextDailyRun } from "./nextDailyRun";
import type { Timers } from "./TimetableUpdateJob";

const log = createLogger("LiveHealthSummaryJob");

export interface LiveHealthSummaryJobOptions {
  summary: Pick<SendLiveHealthSummary, "execute">;
  schedule: { dailyAt: string; timezone: string };
  clock?: () => Date;
  timers?: Timers;
}

/** Sends the daily live-departure outage summary to the admin at a fixed local time. */
export class LiveHealthSummaryJob {
  private handle: unknown;
  private running = false;
  private readonly clock: () => Date;
  private readonly timers: Timers;

  constructor(private readonly options: LiveHealthSummaryJobOptions) {
    this.clock = options.clock ?? (() => new Date());
    this.timers = options.timers ?? { setTimeout, clearTimeout };
  }

  start(): void {
    this.running = true;
    this.scheduleNext();
  }

  stop(): void {
    this.running = false;
    if (this.handle !== undefined) this.timers.clearTimeout(this.handle);
    this.handle = undefined;
  }

  private scheduleNext(): void {
    const now = this.clock();
    const { dailyAt, timezone } = this.options.schedule;
    const next = nextDailyRun(now, dailyAt, timezone);
    this.handle = this.timers.setTimeout(() => this.tick(), next.getTime() - now.getTime());
  }

  private async tick(): Promise<void> {
    this.handle = undefined;
    try {
      const result = await this.options.summary.execute(this.clock());
      log.info({ result: result.type }, "Live health summary checked");
    } catch (err) {
      log.error({ err }, "Live health summary failed");
    }
    if (this.running) this.scheduleNext();
  }
}
