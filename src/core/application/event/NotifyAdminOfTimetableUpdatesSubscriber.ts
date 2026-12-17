import type { EventSubscriber } from "./EventSubscriber.ts";
import type { PublishableEvent } from "./EventBus.ts";
import type { AdminNotifier } from "./AdminNotifier.ts";
import { TimetableUpdated } from "./TimetableUpdated.ts";
import { TimetableUpdateFailed } from "./TimetableUpdateFailed.ts";
import { TimetableUpdateRejected } from "./TimetableUpdateRejected.ts";
import { TimetableExpiring } from "./TimetableExpiring.ts";
import type {
  TimetablePart,
  TimetableProblem,
} from "@/core/domain/timetable/TimetableUpdatePolicy";
import { logger } from "@/config/logger";

const PARTS: Record<TimetablePart, string> = {
  stations: "estaciones",
  routes: "rutas",
  trips: "viajes",
};

/** Tells the admin how each automatic timetable update went. Never throws. */
export class NotifyAdminOfTimetableUpdatesSubscriber implements EventSubscriber {
  constructor(
    private readonly notifier: AdminNotifier,
    private readonly appEnv: string,
  ) {}

  async handle(event: PublishableEvent): Promise<void> {
    const message = messageFor(event);
    if (message === null) return;
    try {
      await this.notifier.notify(`${message.icon} [${this.appEnv}] ${message.text}`);
    } catch (err) {
      logger.warn({ err, event: event.eventName }, "Admin notification failed");
    }
  }
}

function messageFor(event: PublishableEvent): { icon: string; text: string } | null {
  if (event instanceof TimetableUpdated) {
    return {
      icon: "🗓️",
      text:
        `Horario de ${event.network} actualizado: del ${event.validFrom} al ${event.validTo} · ` +
        `${event.stations} estaciones, ${event.routes} rutas, ${event.trips} viajes`,
    };
  }
  if (event instanceof TimetableUpdateFailed) {
    const action = event.stage === "download" ? "descargar" : "leer";
    return {
      icon: "⚠️",
      text: `No se pudo ${action} el horario de ${event.network}, se mantiene el actual: ${event.reason}`,
    };
  }
  if (event instanceof TimetableUpdateRejected) {
    return {
      icon: "⚠️",
      text: `Horario nuevo de ${event.network} rechazado, se mantiene el actual: ${event.problems.map(describe).join("; ")}`,
    };
  }
  if (event instanceof TimetableExpiring) {
    const when =
      event.daysLeft >= 0
        ? `termina el ${event.validTo} (quedan ${event.daysLeft} días)`
        : `terminó el ${event.validTo}`;
    return {
      icon: "⏳",
      text: `El horario de ${event.network} ${when} y no se ha publicado uno nuevo válido`,
    };
  }
  return null;
}

function describe(problem: TimetableProblem): string {
  switch (problem.type) {
    case "no_service":
      return "no tiene ningún día de servicio";
    case "not_running_today":
      return `no cubre hoy (del ${problem.from} al ${problem.to})`;
    case "empty":
      return `sin ${PARTS[problem.part]}`;
    case "shrunk":
      return `${problem.incoming} ${PARTS[problem.part]} frente a ${problem.previous} actuales`;
  }
}
