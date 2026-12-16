import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";
import { NetworkId } from "./NetworkId";

/** An id unique across networks: the network plus the code the network itself uses. */
export abstract class NetworkScopedId {
  /** Serialised form, `<network>:<code>`. */
  readonly value: string;

  constructor(
    readonly network: NetworkId,
    readonly code: string,
  ) {
    if (code.trim() === "") {
      throw new InvalidArgumentError(`${this.constructor.name} code cannot be empty`);
    }
    this.value = `${network.value}:${code}`;
  }

  equals(other: NetworkScopedId): boolean {
    return this.value === other.value;
  }

  toString(): string {
    return this.value;
  }

  /** Splits on the first ":" only: codes may contain one. */
  protected static split(kind: string, raw: string): [NetworkId, string] {
    const separator = raw.indexOf(":");
    if (separator === -1) {
      throw new InvalidArgumentError(`${kind} must be "<network>:<code>", got "${raw}"`);
    }
    return [new NetworkId(raw.slice(0, separator)), raw.slice(separator + 1)];
  }
}
