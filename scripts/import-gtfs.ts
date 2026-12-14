import "@/config/logger";
import { createContainer } from "@/adapters/container";
import { GtfsParser } from "@/adapters/out/transit-data/gtfs/GtfsParser";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";
import { ImportTransitData } from "@/core/application/import/ImportTransitData";
import { createLogger } from "@/config/logger";

const log = createLogger("import-gtfs");

const NETWORK_ALIASES: Array<{ pattern: RegExp; networkId: string }> = [
  { pattern: /metro.?valencia/i, networkId: "metrovalencia" },
];

function deriveNetworkId(filePath: string): string {
  const filename = filePath.split(/[/\\]/).pop() ?? filePath;
  const withoutExt = filename.replace(/\.[^/.]+$/, "");

  for (const { pattern, networkId } of NETWORK_ALIASES) {
    if (pattern.test(withoutExt)) return networkId;
  }

  return withoutExt;
}

/** `<zip> [--network <id>]`; the network defaults to one derived from the file name. */
function parseArgs(args: string[]): { zipPath?: string; networkArg?: string } {
  const flag = args.indexOf("--network");
  const networkArg = flag === -1 ? undefined : args[flag + 1];
  const positional = args.filter((_, i) => flag === -1 || (i !== flag && i !== flag + 1));
  return { zipPath: positional[0], networkArg };
}

async function main() {
  const { zipPath, networkArg } = parseArgs(process.argv.slice(2));

  if (!zipPath) {
    log.error(
      "No GTFS ZIP file path provided. Usage: bun run scripts/import-gtfs.ts <path-to-gtfs-zip> [--network <id>]",
    );
    process.exit(1);
  }

  let network: NetworkId;
  try {
    network = new NetworkId(networkArg ?? deriveNetworkId(zipPath));
  } catch (error) {
    if (!(error instanceof InvalidArgumentError)) throw error;
    log.error({ err: error }, "Pass a valid network id with --network <id>");
    process.exit(1);
  }

  log.info({ zipPath, network: network.value }, "Starting GTFS import");

  const container = createContainer();

  try {
    log.info("Parsing GTFS file...");
    const timetable = new GtfsParser().parse(zipPath, network);

    const importUseCase = new ImportTransitData(
      container.timetableStore,
      container.networkCatalog,
      container.eventBus,
    );
    const result = await importUseCase.execute(timetable);

    if (result.type === "unknown_network") {
      const known = container.networkCatalog
        .all()
        .map((n) => n.id.value)
        .join(", ");
      log.error(
        { network: result.network },
        `Unknown network. Declared in public config: ${known}. Use --network <id> or add it to src/config/environments/.`,
      );
      process.exit(1);
    }

    log.info(result.summary, "Import completed successfully");
  } catch (error) {
    if (error instanceof Error) {
      log.error({ err: error }, "Import failed");

      if (error.message.includes("ENOENT") || error.message.includes("no such file")) {
        log.error("Hint: Make sure the file path is correct and the file exists.");
      } else if (error.message.includes("Missing required GTFS file")) {
        log.error(
          "Hint: The GTFS ZIP file is missing required files (stops.txt, routes.txt, etc.).",
        );
      }
    } else {
      log.error({ err: error }, "Import failed with unknown error");
    }

    process.exit(1);
  } finally {
    await container.dispose();
  }
}

main();
