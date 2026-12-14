import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { LineAttribution } from "./LineAttribution";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { Line } from "@/core/domain/line/Line";
import { LineId } from "@/core/domain/line/LineId";
import { LineName } from "@/core/domain/line/LineName";
import { LineColor } from "@/core/domain/line/LineColor";

const lines = [
  new Line(LineId.of(TEST_NETWORK, "1"), new LineName("L1"), [], new LineColor("FF0000")),
  new Line(LineId.of(TEST_NETWORK, "2"), new LineName("L2"), []),
];

describe("LineAttribution", () => {
  it("should return the serving line with its colour", () => {
    const ref = LineAttribution.of(LineId.of(TEST_NETWORK, "1"), lines);
    expect(ref?.lineId.value).toBe("test:1");
    expect(ref?.color?.value).toBe("FF0000");
  });

  it("should return a line without colour when it has none", () => {
    expect(LineAttribution.of(LineId.of(TEST_NETWORK, "2"), lines)?.color).toBeNull();
  });

  it("should not match a line with the same code in another network", () => {
    const other = LineId.of(new NetworkId("other"), "1");
    expect(LineAttribution.of(other, lines)).toBeNull();
  });

  it("should return null when the route line does not serve both stations", () => {
    expect(LineAttribution.of(LineId.of(TEST_NETWORK, "9"), lines)).toBeNull();
  });

  it("should return null when the route has no line", () => {
    expect(LineAttribution.of(null, lines)).toBeNull();
  });
});
