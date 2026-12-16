import { describe, it, expect } from "bun:test";
import { StationId } from "./StationId";
import { LineId } from "@/core/domain/line/LineId";
import { NetworkId } from "@/core/domain/network/NetworkId";

const metro = new NetworkId("metrovalencia");

describe("StationId", () => {
  it("should serialise as network:code", () => {
    const id = StationId.of(metro, "123");
    expect(id.toString()).toBe("metrovalencia:123");
    expect(id.value).toBe("metrovalencia:123");
    expect(id.network.value).toBe("metrovalencia");
    expect(id.code).toBe("123");
  });

  it("should parse splitting on the first colon only", () => {
    const id = StationId.parse("emt:stop:77");
    expect(id.network.value).toBe("emt");
    expect(id.code).toBe("stop:77");
  });

  it("should round-trip through parse", () => {
    const id = StationId.of(metro, "a:b");
    expect(StationId.parse(id.value).equals(id)).toBe(true);
  });

  it.each(["123", "", ":123", "metrovalencia:", "Metro:1", "metro valencia:1"])(
    "should reject malformed %p",
    (value) => {
      expect(() => StationId.parse(value)).toThrow();
    },
  );

  it("should never collide across networks", () => {
    const other = StationId.of(new NetworkId("emt"), "123");
    expect(StationId.of(metro, "123").equals(other)).toBe(false);
  });

  it("should reject an empty code", () => {
    expect(() => StationId.of(metro, "")).toThrow();
  });
});

describe("LineId", () => {
  it("should serialise and parse like StationId", () => {
    const id = LineId.of(metro, "3");
    expect(id.value).toBe("metrovalencia:3");
    expect(LineId.parse("metrovalencia:3").equals(id)).toBe(true);
    expect(() => LineId.parse("3")).toThrow();
  });
});
