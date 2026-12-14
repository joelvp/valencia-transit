import { describe, it, expect } from "bun:test";
import { LiveMatchWindow } from "./LiveMatchWindow";
import { TimeOfDay } from "@/core/domain/shared/TimeOfDay";

const t = (hhmm: string) => new TimeOfDay(`${hhmm}:00`);
const w = LiveMatchWindow.DEFAULT;

describe("LiveMatchWindow", () => {
  it("should default to 30 minutes before and 5 after", () => {
    expect([w.minutesBefore, w.minutesAfter]).toEqual([30, 5]);
  });

  it("should contain static times up to 30 minutes before the live one", () => {
    expect(w.contains(t("10:10"), t("10:40"))).toBe(true);
    expect(w.contains(t("10:09"), t("10:40"))).toBe(false);
  });

  it("should contain static times up to 5 minutes after the live one", () => {
    expect(w.contains(t("10:45"), t("10:40"))).toBe(true);
    expect(w.contains(t("10:46"), t("10:40"))).toBe(false);
  });

  it("should measure distance as an absolute number of minutes", () => {
    expect(w.distance(t("10:35"), t("10:40"))).toBe(5);
    expect(w.distance(t("10:43"), t("10:40"))).toBe(3);
  });
});
