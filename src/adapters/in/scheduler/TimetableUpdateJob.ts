import type {
  UpdateNetworkTimetable,
  UpdateNetworkTimetableResult,
} from "@/core/application/import/UpdateNetworkTimetable";
import type { SyncLiveStationMapping } from "@/core/application/import/SyncLiveStationMapping";
import type { AdminNotifier } from "@/core/application/event/AdminNotifier";
import { createLogger } from "@/config/logger";
import { nextDailyRun } from "./nextDailyRun";

const log = createLogger("TimetableUpdateJob");

export interface Timers {
  setTimeout(fn: () => Promise<void>, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export type JobOutcome = UpdateNetworkTimetableResult["type"] | "crashed";

export interface TimetableUpdateJobOptions {
  networks: string[];
  update: Pick<UpdateNetworkTimetable, "execute">;
  /** Re-links live station ids after that network's timetable is replaced. */
  liveSync?: { network: string; sync: Pick<SyncLiveStationMapping, "execute"> };
  admin: { notifier: AdminNotifier; appEnv: string };
  schedule: { dailyAt: string; timezone: string; startupDelayMs: number };
  clock?: () => Date;
  timers?: Timers;
}

/**
 * Checks every network's published timetable once shortly after start and then daily, importing
 * new ones (UpdateNetworkTimetable) and re-linking live station ids afterwards.
 */
export class TimetableUpdateJob {
  private handle: unknown;
  private running = false;
  private readonly clock: () => Date;
  private readonly timers: Timers;

  constructor(private readonly options: TimetableUpdateJobOptions) {
    this.clock = options.clock ?? (() => new Date());
    this.timers = options.timers ?? { setTimeout, clearTimeout };
  }

  start(): void {
    this.running = true;
    this.scheduleIn(this.options.schedule.startupDelayMs);
  }

  stop(): void {
    this.running = false;
    if (this.handle !== undefined) this.timers.clearTimeout(this.handle);
    this.handle = undefined;
  }

  /**
   * One check of every network, returning how each went. Never throws: failures are logged and
   * sent to the admin.
   */
  async runOnce(): Promise<Map<string, JobOutcome>> {
    const outcomes = new Map<string, JobOutcome>();
    for (const network of this.options.networks) {
      outcomes.set(network, await this.updateNetwork(network));
    }
    return outcomes;
  }

  private async updateNetwork(network: string): Promise<JobOutcome> {
    try {
      const result = await this.options.update.execute(network, this.clock());
      log.info({ network, result }, "Timetable update checked");
      if (result.type === "imported" && this.options.liveSync?.network === network) {
        await this.syncLiveStations(network);
      }
      return result.type;
    } catch (err) {
      log.error({ err, network }, "Timetable update crashed");
      await this.notify(
        "⚠️",
        `Error inesperado al actualizar el horario de ${network}: ${messageOf(err)}`,
      );
      return "crashed";
    }
  }

  // Independent step: if it fails the previous mapping stays, live departures keep working.
  private async syncLiveStations(network: string): Promise<void> {
    try {
      const report = await this.options.liveSync!.sync.execute();
      log.info({ network, mapped: report.mappedCount }, "Live station ids synced");
      if (report.hasIssues) {
        await this.notify(
          "ℹ️",
          `Ids de FGV sincronizados para ${network}: ${report.mappedCount} estaciones; ` +
            `${report.unmatchedStations.length} sin id y ${report.unmatchedLiveStations.length} de FGV sin estación (bun run sync:fgv para el detalle)`,
        );
      }
    } catch (err) {
      log.error({ err, network }, "Live station id sync failed after timetable update");
      await this.notify(
        "⚠️",
        `Horario de ${network} actualizado, pero falló la sincronización de ids de FGV (se mantienen los anteriores): ${messageOf(err)}`,
      );
    }
  }

  private async notify(icon: string, text: string): Promise<void> {
    const { notifier, appEnv } = this.options.admin;
    try {
      await notifier.notify(`${icon} [${appEnv}] ${text}`);
    } catch (err) {
      log.warn({ err }, "Admin notification failed");
    }
  }

  private scheduleIn(ms: number): void {
    this.handle = this.timers.setTimeout(() => this.tick(), ms);
  }

  private async tick(): Promise<void> {
    this.handle = undefined;
    await this.runOnce();
    if (!this.running) return;
    const now = this.clock();
    const { dailyAt, timezone } = this.options.schedule;
    const next = nextDailyRun(now, dailyAt, timezone);
    log.info({ next: next.toISOString() }, "Next timetable update scheduled");
    this.scheduleIn(next.getTime() - now.getTime());
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
