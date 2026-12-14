import type { Departure } from "@/core/domain/departure/Departure";

export interface DepartureView {
  time: string;
  minutesRemaining: number;
  line: { id: string; color: string | null } | null;
  headsign: string | null;
  durationMinutes: number | null;
  source: "live" | "scheduled";
}

export function toDepartureView(d: Departure): DepartureView {
  return {
    time: d.departureTime.value.slice(0, 5),
    minutesRemaining: d.minutesRemaining,
    line: d.line ? { id: d.line.lineId.value, color: d.line.color?.value ?? null } : null,
    headsign: d.headsign,
    durationMinutes: d.durationMinutes,
    source: d.source,
  };
}
