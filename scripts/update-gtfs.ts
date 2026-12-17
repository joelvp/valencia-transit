#!/usr/bin/env bun
/**
 * Runs the automatic timetable update once: downloads each configured network's GTFS, imports it
 * if it changed and passes the checks, then re-links FGV station ids.
 * Usage: bun run update:gtfs [--network <id>]
 */

import "@/config/logger";
import { createContainer } from "@/adapters/container";
import { createTimetableUpdateJob } from "@/adapters/in/scheduler/createTimetableUpdateJob";
import { createLogger } from "@/config/logger";

const log = createLogger("update-gtfs");

async function main() {
  const args = process.argv.slice(2);
  const flag = args.indexOf("--network");
  const container = createContainer();

  try {
    const job =
      flag === -1
        ? createTimetableUpdateJob(container)
        : createTimetableUpdateJob(container, [args[flag + 1] ?? ""]);
    const outcomes = await job.runOnce();
    log.info(Object.fromEntries(outcomes), "Timetable update finished");
    const ok = [...outcomes.values()].every((o) => o === "imported" || o === "unchanged");
    process.exitCode = ok ? 0 : 1;
  } finally {
    await container.dispose();
  }
}

main();
