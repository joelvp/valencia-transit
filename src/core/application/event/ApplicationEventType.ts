export enum ApplicationEventType {
  TRANSIT_DATA_IMPORTED = "transit_data.imported",
  LIVE_STATIONS_SYNCED = "live_stations.synced",
  LIVE_DEPARTURES_UNAVAILABLE = "live_departures.unavailable",
  LIVE_DEPARTURES_RECOVERED = "live_departures.recovered",
  LIVE_ROUTE_SWITCHED = "live_departures.route_switched",
}
