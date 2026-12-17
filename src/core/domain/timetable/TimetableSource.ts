import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { NetworkTimetable } from "./NetworkTimetable";

/** A downloaded timetable file, read only when it turns out to be new. */
export interface FetchedTimetable {
  /** Identifies the file's content: the same file always gives the same checksum. */
  readonly checksum: string;
  /** @throws TimetableSourceError when the file can't be read. */
  read(): NetworkTimetable;
}

/** Where a network publishes its timetable. */
export interface TimetableSource {
  /** @throws TimetableSourceError when the file can't be downloaded. */
  fetch(network: NetworkId): Promise<FetchedTimetable>;
}
