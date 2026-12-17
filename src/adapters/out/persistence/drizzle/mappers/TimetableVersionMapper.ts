import { NetworkId } from "@/core/domain/network/NetworkId";
import { ServiceDate } from "@/core/domain/time/ServiceDate";
import { ServicePeriod } from "@/core/domain/timetable/ServicePeriod";
import { TimetableVersion } from "@/core/domain/timetable/TimetableVersion";

type TimetableVersionRow = {
  feedId: string;
  checksum: string;
  validFrom: string;
  validTo: string;
  stations: number;
  routes: number;
  trips: number;
  importedAt: Date;
};

export const TimetableVersionMapper = {
  toDomain(row: TimetableVersionRow): TimetableVersion {
    return new TimetableVersion(
      new NetworkId(row.feedId),
      row.checksum,
      new ServicePeriod(new ServiceDate(row.validFrom), new ServiceDate(row.validTo)),
      { stations: row.stations, routes: row.routes, trips: row.trips },
      row.importedAt,
    );
  },

  toPersistence(version: TimetableVersion): TimetableVersionRow {
    return {
      feedId: version.network.value,
      checksum: version.checksum,
      validFrom: version.servicePeriod.from.value,
      validTo: version.servicePeriod.to.value,
      ...version.size,
      importedAt: version.importedAt,
    };
  },
};
