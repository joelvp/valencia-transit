import { TransportType } from "@/core/domain/network/TransportType";
import type { LinePresentation } from "@/core/domain/timetable/LinePresentation";

/**
 * Per-network presentation by line code. Wins over the feed: Metrovalencia's `route_color` is
 * unreliable (shared track segments carry the adjacent line's colour).
 */
export const NETWORK_OVERRIDES: Record<string, Record<string, Required<LinePresentation>>> = {
  metrovalencia: {
    "1": { color: "FEC601", transportType: TransportType.METRO },
    "2": { color: "E60096", transportType: TransportType.METRO },
    "3": { color: "DD052C", transportType: TransportType.METRO },
    "4": { color: "014A99", transportType: TransportType.TRAM },
    "5": { color: "008F71", transportType: TransportType.METRO },
    "6": { color: "8884BF", transportType: TransportType.TRAM },
    "7": { color: "F28D01", transportType: TransportType.METRO },
    "8": { color: "82CEE6", transportType: TransportType.TRAM },
    "9": { color: "B8804F", transportType: TransportType.METRO },
    "10": { color: "B7DD79", transportType: TransportType.TRAM },
  },
};

/** Override first; otherwise the feed's `route_color` if it is a valid hex; otherwise no colour. */
export function presentationFor(
  network: string,
  lineCode: string,
  feedColor: string | undefined,
): LinePresentation {
  const override = NETWORK_OVERRIDES[network]?.[lineCode];
  if (override) return override;
  const color = feedColor && /^[0-9A-Fa-f]{6}$/.test(feedColor) ? feedColor.toUpperCase() : null;
  return { color };
}
