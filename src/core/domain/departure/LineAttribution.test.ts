import { describe, it, expect } from "bun:test";
import { LineAttribution } from "./LineAttribution";
import { Line } from "@/core/domain/line/Line";
import { LineId } from "@/core/domain/line/LineId";
import { LineName } from "@/core/domain/line/LineName";
import { LineColor } from "@/core/domain/line/LineColor";

const lines = [
  new Line(new LineId("1"), new LineName("L1"), [], new LineColor("FF0000")),
  new Line(new LineId("2"), new LineName("L2"), []),
];

describe("LineAttribution", () => {
  it("should return the serving line with its colour", () => {
    const ref = LineAttribution.of("1", lines);
    expect(ref?.lineId.value).toBe("1");
    expect(ref?.color?.value).toBe("FF0000");
  });

  it("should return a line without colour when it has none", () => {
    expect(LineAttribution.of("2", lines)?.color).toBeNull();
  });

  it("should return null when the route line does not serve both stations", () => {
    expect(LineAttribution.of("9", lines)).toBeNull();
  });

  it("should return null when the route has no line", () => {
    expect(LineAttribution.of(undefined, lines)).toBeNull();
  });
});
