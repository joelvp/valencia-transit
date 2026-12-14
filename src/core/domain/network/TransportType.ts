import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";

const VALID_TYPES = ["metro", "tram", "bus", "train"] as const;
type TransportTypeValue = (typeof VALID_TYPES)[number];

export class TransportType {
  readonly value: TransportTypeValue;

  constructor(value: string) {
    if (!VALID_TYPES.includes(value as TransportTypeValue)) {
      throw new InvalidArgumentError(
        `Invalid transport type "${value}". Must be one of: ${VALID_TYPES.join(", ")}`,
      );
    }
    this.value = value as TransportTypeValue;
  }

  equals(other: TransportType): boolean {
    return this.value === other.value;
  }

  static readonly METRO = new TransportType("metro");
  static readonly TRAM = new TransportType("tram");
  static readonly BUS = new TransportType("bus");
  static readonly TRAIN = new TransportType("train");
}
