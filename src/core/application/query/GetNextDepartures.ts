import type { UsageContext } from "@/core/application/analytics/UsageContext";
import type { SearchMode } from "@/core/application/analytics/SearchMode";
import { DepartureSearched } from "@/core/application/analytics/DepartureSearched";
import { DepartureSearchFailed } from "@/core/application/analytics/DepartureSearchFailed";
import type { DepartureSearchFailureReason } from "@/core/application/analytics/DepartureSearchFailed";
import type { EventBus } from "@/core/application/event/EventBus";
import { LiveSourceDownError } from "@/core/domain/error/LiveSourceDownError";
import { DepartureBoard } from "@/core/domain/departure/DepartureBoard";
import type { Departure } from "@/core/domain/departure/Departure";
import { LineAttribution } from "@/core/domain/departure/LineAttribution";
import { LineRef } from "@/core/domain/departure/LineRef";
import { ScheduledRun } from "@/core/domain/departure/ScheduledRun";
import type { Line } from "@/core/domain/line/Line";
import type { LineCatalog } from "@/core/domain/line/LineCatalog";
import type { LiveArrival } from "@/core/domain/live/LiveArrival";
import type {
  LiveDepartureProvider,
  LiveLookupUrgency,
} from "@/core/domain/live/LiveDepartureProvider";
import type { NetworkCatalog } from "@/core/domain/network/NetworkCatalog";
import { StationId } from "@/core/domain/station/StationId";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";
import type { TimetableQuery } from "@/core/domain/timetable/TimetableQuery";
import type { TimetableRun } from "@/core/domain/timetable/TimetableRun";
import { logger } from "@/config/logger";
import { toDepartureView, type DepartureView } from "./DepartureView";
import { toStationView, type StationView } from "./StationView";

export interface SearchOptions extends UsageContext {
  mode?: SearchMode;
}

export type GetNextDeparturesResult =
  | {
      type: "departures";
      origin: StationView;
      destination: StationView;
      departures: DepartureView[];
      firstTomorrow: DepartureView | null;
      lineId: string | null;
      timezone: string;
      searchedAt: Date;
      /** The live source is confirmed down (not a one-off failure): times are scheduled only. */
      liveDown: boolean;
      /** The live source answered: with no live departures, these trains are still too far ahead. */
      liveAnswered: boolean;
    }
  | {
      type: "no_more_today";
      origin: StationView;
      destination: StationView;
      firstTomorrow: DepartureView | null;
      lineId: string | null;
      timezone: string;
    }
  | { type: "not_connected"; origin: StationView; destination: StationView }
  | { type: "no_service"; origin: StationView; destination: StationView }
  | { type: "no_active_service"; date: string }
  | { type: "station_not_found"; stationId: string };

export class GetNextDepartures {
  constructor(
    private readonly stationDirectory: StationDirectory,
    private readonly lineCatalog: LineCatalog,
    private readonly timetableQuery: TimetableQuery,
    private readonly networkCatalog: NetworkCatalog,
    private readonly eventBus: EventBus,
    private readonly liveDepartureProvider?: LiveDepartureProvider,
    private readonly board: DepartureBoard = new DepartureBoard(),
  ) {}

