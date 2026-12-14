#!/usr/bin/env bun
/**
 * Local test script for ResolveStation and GetNextDepartures use cases.
 *
 * Usage:
 *   bun run scripts/test-departures.ts "Xàtiva" "Colón"
 *   bun run scripts/test-departures.ts "Xàtiva" "Colón" 08:30
 *   bun run scripts/test-departures.ts "Xàtiva" "Colón" 2026-03-19
 *   bun run scripts/test-departures.ts "Xàtiva" "Colón" 2026-03-19 00:30
 *
 * Date/time (either, both, or neither) default to "now" — always resolved
 * in the first configured network's timezone (ServiceCalendar), never the machine's own.
 */

import "@/config/logger";
import { createContainer } from "@/adapters/container";
import type { ServiceCalendar } from "@/core/domain/time/ServiceCalendar";
import { GetNextDepartures } from "@/core/application/query/GetNextDepartures";
import { ResolveStation } from "@/core/application/query/ResolveStation";
import { initI18n, getT } from "@/adapters/in/telegram/i18n";
import { formatDepartures } from "@/adapters/in/telegram/handlers/formatters";
import { outcomeText } from "@/adapters/in/telegram/handlers/searchOutcome";
import { createLogger } from "@/config/logger";

const log = createLogger("test-departures");

const [originArg, destinationArg, ...rest] = process.argv.slice(2);

if (!originArg || !destinationArg) {
  log.error(
    "Usage: bun run scripts/test-departures.ts <origin> <destination> [YYYY-MM-DD] [HH:MM]",
  );
  process.exit(1);
}

function stripHtml(text: string): string {
  return text.replace(/<[^>]+>/g, "");
}

function parseDateTimeArgs(args: string[]): { dateArg?: string; timeArg?: string } {
  let dateArg: string | undefined;
  let timeArg: string | undefined;
  for (const arg of args) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(arg)) {
      dateArg = arg;
    } else if (/^\d{1,2}:\d{2}$/.test(arg)) {
      timeArg = arg;
    } else {
      log.error({ arg }, "Unrecognized argument. Expected YYYY-MM-DD and/or HH:MM");
      process.exit(1);
    }
  }
  return { dateArg, timeArg };
}

// Builds the requested civil date+time via ServiceCalendar — never the machine's own timezone.
function resolveNow(calendar: ServiceCalendar, dateArg?: string, timeArg?: string): Date {
  const nowReal = new Date();
  const dateStr = dateArg ?? calendar.serviceDateOf(nowReal).value;
  const timeStr = timeArg ? `${timeArg}:00` : calendar.timeOfDayOf(nowReal).value;
  const guess = new Date(`${dateStr}T${timeStr}Z`);
  const guessedAsZoned = new Date(
    `${calendar.serviceDateOf(guess).value}T${calendar.timeOfDayOf(guess).value}Z`,
  );
  const offsetMs = guessedAsZoned.getTime() - guess.getTime();
  return new Date(guess.getTime() - offsetMs);
}

const { dateArg, timeArg } = parseDateTimeArgs(rest);
await initI18n();
const t = getT("es");

const container = createContainer();
// The date/time arguments are read on the first network's clock.
const serviceCalendar = container.networkCatalog.all()[0]!.calendar();
const now = resolveNow(serviceCalendar, dateArg, timeArg);

const resolveStation = new ResolveStation(container.stationDirectory, container.eventBus);
const getNextDepartures = new GetNextDepartures(
  container.stationDirectory,
  container.lineCatalog,
  container.timetableQuery,
  container.networkCatalog,
  container.eventBus,
  container.publicConfig.liveDepartures.enabled ? container.liveDepartureProvider : undefined,
);

log.info(
  {
    origin: originArg,
    destination: destinationArg,
    queryDate: serviceCalendar.serviceDateOf(now).value,
    queryTime: serviceCalendar.timeOfDayOf(now).value,
  },
  "Searching departures",
);

try {
  const context = { channel: "cli" } as const;
  const origin = await resolveStation.execute(originArg, context);
  const destination = await resolveStation.execute(destinationArg, context);

  const unresolved = [
    { label: "origen", name: originArg, result: origin },
    { label: "destino", name: destinationArg, result: destination },
  ].find((r) => r.result.type !== "found");

  if (unresolved?.result.type === "ambiguous") {
    const names = unresolved.result.candidates.map((c) => c.name).join(", ");
    log.info(`🔍 Varias estaciones como ${unresolved.label}: ${names}`);
  } else if (unresolved) {
    log.error({ stationName: unresolved.name }, "Estación no encontrada");
  } else if (origin.type === "found" && destination.type === "found") {
    const result = await getNextDepartures.execute(
      origin.station.id,
      destination.station.id,
      now,
      context,
    );
    const message =
      result.type === "departures"
        ? formatDepartures(
            t,
            result.origin.name,
            result.destination.name,
            result.departures,
            result.firstTomorrow,
            result.lineId,
          )
        : outcomeText(t, result).text;
    log.info(stripHtml(message));
  }
} catch (err) {
  log.error({ err }, "Error inesperado");
} finally {
  // The use cases publish analytics fire-and-forget (by design — see
  // design-principles.md #8); give that in-flight write a moment to finish
  // before closing the pool, or it fails with CONNECTION_ENDED.
  await new Promise((resolve) => setTimeout(resolve, 100));
  await container.dispose();
}
