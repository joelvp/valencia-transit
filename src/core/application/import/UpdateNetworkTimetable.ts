import type { EventBus } from "@/core/application/event/EventBus";
import { TimetableExpiring } from "@/core/application/event/TimetableExpiring";
import { TimetableUpdated } from "@/core/application/event/TimetableUpdated";
import {
  TimetableUpdateFailed,
  type TimetableUpdateStage,
} from "@/core/application/event/TimetableUpdateFailed";
import { TimetableUpdateRejected } from "@/core/application/event/TimetableUpdateRejected";
import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";
import { TimetableSourceError } from "@/core/domain/error/TimetableSourceError";
import type { NetworkCatalog } from "@/core/domain/network/NetworkCatalog";
import { NetworkId } from "@/core/domain/network/NetworkId";
import type { ServiceDate } from "@/core/domain/time/ServiceDate";
import type { NetworkTimetable } from "@/core/domain/timetable/NetworkTimetable";
import { ServicePeriod } from "@/core/domain/timetable/ServicePeriod";
import { sizeOf } from "@/core/domain/timetable/TimetableSize";
import type { FetchedTimetable, TimetableSource } from "@/core/domain/timetable/TimetableSource";
import {
  TimetableUpdatePolicy,
  type TimetableProblem,
} from "@/core/domain/timetable/TimetableUpdatePolicy";
import { TimetableVersion } from "@/core/domain/timetable/TimetableVersion";
import type { TimetableVersionRepository } from "@/core/domain/timetable/TimetableVersionRepository";
import type { ImportTransitData } from "./ImportTransitData";

export interface TimetableUpdateRules {
  /** Reject an update when stations, routes or trips drop below this share of the current ones. */
  minRetainedShare: number;
  /** Warn when the current timetable has fewer service days left than this. */
  expiryWarningDays: number;
}

export interface TimetableVersionView {
  network: string;
  checksum: string;
  validFrom: string;
  validTo: string;
  stations: number;
  routes: number;
  trips: number;
}

export type UpdateNetworkTimetableResult =
  | { type: "unknown_network"; network: string }
  | { type: "failed"; stage: TimetableUpdateStage; reason: string }
  | { type: "unchanged"; version: TimetableVersionView }
  | { type: "rejected"; problems: TimetableProblem[] }
  | { type: "imported"; version: TimetableVersionView };

/**
 * Downloads a network's published timetable and imports it when it is new and passes the
 * update policy. Whatever happens, the current data stays until a good timetable replaces it.
 */
export class UpdateNetworkTimetable {
  private readonly policy: TimetableUpdatePolicy;

  constructor(
    private readonly source: TimetableSource,
    private readonly versions: TimetableVersionRepository,
    private readonly importTransitData: ImportTransitData,
    private readonly networkCatalog: NetworkCatalog,
    private readonly eventBus: EventBus,
    private readonly rules: TimetableUpdateRules,
  ) {
    this.policy = new TimetableUpdatePolicy(rules.minRetainedShare);
  }

  async execute(networkId: string, now: Date): Promise<UpdateNetworkTimetableResult> {
    const id = parseNetworkId(networkId);
    const network = id && this.networkCatalog.find(id);
    if (!id || !network) return { type: "unknown_network", network: networkId };

    const today = network.calendar().serviceDateOf(now);
    const current = await this.versions.findLatest(id);

    let fetched: FetchedTimetable;
    try {
      fetched = await this.source.fetch(id);
    } catch (error) {
      return this.fail(error, "download", id, current, today);
    }

    if (current?.isSameSourceAs(fetched.checksum)) {
      await this.warnIfExpiring(current, today);
      return { type: "unchanged", version: toView(current) };
    }

    let timetable: NetworkTimetable;
    try {
      timetable = fetched.read();
    } catch (error) {
      return this.fail(error, "read", id, current, today);
    }

    const servicePeriod = ServicePeriod.of(timetable.schedules);
    const size = sizeOf(timetable);
    const problems = this.policy.problemsWith({ servicePeriod, size }, current, today);
    if (problems.length > 0 || servicePeriod === null) {
      await this.eventBus.publish(
        new TimetableUpdateRejected(id.value, problems, fetched.checksum),
      );
      if (current) await this.warnIfExpiring(current, today);
      return { type: "rejected", problems };
    }

    const imported = await this.importTransitData.execute(timetable);
    if (imported.type === "unknown_network") return imported;

    const version = new TimetableVersion(id, fetched.checksum, servicePeriod, size, now);
    await this.versions.save(version);
    await this.eventBus.publish(
      new TimetableUpdated(
        id.value,
        servicePeriod.from.value,
        servicePeriod.to.value,
        size.stations,
        size.routes,
        size.trips,
        fetched.checksum,
      ),
    );
    await this.warnIfExpiring(version, today);
    return { type: "imported", version: toView(version) };
  }

  private async fail(
    error: unknown,
    stage: TimetableUpdateStage,
    network: NetworkId,
    current: TimetableVersion | null,
    today: ServiceDate,
  ): Promise<UpdateNetworkTimetableResult> {
    if (!(error instanceof TimetableSourceError)) throw error;
    await this.eventBus.publish(new TimetableUpdateFailed(network.value, stage, error.message));
    if (current) await this.warnIfExpiring(current, today);
    return { type: "failed", stage, reason: error.message };
  }

  private async warnIfExpiring(version: TimetableVersion, today: ServiceDate): Promise<void> {
    if (!version.expiresWithin(today, this.rules.expiryWarningDays)) return;
    await this.eventBus.publish(
      new TimetableExpiring(
        version.network.value,
        version.servicePeriod.to.value,
        version.servicePeriod.daysLeftAfter(today),
      ),
    );
  }
}

function parseNetworkId(value: string): NetworkId | null {
  try {
    return new NetworkId(value);
  } catch (error) {
    if (error instanceof InvalidArgumentError) return null;
    throw error;
  }
}

function toView(version: TimetableVersion): TimetableVersionView {
  return {
    network: version.network.value,
    checksum: version.checksum,
    validFrom: version.servicePeriod.from.value,
    validTo: version.servicePeriod.to.value,
    ...version.size,
  };
}
