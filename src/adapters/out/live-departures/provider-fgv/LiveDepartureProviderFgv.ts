import type {
  LiveDepartureProvider,
  LiveLookupUrgency,
} from "@/core/domain/live/LiveDepartureProvider";
import { LiveArrival } from "@/core/domain/live/LiveArrival";
import { LineId } from "@/core/domain/line/LineId";
import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { LiveStationLinkRepository } from "@/core/domain/live/LiveStationLinkRepository";
import type { StationId } from "@/core/domain/station/StationId";
import { LiveSourceDownError } from "@/core/domain/error/LiveSourceDownError";
import type { FgvApiClient, FgvPrevisionResponse } from "./FgvApiClient";

/** Fetches previsiones; `isDown` (optional) = the health monitor confirmed an outage on the route in use. */
export type FgvLiveClient = Pick<FgvApiClient, "fetchPrevisiones"> & { isDown?(): boolean };

/** LiveDepartureProvider backed by FGV's app API — see ./NOTES.md. */
export class LiveDepartureProviderFgv implements LiveDepartureProvider {
  constructor(
    private readonly network: NetworkId,
    private readonly links: LiveStationLinkRepository,
    private readonly client: FgvLiveClient,
    /** Deadline of a `background` lookup; an `interactive` one uses the client's own. */
    private readonly backgroundTimeoutMs: number,
  ) {}

  async findLiveArrivals(
    stationId: StationId,
    now: Date,
    urgency: LiveLookupUrgency = "interactive",
  ): Promise<LiveArrival[]> {
    // FGV returns seconds-remaining directly; `now` is unused here.
    void now;
    const liveId = await this.links.findLiveId(stationId);
    if (liveId === null) return [];

    const deadline =
      urgency === "background" ? AbortSignal.timeout(this.backgroundTimeoutMs) : undefined;
    let data: FgvPrevisionResponse;
    try {
      data = await this.client.fetchPrevisiones(Number(liveId), deadline);
    } catch (error) {
      if (this.client.isDown?.()) throw new LiveSourceDownError(this.network.value, error);
      throw error;
    }
    return this.toLiveArrivals(data);
  }

  /** No FGV vocabulary (seconds, previsiones, vehicle) leaks past this point. */
  private toLiveArrivals(data: FgvPrevisionResponse): LiveArrival[] {
    const arrivals: LiveArrival[] = [];
    for (const group of data.previsiones ?? []) {
      for (const train of group.trains ?? []) {
        const lineNumber = train.line_id ?? group.line_id ?? group.line;
        if (lineNumber === undefined || lineNumber === null) continue;

        arrivals.push(
          new LiveArrival(
            LineId.of(this.network, String(lineNumber)),
            train.destino ?? null,
            train.seconds / 60,
          ),
        );
      }
    }
    return arrivals;
  }
}
