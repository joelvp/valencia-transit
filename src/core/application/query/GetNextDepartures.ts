import type { UsageContext } from "@/core/application/analytics/UsageContext";
import type { SearchMode } from "@/core/application/analytics/SearchMode";
import { DepartureSearched } from "@/core/application/analytics/DepartureSearched";
import { DepartureSearchFailed } from "@/core/application/analytics/DepartureSearchFailed";
import type { DepartureSearchFailureReason } from "@/core/application/analytics/DepartureSearchFailed";
import type { EventBus } from "@/core/application/event/EventBus";
import { DepartureBoard } from "@/core/domain/departure/DepartureBoard";
import type { Departure } from "@/core/domain/departure/Departure";
import { LineAttribution } from "@/core/domain/departure/LineAttribution";
import { LineRef } from "@/core/domain/departure/LineRef";
import { ScheduledRun } from "@/core/domain/departure/ScheduledRun";
import type { Line } from "@/core/domain/line/Line";
import type { LineRepository } from "@/core/domain/line/LineRepository";
import type { RouteRepository } from "@/core/domain/route/RouteRepository";
import type { ScheduleRepository } from "@/core/domain/schedule/ScheduleRepository";
import type { LiveArrival } from "@/core/domain/shared/LiveArrival";
import type { LiveDepartureProvider } from "@/core/domain/shared/LiveDepartureProvider";
import type { ServiceCalendar } from "@/core/domain/shared/ServiceCalendar";
import type { ServiceDate } from "@/core/domain/shared/ServiceDate";
import { TimeOfDay } from "@/core/domain/shared/TimeOfDay";
import { StationId } from "@/core/domain/station/StationId";
import type { StationRepository } from "@/core/domain/station/StationRepository";
import type { Trip } from "@/core/domain/trip/Trip";
import type { TripRepository } from "@/core/domain/trip/TripRepository";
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
      searchedAt: Date;
    }
  | {
      type: "no_more_today";
      origin: StationView;
      destination: StationView;
      firstTomorrow: DepartureView | null;
      lineId: string | null;
    }
  | { type: "not_connected"; origin: StationView; destination: StationView }
  | { type: "no_service"; origin: StationView; destination: StationView }
  | { type: "no_active_service"; date: string }
  | { type: "station_not_found"; stationId: string };

