import type { UsageContext } from "@/core/application/analytics/UsageContext";
import {
  StationBoardViewed,
  type StationBoardMode,
} from "@/core/application/analytics/StationBoardViewed";
import type { EventBus } from "@/core/application/event/EventBus";
import { LiveSourceDownError } from "@/core/domain/error/LiveSourceDownError";
import type { BoardDirection } from "@/core/domain/departure/BoardDirection";
import { DepartureBoard } from "@/core/domain/departure/DepartureBoard";
import { LineAttribution } from "@/core/domain/departure/LineAttribution";
import { LineRef } from "@/core/domain/departure/LineRef";
import { ScheduledRun } from "@/core/domain/departure/ScheduledRun";
import { StationBoard } from "@/core/domain/departure/StationBoard";
import type { Line } from "@/core/domain/line/Line";
import type { LineCatalog } from "@/core/domain/line/LineCatalog";
import type { LiveArrival } from "@/core/domain/live/LiveArrival";
import type { LiveDepartureProvider } from "@/core/domain/live/LiveDepartureProvider";
import type { NetworkCatalog } from "@/core/domain/network/NetworkCatalog";
import { StationId } from "@/core/domain/station/StationId";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";
import type { StationRun } from "@/core/domain/timetable/StationRun";
import type { TimetableQuery } from "@/core/domain/timetable/TimetableQuery";
import { logger } from "@/config/logger";
import { toDepartureView, type DepartureView } from "./DepartureView";
import { toStationView, type StationView } from "./StationView";

export interface StationBoardOptions extends UsageContext {
  mode?: StationBoardMode;
}

export interface DirectionView {
  line: DepartureView["line"];
  headsign: string | null;
  departures: DepartureView[];
}

export type GetStationDeparturesResult =
  | {
      type: "departures";
      station: StationView;
      directions: DirectionView[];
      windowMinutes: number;
      timezone: string;
      searchedAt: Date;
      /** The live source is confirmed down (not a one-off failure): times are scheduled only. */
      liveDown: boolean;
    }
  | { type: "no_departures"; station: StationView; windowMinutes: number }
  | { type: "no_active_service"; date: string }
  | { type: "station_not_found"; stationId: string };

/** Every line and direction leaving a station in the next `windowMinutes`, live when available. */
export class GetStationDepartures {
  constructor(
    private readonly stationDirectory: StationDirectory,
    private readonly lineCatalog: LineCatalog,
    private readonly timetableQuery: TimetableQuery,
    private readonly networkCatalog: NetworkCatalog,
    private readonly eventBus: EventBus,
    private readonly liveDepartureProvider?: LiveDepartureProvider,
    private readonly board: StationBoard = new StationBoard(),
    readonly windowMinutes: number = 90,
  ) {}

  async execute(
    stationId: string,
    now: Date,
    options: StationBoardOptions,
  ): Promise<GetStationDeparturesResult> {
    const { mode = "open", ...context } = options;
    const key = StationId.tryParse(stationId);
    const station = key ? await this.stationDirectory.findById(key) : null;
    const network = station && this.networkCatalog.find(station.network);
    if (!station || !network) return { type: "station_not_found", stationId };
    const stationView = toStationView(station);

    const calendar = network.calendar();
    const today = calendar.serviceDateOf(now);
    if (!(await this.timetableQuery.hasServiceOn(station.network, today))) {
      return { type: "no_active_service", date: today.value };
    }

    const currentTime = calendar.timeOfDayOf(now);
    const crossoverTime = TimeOfDay.of(
      currentTime.hours + 24,
      currentTime.minutes,
      currentTime.seconds,
    );
    // Yesterday's service may still have pending post-midnight (24:xx) departures.
    const [todayRuns, crossoverRuns, lines] = await Promise.all([
      this.timetableQuery.runsFrom(
        station.id,
        today,
        currentTime,
        currentTime.plusMinutes(this.windowMinutes),
      ),
      this.timetableQuery.runsFrom(
        station.id,
        today.previous(),
        crossoverTime,
        crossoverTime.plusMinutes(this.windowMinutes),
      ),
      this.lineCatalog.servingStation(station.id),
    ]);

    if (todayRuns.length + crossoverRuns.length === 0) {
      this.publish(stationView.id, [], mode, context);
      return { type: "no_departures", station: stationView, windowMinutes: this.windowMinutes };
    }

    const { live, liveDown } = await this.tryLiveArrivals(station.id, now);
    const directions = this.board.build({
      today: todayRuns.map((r) => toScheduledRun(r, lines)),
      crossover: crossoverRuns.map((r) => toScheduledRun(r, lines)),
      live,
      servingLines: lines.map((l) => new LineRef(l.id, l.color)),
      now: currentTime,
    });
    this.publish(stationView.id, directions, mode, context);

    return {
      type: "departures",
      station: stationView,
      directions: directions.map(toDirectionView),
      windowMinutes: this.windowMinutes,
      timezone: network.timezone,
      searchedAt: now,
      liveDown,
    };
  }

  private publish(
    stationId: string,
    directions: BoardDirection[],
    mode: StationBoardMode,
    context: UsageContext,
  ): void {
    const departures = directions.flatMap((d) => d.departures);
    const source = departures.length > 0 ? DepartureBoard.sourceOf(departures) : null;
    void this.eventBus.publish(
      new StationBoardViewed(stationId, directions.length, source, mode, context),
    );
  }

  /** Live data is optional: any failure falls back to scheduled-only. */
  private async tryLiveArrivals(
    stationId: StationId,
    now: Date,
  ): Promise<{ live: LiveArrival[]; liveDown: boolean }> {
    if (!this.liveDepartureProvider) return { live: [], liveDown: false };
    try {
      return {
        live: await this.liveDepartureProvider.findLiveArrivals(stationId, now),
        liveDown: false,
      };
    } catch (error) {
      logger.warn(
        { stationId: stationId.value, err: error instanceof Error ? error.message : String(error) },
        "Live departures failed, falling back to scheduled",
      );
      return { live: [], liveDown: error instanceof LiveSourceDownError };
    }
  }
}

function toScheduledRun(run: StationRun, lines: Line[]): ScheduledRun {
  return ScheduledRun.fromStationRun(run, LineAttribution.of(run.routeLineId, lines));
}

function toDirectionView(direction: BoardDirection): DirectionView {
  const departures = direction.departures.map(toDepartureView);
  return { line: departures[0]!.line, headsign: direction.headsign, departures };
}
