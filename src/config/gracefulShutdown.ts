import { logger } from "@/config/logger";

export type ShutdownStep = { name: string; run: () => Promise<unknown> | unknown };

interface ShutdownOptions {
  timeoutMs?: number;
  exit?: (code: number) => void;
}

/** Runs the steps in order once on SIGTERM/SIGINT; returns the handler for testing. */
export function registerGracefulShutdown(
  steps: ShutdownStep[],
  { timeoutMs = 10_000, exit = (code) => process.exit(code) }: ShutdownOptions = {},
): (signal: string) => Promise<void> {
  let shuttingDown = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Shutting down");

    setTimeout(() => {
      logger.error("Shutdown timed out, forcing exit");
      exit(1);
    }, timeoutMs).unref();

    for (const step of steps) {
      try {
        await step.run();
      } catch (err) {
        logger.error({ err, step: step.name }, "Shutdown step failed");
      }
    }
    logger.info("Shutdown complete");
    exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
  return shutdown;
}
