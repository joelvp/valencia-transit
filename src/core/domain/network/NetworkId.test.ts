import { describe, it, expect } from "bun:test";
import { NetworkId } from "./NetworkId";

describe("NetworkId", () => {
  it("should accept lowercase slugs", () => {
    expect(new NetworkId("metrovalencia").value).toBe("metrovalencia");
    expect(new NetworkId("emt-valencia").value).toBe("emt-valencia");
    expect(new NetworkId("tram2").value).toBe("tram2");
  });

  it.each(["", "Metro", "metro:valencia", "-metro", "metro valencia", "metro_valencia"])(
    "should reject %p",
    (value) => {
      expect(() => new NetworkId(value)).toThrow();
    },
  );
});
