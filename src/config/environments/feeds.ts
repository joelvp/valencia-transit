// Plain http: www.metrovalencia.es serves an incomplete TLS chain (other projects bundle the missing
// intermediate by hand). The update checks the file before importing it.
export const METROVALENCIA_GTFS_URL =
  "http://www.metrovalencia.es/google_transit_feed/google_transit.zip";
