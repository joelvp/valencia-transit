import { createHash } from "node:crypto";
import { TimetableSourceError } from "@/core/domain/error/TimetableSourceError";
import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { FetchedTimetable, TimetableSource } from "@/core/domain/timetable/TimetableSource";
import { createLogger } from "@/config/logger";
import { GtfsParser } from "./GtfsParser";

const log = createLogger("GtfsHttpTimetableSource");

const USER_AGENT = "ValenciaTransitBot/1.0 (+https://github.com/joelvp/valencia-transit)";
// Every ZIP file starts with the local file header signature "PK\x03\x04".
const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];

export type DownloadFetch = (url: string, init?: Parameters<typeof fetch>[1]) => Promise<Response>;

export interface DownloadOptions {
  attempts: number;
  retryDelayMs: number;
  timeoutMs: number;
}

/** Downloads each network's static GTFS ZIP from the URL in public config. */
export class GtfsHttpTimetableSource implements TimetableSource {
  constructor(
    private readonly feedUrls: ReadonlyMap<string, string>,
    private readonly options: DownloadOptions,
    private readonly fetchFn: DownloadFetch = fetch,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((resolve) => setTimeout(resolve, ms)),
    private readonly parser = new GtfsParser(),
  ) {}

  async fetch(network: NetworkId): Promise<FetchedTimetable> {
    const url = this.feedUrls.get(network.value);
    if (!url) throw new TimetableSourceError(network.value, "no GTFS feed URL configured");

    const zip = await this.download(network, url);
    const checksum = createHash("sha256").update(zip).digest("hex");
    return {
      checksum,
      read: () => {
        try {
          return this.parser.parse(zip, network);
        } catch (error) {
          throw new TimetableSourceError(network.value, messageOf(error));
        }
      },
    };
  }

  private async download(network: NetworkId, url: string): Promise<Buffer> {
    let lastError = "";
    for (let attempt = 1; attempt <= this.options.attempts; attempt++) {
      try {
        return await this.downloadOnce(url);
      } catch (error) {
        lastError = messageOf(error);
        log.warn({ network: network.value, attempt, err: error }, "GTFS download failed");
        if (attempt < this.options.attempts) await this.sleep(this.options.retryDelayMs);
      }
    }
    throw new TimetableSourceError(
      network.value,
      `download failed after ${this.options.attempts} attempts: ${lastError}`,
    );
  }

  private async downloadOnce(url: string): Promise<Buffer> {
    const response = await this.fetchFn(url, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(this.options.timeoutMs),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = Buffer.from(await response.arrayBuffer());
    if (!ZIP_SIGNATURE.every((byte, i) => body[i] === byte)) {
      throw new Error(`not a ZIP file (${body.length} bytes)`);
    }
    return body;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
