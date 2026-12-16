import type { NetworkConfig } from "@/config/environments";
import { Network } from "@/core/domain/network/Network";
import { NetworkId } from "@/core/domain/network/NetworkId";
import type { NetworkCatalog } from "@/core/domain/network/NetworkCatalog";

/** The networks declared in public config. */
export class NetworkCatalogConfig implements NetworkCatalog {
  private readonly networks: Network[];

  constructor(configs: NetworkConfig[]) {
    this.networks = configs.map((c) => new Network(new NetworkId(c.id), c.name, c.timezone));
  }

  find(id: NetworkId): Network | null {
    return this.networks.find((n) => n.id.equals(id)) ?? null;
  }

  all(): Network[] {
    return [...this.networks];
  }
}
