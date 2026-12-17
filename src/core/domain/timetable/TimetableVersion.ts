import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { ServiceDate } from "@/core/domain/time/ServiceDate";
import type { ServicePeriod } from "./ServicePeriod";
import type { TimetableSize } from "./TimetableSize";

/** A published timetable that was imported, identified by the checksum of its source file. */
export class TimetableVersion {
  constructor(
    readonly network: NetworkId,
    readonly checksum: string,
    readonly servicePeriod: ServicePeriod,
    readonly size: TimetableSize,
    readonly importedAt: Date,
  ) {}

  isSameSourceAs(checksum: string): boolean {
    return this.checksum === checksum;
  }

  /** True when fewer than `warningDays` service days are left after today. */
  expiresWithin(today: ServiceDate, warningDays: number): boolean {
    return this.servicePeriod.daysLeftAfter(today) < warningDays;
  }
}
