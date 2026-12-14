import { Station } from "@/core/domain/station/Station";
import { StationId } from "@/core/domain/station/StationId";
import { StationName } from "@/core/domain/station/StationName";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { StationLocation } from "@/core/domain/station/StationLocation";
import { TransportType } from "@/core/domain/network/TransportType";

type StationRow = {
  id: string;
  feedId: string;
  name: string;
  latitude: number;
  longitude: number;
  transportTypes: string[] | null;
};

type StationInsert = {
  id: string;
  feedId: string;
  name: string;
  latitude: number;
  longitude: number;
  transportTypes: string[] | null;
};

export const StationMapper = {
  toDomain(row: StationRow): Station {
    const location = new StationLocation(row.latitude, row.longitude);
    const transportTypes = (row.transportTypes ?? []).map((s) => new TransportType(s));
    return new Station(
      StationId.of(new NetworkId(row.feedId), row.id),
      new StationName(row.name),
      location,
      transportTypes,
    );
  },

  toPersistence(station: Station): StationInsert {
    const types = station.transportTypes.map((t) => t.value);
    return {
      id: station.id.code,
      feedId: station.id.network.value,
      name: station.name.value,
      latitude: station.location.latitude,
      longitude: station.location.longitude,
      transportTypes: types.length > 0 ? types : null,
    };
  },
};
