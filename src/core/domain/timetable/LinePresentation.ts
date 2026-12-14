import type { TransportType } from "@/core/domain/network/TransportType";

/** What a source says about how a line is shown. */
export interface LinePresentation {
  /** Hex without "#". */
  color: string | null;
  transportType?: TransportType;
}
