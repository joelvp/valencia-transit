import { logger } from "@/config/logger";

export interface LiveRetryConfig {
  intervalSeconds: number;
  maxAttempts: number;
  maxConcurrent: number;
}

export interface Timers {
  setTimeout(fn: () => Promise<void>, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export type RetryOutcome = "pending" | "done";

export interface RetryAttemptInfo {
  /** 1-based. */
  attempt: number;
  isLast: boolean;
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

  start(chatId: number, attempt: RetryAttempt): void {
    this.cancel(chatId);
    if (this.active.size >= this.config.maxConcurrent) return;

    const retry: ActiveRetry = { handle: undefined, cancelled: false };
    this.active.set(chatId, retry);

    const schedule = (n: number): void => {
      retry.handle = this.timers.setTimeout(() => run(n), this.config.intervalSeconds * 1000);
    };
    const finish = (): void => {
      if (this.active.get(chatId) === retry) this.active.delete(chatId);
    };
    const run = async (n: number): Promise<void> => {
      retry.handle = undefined;
      try {
        const outcome = await attempt({
          attempt: n,
          isLast: n >= this.config.maxAttempts,
          isCancelled: () => retry.cancelled,
        });
        if (retry.cancelled) return;
        if (outcome === "pending" && n < this.config.maxAttempts) schedule(n + 1);
        else finish();
      } catch (err) {
        logger.warn({ err, chatId }, "Live retry stopped after an error");
        finish();
      }
    };
    schedule(1);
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
