import { describe, it, expect } from "bun:test";
import { TransportType } from "./TransportType";
import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";

describe("TransportType", () => {
  describe("constructor", () => {
    it("should accept valid values", () => {
      expect(new TransportType("metro").value).toBe("metro");
      expect(new TransportType("tram").value).toBe("tram");
      expect(new TransportType("bus").value).toBe("bus");
      expect(new TransportType("train").value).toBe("train");
    });

    it("should throw InvalidArgumentError for invalid values", () => {
      expect(() => new TransportType("ferry")).toThrow(InvalidArgumentError);
      expect(() => new TransportType("")).toThrow(InvalidArgumentError);
      expect(() => new TransportType("Metro")).toThrow(InvalidArgumentError);
    });
  });

  describe("equals", () => {
    it("should return true for same transport type", () => {
      expect(new TransportType("metro").equals(new TransportType("metro"))).toBe(true);
    });

    it("should return false for different transport types", () => {
      expect(new TransportType("metro").equals(new TransportType("tram"))).toBe(false);
    });
  });

  describe("static constants", () => {
    it("should have correct values", () => {
      expect(TransportType.METRO.value).toBe("metro");
      expect(TransportType.TRAM.value).toBe("tram");
      expect(TransportType.BUS.value).toBe("bus");
      expect(TransportType.TRAIN.value).toBe("train");
    });
  });
});
