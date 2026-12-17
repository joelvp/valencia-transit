import { describe, it, expect } from "bun:test";
import { NotifyAdminOfTimetableUpdatesSubscriber } from "./NotifyAdminOfTimetableUpdatesSubscriber";
import { TimetableUpdated } from "./TimetableUpdated";
import { TimetableUpdateFailed } from "./TimetableUpdateFailed";
import { TimetableUpdateRejected } from "./TimetableUpdateRejected";
import { TimetableExpiring } from "./TimetableExpiring";
import { TransitDataImported } from "./TransitDataImported";

function setup(fail = false) {
  const sent: string[] = [];
  const notifier = {
    notify: async (message: string) => {
      if (fail) throw new Error("telegram down");
      sent.push(message);
    },
  };
  return { sent, subscriber: new NotifyAdminOfTimetableUpdatesSubscriber(notifier, "dev") };
}

describe("NotifyAdminOfTimetableUpdatesSubscriber", () => {
  it("should announce an imported timetable with its validity and size", async () => {
    const { sent, subscriber } = setup();
    await subscriber.handle(
      new TimetableUpdated("metrovalencia", "2026-12-13", "2027-06-30", 144, 153, 19004, "abc"),
    );
    expect(sent).toEqual([
      "🗓️ [dev] Horario de metrovalencia actualizado: del 2026-12-13 al 2027-06-30 · 144 estaciones, 153 rutas, 19004 viajes",
    ]);
  });

  it("should announce a failed download", async () => {
    const { sent, subscriber } = setup();
    await subscriber.handle(new TimetableUpdateFailed("metrovalencia", "download", "HTTP 503"));
    expect(sent).toEqual([
      "⚠️ [dev] No se pudo descargar el horario de metrovalencia, se mantiene el actual: HTTP 503",
    ]);
  });

  it("should list every reason a timetable was rejected", async () => {
    const { sent, subscriber } = setup();
    await subscriber.handle(
      new TimetableUpdateRejected(
        "metrovalencia",
        [
          { type: "not_running_today", from: "2027-01-07", to: "2027-06-30" },
          { type: "shrunk", part: "trips", previous: 19000, incoming: 9000 },
          { type: "empty", part: "stations" },
          { type: "no_service" },
        ],
        "abc",
      ),
    );
    expect(sent).toEqual([
      "⚠️ [dev] Horario nuevo de metrovalencia rechazado, se mantiene el actual: no cubre hoy (del 2027-01-07 al 2027-06-30); 9000 viajes frente a 19000 actuales; sin estaciones; no tiene ningún día de servicio",
    ]);
  });

  it("should warn before and after the timetable runs out", async () => {
    const { sent, subscriber } = setup();
    await subscriber.handle(new TimetableExpiring("metrovalencia", "2026-12-24", 7));
    await subscriber.handle(new TimetableExpiring("metrovalencia", "2026-12-15", -2));
    expect(sent).toEqual([
      "⏳ [dev] El horario de metrovalencia termina el 2026-12-24 (quedan 7 días) y no se ha publicado uno nuevo válido",
      "⏳ [dev] El horario de metrovalencia terminó el 2026-12-15 y no se ha publicado uno nuevo válido",
    ]);
  });

  it("should ignore unrelated events", async () => {
    const { sent, subscriber } = setup();
    await subscriber.handle(new TransitDataImported("metrovalencia", 1, 1, 1, 1));
    expect(sent).toEqual([]);
  });

  it("should swallow notifier failures", async () => {
    const { subscriber } = setup(true);
    await subscriber.handle(new TimetableExpiring("metrovalencia", "2026-12-24", 7));
  });
});
