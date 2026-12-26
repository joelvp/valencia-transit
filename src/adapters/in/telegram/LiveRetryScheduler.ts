import { logger } from "@/config/logger";

export interface LiveRetryConfig {
  /** Wait before the first retry of a failed lookup. */
  firstIntervalSeconds: number;
  /** Wait between failed lookups. */
  intervalSeconds: number;
  /** Failed lookups before giving up. */
  maxAttempts: number;
  /** Wait between lookups the source answers without these trains (the first comes sooner). */
  notYetIntervalSeconds: number;
  /** Lookups answered without these trains before giving up. */
  notYetMaxAttempts: number;
  maxConcurrent: number;
}

export interface Timers {
  setTimeout(fn: () => Promise<void>, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** `pending`: the lookup failed, try again soon. `not_yet`: the source answered but doesn't cover
 *  these trains yet, so check less often. */
export type RetryOutcome = RetryReason | "done";
export type RetryReason = "pending" | "not_yet";

export interface RetryAttemptInfo {
  /** 1-based. */
  attempt: number;
  /** True if no retry would follow this attempt when it ends for that reason. */
  isLast: (reason: RetryReason) => boolean;
  /** True once a newer search in the chat superseded this retry: the attempt must not edit. */
  isCancelled: () => boolean;
}

export type RetryAttempt = (info: RetryAttemptInfo) => Promise<RetryOutcome>;

interface ActiveRetry {
  handle: unknown;
  cancelled: boolean;
}

/** Re-runs a scheduled-only result in the background until live data appears; one retry per chat. */
export class LiveRetryScheduler {
  private readonly active = new Map<number, ActiveRetry>();

  constructor(
    private readonly config: LiveRetryConfig,
    private readonly isLiveAvailable: (stationId: string) => Promise<boolean>,
    private readonly timers: Timers = { setTimeout, clearTimeout },
  ) {}

  async canStart(originId: string): Promise<boolean> {
    if (this.active.size >= this.config.maxConcurrent) return false;
    try {
      return await this.isLiveAvailable(originId);
    } catch (err) {
      logger.warn({ err, originId }, "Live availability check failed, not retrying");
      return false;
    }
  }

  /** `reason` is why the first result had no live data; it sets the wait before the first attempt. */
  start(chatId: number, attempt: RetryAttempt, reason: RetryReason = "pending"): void {
    this.cancel(chatId);
    if (this.active.size >= this.config.maxConcurrent) return;

    const retry: ActiveRetry = { handle: undefined, cancelled: false };
    this.active.set(chatId, retry);

    const used: Record<RetryReason, number> = { pending: 0, not_yet: 0 };
    const isLast = (reason: RetryReason): boolean => used[reason] + 1 >= this.limitOf(reason);
    const schedule = (n: number, after: RetryReason): void => {
      const ms = this.waitSeconds(n, after) * 1000;
      retry.handle = this.timers.setTimeout(() => run(n), ms);
    };
    const finish = (): void => {
      if (this.active.get(chatId) === retry) this.active.delete(chatId);
    };
    const run = async (n: number): Promise<void> => {
      retry.handle = undefined;
      try {
        const outcome = await attempt({
          attempt: n,
          isLast,
          isCancelled: () => retry.cancelled,
        });
        if (retry.cancelled) return;
        if (outcome === "done" || isLast(outcome)) return finish();
        used[outcome]++;
        schedule(n + 1, outcome);
      } catch (err) {
        logger.warn({ err, chatId }, "Live retry stopped after an error");
        finish();
      }
    };
    schedule(1, reason);
  }

  private limitOf(reason: RetryReason): number {
    return reason === "not_yet" ? this.config.notYetMaxAttempts : this.config.maxAttempts;
  }

  /** The first retry comes sooner: a repeated lookup usually works, and a board may be incomplete. */
  private waitSeconds(attempt: number, reason: RetryReason): number {
    const { firstIntervalSeconds, intervalSeconds, notYetIntervalSeconds } = this.config;
    if (reason === "pending") return attempt === 1 ? firstIntervalSeconds : intervalSeconds;
    return attempt === 1 ? intervalSeconds : notYetIntervalSeconds;
  }

  cancel(chatId: number): void {
    const retry = this.active.get(chatId);
    if (!retry) return;
    retry.cancelled = true;
    if (retry.handle !== undefined) this.timers.clearTimeout(retry.handle);
    this.active.delete(chatId);
  }

  stop(): void {
    for (const chatId of [...this.active.keys()]) this.cancel(chatId);
  }
}
