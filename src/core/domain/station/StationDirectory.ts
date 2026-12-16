import type { Station } from "./Station";
import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { StationId } from "./StationId";

/** Read side: the stations users can pick, across every network. */
export interface StationDirectory {
  findById(id: StationId): Promise<Station | null>;
  /** Exact name match; several stations when different networks share a name. */
  findByName(name: string): Promise<Station[]>;
  searchByName(query: string): Promise<Station[]>;
  findAll(): Promise<Station[]>;
  findByNetwork(network: NetworkId): Promise<Station[]>;
}
