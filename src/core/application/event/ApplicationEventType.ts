export enum ApplicationEventType {
  TRANSIT_DATA_IMPORTED = "transit_data.imported",
  TIMETABLE_UPDATED = "timetable.updated",
  TIMETABLE_UPDATE_FAILED = "timetable.update_failed",
  TIMETABLE_UPDATE_REJECTED = "timetable.update_rejected",
  TIMETABLE_EXPIRING = "timetable.expiring",
  LIVE_STATIONS_SYNCED = "live_stations.synced",
  LIVE_DEPARTURES_UNAVAILABLE = "live_departures.unavailable",
  LIVE_DEPARTURES_RECOVERED = "live_departures.recovered",
  LIVE_ROUTE_SWITCHED = "live_departures.route_switched",
  LIVE_SLOW_CHECK_COMPLETED = "live_departures.slow_check_completed",
}
