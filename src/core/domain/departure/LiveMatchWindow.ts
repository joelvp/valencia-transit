import type { TimeOfDay } from "@/core/domain/shared/TimeOfDay";

/**
 * Window to match a live departure against its likely static counterpart: wide looking backward
 * (a live estimate is almost always the same train running late), narrow looking forward.
 */
export class LiveMatchWindow {
  static readonly DEFAULT = new LiveMatchWindow(30, 5);

  constructor(
    readonly minutesBefore: number,
    readonly minutesAfter: number,
  ) {}

  contains(staticTime: TimeOfDay, liveTime: TimeOfDay): boolean {
    const diff = staticTime.minutesUntilFrom(liveTime);
    return diff >= -this.minutesBefore && diff <= this.minutesAfter;
  }

  distance(staticTime: TimeOfDay, liveTime: TimeOfDay): number {
    return Math.abs(staticTime.minutesUntilFrom(liveTime));
  }
}