export class GetNextDepartures {
  constructor(
    private readonly stationRepository: StationRepository,
    private readonly lineRepository: LineRepository,
    private readonly scheduleRepository: ScheduleRepository,
    private readonly tripRepository: TripRepository,
    private readonly routeRepository: RouteRepository,
    private readonly eventBus: EventBus,
    private readonly serviceCalendar: ServiceCalendar,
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

    const originStationId = new StationId(originId);
    const destinationStationId = new StationId(destinationId);
    const [origin, destination] = await Promise.all([
      this.stationRepository.findById(originStationId),
      this.stationRepository.findById(destinationStationId),
    ]);
    if (!origin || !destination) {
      fail("station_not_found", origin?.id.value, destination?.id.value);
      return { type: "station_not_found", stationId: !origin ? originId : destinationId };
    }
    const originView = toStationView(origin);
    const destinationView = toStationView(destination);

    const today = this.serviceCalendar.serviceDateOf(now);
    // Yesterday's schedule may still have pending post-midnight (24:xx) departures.
    const [activeSchedules, previousSchedules] = await Promise.all([
      this.scheduleRepository.findActiveOn(today),
      this.scheduleRepository.findActiveOn(today.previous()),
    ]);
    if (activeSchedules.length === 0) {
      fail("no_active_service", originId, destinationId);
      return { type: "no_active_service", date: today.value };
    }

    const currentTime = this.serviceCalendar.timeOfDayOf(now);
    const extendedTime = TimeOfDay.of(
      currentTime.hours + 24,
      currentTime.minutes,
      currentTime.seconds,
    );
    const [todayTrips, crossoverTrips] = await Promise.all([
      this.tripRepository.findDeparturesFromStation(
        origin.id,
        currentTime,
        activeSchedules.map((s) => s.id),
      ),
      previousSchedules.length > 0
        ? this.tripRepository.findDeparturesFromStation(
            origin.id,
            extendedTime,
            previousSchedules.map((s) => s.id),
          )
        : Promise.resolve<Trip[]>([]),
    ]);

    const inOrder = (trips: Trip[]) =>
      trips.filter((t) => t.stopsInOrder(origin.id, destination.id));
    const todayInOrder = inOrder(todayTrips);
    const crossoverInOrder = inOrder(crossoverTrips);

    // Lines that officially serve both stations — used only for display.
    const servingLines = await this.lineRepository.findByStationIds(origin.id, destination.id);
    const lineId = servingLines[0]?.id.value ?? null;

    const toRuns = (trips: Trip[]) => this.runsOf(trips, origin.id, destination.id, servingLines);

    if (todayInOrder.length + crossoverInOrder.length === 0) {
      const { firstTomorrow, serviceTomorrow } = await this.firstTomorrow(
        today,
        origin.id,
        destination.id,
        servingLines,
      );
      const reason = DepartureBoard.whenEmpty({
        servesBothStations: servingLines.length > 0,
        firstTomorrow,
        serviceTomorrow,
      });
      fail(reason, originId, destinationId);
      if (reason === "not_connected" || reason === "no_service") {
        return { type: reason, origin: originView, destination: destinationView };
      }
      return {
        type: "no_more_today",
        origin: originView,
        destination: destinationView,
        firstTomorrow: firstTomorrow ? toDepartureView(firstTomorrow) : null,
        lineId,
      };
    }

    const [todayRuns, crossoverRuns] = await Promise.all([
      toRuns(todayInOrder),
      toRuns(crossoverInOrder),
    ]);
    const live = await this.tryLiveArrivals(origin.id, now);

    const departures = this.board.build({
      today: todayRuns,
      crossover: crossoverRuns,
      live,
      servingLines: servingLines.map((l) => new LineRef(l.id, l.color)),
      now: currentTime,
    });

    void this.eventBus.publish(
      new DepartureSearched(
        originId,
        destinationId,
        departures.length,
        DepartureBoard.sourceOf(departures),
        mode,
        context,
      ),
    );

    const firstTomorrow =
      departures.length < this.board.maxDepartures
        ? (await this.firstTomorrow(today, origin.id, destination.id, servingLines)).firstTomorrow
        : null;

    return {
      type: "departures",
      origin: originView,
      destination: destinationView,
      departures: departures.map(toDepartureView),
      firstTomorrow: firstTomorrow ? toDepartureView(firstTomorrow) : null,
      lineId,
      searchedAt: now,
    };
  }

  private async firstTomorrow(
    today: ServiceDate,
    originId: StationId,
    destinationId: StationId,
    servingLines: Line[],
  ): Promise<{ firstTomorrow: Departure | null; serviceTomorrow: boolean }> {
    const schedules = await this.scheduleRepository.findActiveOn(today.next());
    if (schedules.length === 0) return { firstTomorrow: null, serviceTomorrow: false };

    const trips = (
      await this.tripRepository.findDeparturesFromStation(
        originId,
        new TimeOfDay("00:00:00"),
        schedules.map((s) => s.id),
      )
    ).filter((t) => t.stopsInOrder(originId, destinationId));
    const runs = await this.runsOf(trips, originId, destinationId, servingLines);
    return { firstTomorrow: this.board.firstOf(runs), serviceTomorrow: true };
  }

  private async runsOf(
    trips: Trip[],
    originId: StationId,
    destinationId: StationId,
    servingLines: Line[],
  ): Promise<ScheduledRun[]> {
    const routeIds = [...new Set(trips.map((t) => t.routeId))];
    const routeLineMap = await this.routeRepository.findLineIdsByRouteIds(routeIds);
    return trips.flatMap((trip) => {
      const line = LineAttribution.of(routeLineMap.get(trip.routeId.value), servingLines);
      return ScheduledRun.fromTrip(trip, originId, destinationId, line) ?? [];
    });
  }

  /** Live data is optional: any failure falls back to scheduled-only. */
  private async tryLiveArrivals(originId: StationId, now: Date): Promise<LiveArrival[]> {
    if (!this.liveDepartureProvider) return [];
    try {
      return await this.liveDepartureProvider.findLiveArrivals(originId, now);
    } catch (error) {
      logger.warn(
        { originId: originId.value, err: error instanceof Error ? error.message : String(error) },
        "Live departures failed, falling back to scheduled",
      );
      return [];
    }
  }
}
