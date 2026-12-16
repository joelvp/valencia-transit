import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { LiveStation } from "./LiveStation";

export interface LiveStationCatalog {
  /** The network whose stations this provider serves. */
  readonly network: NetworkId;
  fetchAll(): Promise<LiveStation[]>;
}
