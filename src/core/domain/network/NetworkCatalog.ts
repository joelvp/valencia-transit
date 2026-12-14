import type { Network } from "./Network";
import type { NetworkId } from "./NetworkId";

/** The networks this deployment serves. Synchronous: adapters build it from configuration. */
export interface NetworkCatalog {
  find(id: NetworkId): Network | null;
  all(): Network[];
}
