import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { StationId } from "@/core/domain/station/StationId";
import type { ServiceDate } from "@/core/domain/time/ServiceDate";
import type { TimeOfDay } from "@/core/domain/time/TimeOfDay";
import type { StationRun } from "./StationRun";
import type { TimetableRun } from "./TimetableRun";

/** Read side of the timetable: what runs when. Within one network only. */
export interface TimetableQuery {
  /**
   * Runs whose service is active on `serviceDate` (see `Schedule.isActiveOn`) that stop at
   * `origin` strictly after `after`, then later at `destination`. Ordered by departure.
   */
  runsBetween(
    origin: StationId,
    destination: StationId,
    serviceDate: ServiceDate,
    after: TimeOfDay,
  ): Promise<TimetableRun[]>;

  /**
   * Runs active on `serviceDate` that leave `station` (a later stop exists) strictly after `after`
   * and no later than `until`. Ordered by departure.
   */
  runsFrom(
    station: StationId,
    serviceDate: ServiceDate,
    after: TimeOfDay,
    until: TimeOfDay,
  ): Promise<StationRun[]>;

  hasServiceOn(network: NetworkId, serviceDate: ServiceDate): Promise<boolean>;
}
