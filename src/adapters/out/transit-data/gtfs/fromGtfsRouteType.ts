import { TransportType } from "@/core/domain/network/TransportType";

/** GTFS route_type: 0 tram, 1 metro, 2 rail, 3 bus. Anything else is treated as metro. */
export function fromGtfsRouteType(routeType: string): TransportType {
  switch (routeType) {
    case "0":
      return TransportType.TRAM;
    case "1":
      return TransportType.METRO;
    case "2":
      return TransportType.TRAIN;
    case "3":
      return TransportType.BUS;
    default:
      return TransportType.METRO;
  }
}
