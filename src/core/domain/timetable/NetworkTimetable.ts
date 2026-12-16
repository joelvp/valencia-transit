import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { Station } from "@/core/domain/station/Station";
import type { Route } from "./Route";
import type { Schedule } from "./Schedule";
import type { Trip } from "./Trip";
import type { LinePresentation } from "./LinePresentation";

/** Everything one network publishes, as read from its source. */
export interface NetworkTimetable {
  network: NetworkId;
  stations: Station[];
  routes: Route[];
  schedules: Schedule[];
  trips: Trip[];
  /** How each line looks, by line code. Lines without an entry get no colour and their first route's transport type. */
  linePresentation?: Record<string, LinePresentation>;
}
