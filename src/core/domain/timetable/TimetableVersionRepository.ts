import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { TimetableVersion } from "./TimetableVersion";

/** History of imported timetable versions, per network. */
export interface TimetableVersionRepository {
  findLatest(network: NetworkId): Promise<TimetableVersion | null>;
  save(version: TimetableVersion): Promise<void>;
}