  async execute(
    originId: string,
    destinationId: string,
    now: Date,
    options: SearchOptions,
  ): Promise<GetNextDeparturesResult> {
    const { mode = "command", ...context } = options;
    const fail = (
      reason: DepartureSearchFailureReason,
      originStationId?: string,
      destinationStationId?: string,
    ): void =>
      void this.eventBus.publish(
        new DepartureSearchFailed(reason, mode, context, originStationId, destinationStationId),
      );

    const originKey = StationId.tryParse(originId);
    const destinationKey = StationId.tryParse(destinationId);
    const [origin, destination] = await Promise.all([
      originKey ? this.stationDirectory.findById(originKey) : null,
      destinationKey ? this.stationDirectory.findById(destinationKey) : null,
    ]);
    const network = origin && this.networkCatalog.find(origin.network);
    if (!origin || !destination || !network) {
      fail("station_not_found", origin?.id.value, destination?.id.value);
      return {
        type: "station_not_found",
        stationId: !origin || !network ? originId : destinationId,
      };
    }
    const originView = toStationView(origin);
    const destinationView = toStationView(destination);

    if (!origin.network.equals(destination.network)) {
      fail("not_connected", origin.id.value, destination.id.value);
      return { type: "not_connected", origin: originView, destination: destinationView };
    }

    const calendar = network.calendar();
    const today = calendar.serviceDateOf(now);
    if (!(await this.timetableQuery.hasServiceOn(origin.network, today))) {
      fail("no_active_service", origin.id.value, destination.id.value);
      return { type: "no_active_service", date: today.value };
    }

    const currentTime = calendar.timeOfDayOf(now);
    const crossoverTime = TimeOfDay.of(
      currentTime.hours + 24,
      currentTime.minutes,
      currentTime.seconds,
    );
    // Yesterday's service may still have pending post-midnight (24:xx) departures.
    const [todayRuns, crossoverRuns, servingLines] = await Promise.all([
      this.timetableQuery.runsBetween(origin.id, destination.id, today, currentTime),
      this.timetableQuery.runsBetween(origin.id, destination.id, today.previous(), crossoverTime),
      this.lineCatalog.servingBoth(origin.id, destination.id),
    ]);
    const lineId = servingLines[0]?.id.code ?? null;

    const tomorrow = today.next();
    const firstTomorrowOf = async (): Promise<Departure | null> => {
      const runs = await this.timetableQuery.runsBetween(
        origin.id,
        destination.id,
        tomorrow,
        new TimeOfDay("00:00:00"),
      );
      return this.board.firstOf(runs.map((r) => toScheduledRun(r, servingLines)));
    };

    if (todayRuns.length + crossoverRuns.length === 0) {
      const [firstTomorrow, serviceTomorrow] = await Promise.all([
        firstTomorrowOf(),
        this.timetableQuery.hasServiceOn(origin.network, tomorrow),
      ]);
      const reason = DepartureBoard.whenEmpty({
        servesBothStations: servingLines.length > 0,
        firstTomorrow,
        serviceTomorrow,
      });
      fail(reason, origin.id.value, destination.id.value);
      if (reason === "not_connected" || reason === "no_service") {
        return { type: reason, origin: originView, destination: destinationView };
      }
      return {
        type: "no_more_today",
        origin: originView,
        destination: destinationView,
        firstTomorrow: firstTomorrow ? toDepartureView(firstTomorrow) : null,
        lineId,
        timezone: network.timezone,
      };
    }

    const { live, liveDown, liveAnswered } = await this.tryLiveArrivals(
      origin.id,
      now,
      mode === "auto_refresh" ? "background" : "interactive",
    );
    const departures = this.board.build({
      today: todayRuns.map((r) => toScheduledRun(r, servingLines)),
      crossover: crossoverRuns.map((r) => toScheduledRun(r, servingLines)),
      live,
      servingLines: servingLines.map((l) => new LineRef(l.id, l.color)),
      now: currentTime,
    });

    void this.eventBus.publish(
      new DepartureSearched(
        origin.id.value,
        destination.id.value,
        departures.length,
        DepartureBoard.sourceOf(departures),
        mode,
        context,
      ),
    );

    const firstTomorrow =
      departures.length < this.board.maxDepartures ? await firstTomorrowOf() : null;

    return {
      type: "departures",
      origin: originView,
      destination: destinationView,
      departures: departures.map(toDepartureView),
      firstTomorrow: firstTomorrow ? toDepartureView(firstTomorrow) : null,
      lineId,
      timezone: network.timezone,
      searchedAt: now,
      liveDown,
      liveAnswered,
    };
  }

  /** Live data is optional: any failure falls back to scheduled-only. */
  private async tryLiveArrivals(
    originId: StationId,
    now: Date,
    urgency: LiveLookupUrgency,
  ): Promise<{ live: LiveArrival[]; liveDown: boolean; liveAnswered: boolean }> {
    if (!this.liveDepartureProvider) return { live: [], liveDown: false, liveAnswered: false };
    try {
      return {
        live: await this.liveDepartureProvider.findLiveArrivals(originId, now, urgency),
        liveDown: false,
        liveAnswered: true,
      };
    } catch (error) {
      logger.warn(
        { originId: originId.value, err: error instanceof Error ? error.message : String(error) },
        "Live departures failed, falling back to scheduled",
      );
      return {
        live: [],
        liveDown: error instanceof LiveSourceDownError,
        liveAnswered: false,
      };
    }
  }
}

function toScheduledRun(run: TimetableRun, servingLines: Line[]): ScheduledRun {
  return ScheduledRun.fromTimetableRun(run, LineAttribution.of(run.routeLineId, servingLines));
}
