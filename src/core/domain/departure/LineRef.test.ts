import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { LineRef } from "./LineRef";
import { LineId } from "@/core/domain/line/LineId";
import { LineColor } from "@/core/domain/line/LineColor";

describe("LineRef", () => {
  it("should expose line id and colour", () => {
    const ref = new LineRef(LineId.of(TEST_NETWORK, "3"), new LineColor("ff0000"));
    expect(ref.lineId.code).toBe("3");
    expect(ref.color?.value).toBe("FF0000");
  });

  it("should default colour to null", () => {
    expect(new LineRef(LineId.of(TEST_NETWORK, "3")).color).toBeNull();
  });

  it("should be equal when line ids match, ignoring colour", () => {
    expect(
      new LineRef(LineId.of(TEST_NETWORK, "3")).equals(
        new LineRef(LineId.of(TEST_NETWORK, "3"), new LineColor("FF0000")),
      ),
    ).toBe(true);
    expect(
      new LineRef(LineId.of(TEST_NETWORK, "3")).equals(new LineRef(LineId.of(TEST_NETWORK, "5"))),
    ).toBe(false);
  });
});
