import { NetworkScopedId } from "@/core/domain/network/NetworkScopedId";
import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";
import type { NetworkId } from "@/core/domain/network/NetworkId";

export class LineId extends NetworkScopedId {
  static of(network: NetworkId, code: string): LineId {
    return new LineId(network, code);
  }

  /** Like `parse`, but null when malformed. */
  static tryParse(value: string): LineId | null {
    try {
      return LineId.parse(value);
    } catch (error) {
      if (error instanceof InvalidArgumentError) return null;
      throw error;
    }
  }

  /** Parses the serialised `<network>:<code>` form. Throws InvalidArgumentError when malformed. */
  static parse(value: string): LineId {
    const [network, code] = NetworkScopedId.split("LineId", value);
    return new LineId(network, code);
  }
}
