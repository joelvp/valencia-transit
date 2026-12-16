import { Route } from "@/core/domain/timetable/Route";
import { RouteId } from "@/core/domain/timetable/RouteId";
import { RouteStation } from "@/core/domain/timetable/RouteStation";
import { LineId } from "@/core/domain/line/LineId";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { StationId } from "@/core/domain/station/StationId";
import { TransportType } from "@/core/domain/network/TransportType";

type RouteRow = {
  id: string;
  feedId: string;
  transportType: string;
  lineId: string | null;
};

type RouteStationRow = {
  stationId: string;
};

type RouteInsert = {
  id: string;
  feedId: string;
  transportType: string;
  lineId: string | null;
};

type RouteStationInsert = {
  routeId: string;
  stationId: string;
  feedId: string;
};

export type RoutePersistenceResult = {
  route: RouteInsert;
  stations: RouteStationInsert[];
};

export const RouteMapper = {
  toDomain(row: RouteRow, lineId: string, stationRows: RouteStationRow[]): Route {
    const network = new NetworkId(row.feedId);
    return new Route(
      new RouteId(row.id),
      LineId.of(network, row.lineId ?? lineId),
      stationRows.map((s) => new RouteStation(StationId.of(network, s.stationId))),
      new TransportType(row.transportType),
    );
  },

  toPersistence(route: Route): RoutePersistenceResult {
    const feedId = route.lineId.network.value;
    return {
      route: {
        id: route.id.value,
        feedId,
        transportType: route.transportType.value,
        lineId: route.lineId.code,
      },
      stations: route.stations.map((s) => ({
        routeId: route.id.value,
        stationId: s.stationId.code,
        feedId,
      })),
    };
  },
};
