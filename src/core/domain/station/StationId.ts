import { NetworkScopedId } from "@/core/domain/network/NetworkScopedId";
import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";
import type { NetworkId } from "@/core/domain/network/NetworkId";

export class StationId extends NetworkScopedId {
  static of(network: NetworkId, code: string): StationId {
    return new StationId(network, code);
  }

  /** Like `parse`, but null when malformed. */
  static tryParse(value: string): StationId | null {
    try {
      return StationId.parse(value);
    } catch (error) {
      if (error instanceof InvalidArgumentError) return null;
      throw error;
    }
  }

  /** Parses the serialised `<network>:<code>` form. Throws InvalidArgumentError when malformed. */
  static parse(value: string): StationId {
    const [network, code] = NetworkScopedId.split("StationId", value);
    return new StationId(network, code);
  }
}
