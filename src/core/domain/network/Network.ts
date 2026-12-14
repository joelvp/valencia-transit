import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";
import { ServiceCalendar } from "@/core/domain/time/ServiceCalendar";
import type { NetworkId } from "./NetworkId";

export class Network {
  private readonly serviceCalendar: ServiceCalendar;

  constructor(
    readonly id: NetworkId,
    readonly name: string,
    readonly timezone: string,
  ) {
    if (name.trim() === "") throw new InvalidArgumentError("Network name cannot be empty");
    try {
      new Intl.DateTimeFormat("en-GB", { timeZone: timezone });
    } catch {
      throw new InvalidArgumentError(`Network timezone "${timezone}" is not a valid IANA zone`);
    }
    this.serviceCalendar = new ServiceCalendar(timezone);
  }

  /** The network's civil clock: service dates and times of day are read in its timezone. */
  calendar(): ServiceCalendar {
    return this.serviceCalendar;
  }

  equals(other: Network): boolean {
    return this.id.equals(other.id);
  }
}
