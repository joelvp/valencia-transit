import { describe, it, expect } from "bun:test";
import {
  decodeCallback,
  encodeCallback,
  MAX_CALLBACK_BYTES,
  type CallbackAction,
} from "./callbackData";
import { CallbackDataTooLongError } from "./CallbackDataTooLongError";

const O = "metrovalencia:20";
const D = "metrovalencia:194";

// Wire formats of buttons already sent in chats: they must never change.
const CASES: [CallbackAction, string][] = [
  [{ type: "refresh", originId: O, destinationId: D }, `rf|${O}|${D}`],
  [{ type: "favorite_save", originId: O, destinationId: D }, `fv|s|${O}|${D}`],
  [{ type: "favorite_remove", originId: O, destinationId: D }, `fv|r|${O}|${D}`],
  [{ type: "favorite_edit", originId: O, destinationId: D }, `fve|${O}|${D}`],
  [{ type: "favorite_move_up", originId: O, destinationId: D }, `fvu|${O}|${D}`],
  [{ type: "favorite_rename", originId: O, destinationId: D }, `fvn|${O}|${D}`],
  [{ type: "list_edit" }, "fvl|e"],
  [{ type: "list_done" }, "fvl|v"],
  [{ type: "list_remove", originId: O, destinationId: D }, `fvl|r|${O}|${D}`],
  [{ type: "go", originId: O, destinationId: D }, `go|${O}|${D}`],
  [{ type: "return", originId: O, destinationId: D }, `rv|${O}|${D}`],
  [{ type: "language", lang: "es" }, "lang|es"],
  [{ type: "language", lang: "val" }, "lang|val"],
  [{ type: "language", lang: "en" }, "lang|en"],
  [{ type: "line_stations", lineId: "metrovalencia:4" }, "li|metrovalencia:4"],
  [
    { type: "location", stationId: O, latitude: 39.469907, longitude: -0.376288 },
    `loc|${O}|39.469907|-0.376288`,
  ],
  [{ type: "wizard_origin", originId: O }, `sw|o|${O}`],
  [{ type: "wizard_destination", originId: O, destinationId: D }, `sw|d|${D}|${O}`],
  [{ type: "pick_origin", originId: O, destinationId: D }, `d|o|${O}|${D}`],
  [{ type: "pick_destination", originId: O, destinationId: D }, `d|d|${D}|${O}`],
  [{ type: "station_board", stationId: O, refresh: false }, `sb|o|${O}`],
  [{ type: "station_board", stationId: O, refresh: true }, `sb|r|${O}`],
  [{ type: "station_go", stationId: O }, `sg|${O}`],
  [{ type: "station_save", stationId: O }, `fs|s|${O}`],
  [{ type: "station_unsave", stationId: O }, `fs|r|${O}`],
  [{ type: "station_list_remove", stationId: O }, `fs|l|${O}`],
  [{ type: "settings", screen: "lang" }, "set|lang"],
  [{ type: "settings", screen: "privacy" }, "set|privacy"],
  [{ type: "settings", screen: "help" }, "set|help"],
  [{ type: "cancel" }, "cx"],
];

describe("callbackData", () => {
  it.each(CASES)("should encode %j as the existing wire format", (action, wire) => {
    expect(encodeCallback(action)).toBe(wire);
  });

  it.each(CASES)("should decode %j back from the wire", (action, wire) => {
    expect(decodeCallback(wire)).toEqual(action);
  });

  it("should cover every action type", () => {
    const types = new Set(CASES.map(([action]) => action.type));
    expect(types.size).toBe(25);
  });

  it("should accept data of exactly 64 bytes", () => {
    const originId = "x".repeat(MAX_CALLBACK_BYTES - "sw|o|".length);
    const action: CallbackAction = { type: "wizard_origin", originId };
    expect(new TextEncoder().encode(encodeCallback(action)).length).toBe(MAX_CALLBACK_BYTES);
  });

  it("should reject data over 64 bytes", () => {
    const action: CallbackAction = { type: "go", originId: "a".repeat(60), destinationId: "b" };
    expect(() => encodeCallback(action)).toThrow(CallbackDataTooLongError);
  });

  it("should count UTF-8 bytes, not characters", () => {
    // 35 characters but 67 bytes.
    const lineId = "ñ".repeat(32);
    expect(lineId.length).toBeLessThan(MAX_CALLBACK_BYTES);
    expect(() => encodeCallback({ type: "line_stations", lineId })).toThrow(
      CallbackDataTooLongError,
    );
  });

  it.each([
    "",
    "nope",
    "rf|only-one",
    `rf|${O}|${D}|extra`,
    `rf||${D}`,
    `fv|x|${O}|${D}`,
    `fv|s|${O}`,
    "fvl|x",
    "fvl|r|a",
    "lang|fr",
    "lang",
    "li|",
    "loc|id|abc|1",
    "loc|id|1.5",
    "loc||1|2",
    "sw|x|a",
    "sw|d|a",
    "d|x|a|b",
    "set|other",
    "cx|extra",
  ])("should return null for %p", (data) => {
    expect(decodeCallback(data)).toBeNull();
  });

  describe("realistic worst cases", () => {
    const LONG_O = "metrovalencia:9999";
    const LONG_D = "metrovalencia:9998";
    const bytes = (data: string) => new TextEncoder().encode(data).length;

    const WORST: CallbackAction[] = [
      { type: "refresh", originId: LONG_O, destinationId: LONG_D },
      { type: "favorite_save", originId: LONG_O, destinationId: LONG_D },
      { type: "favorite_remove", originId: LONG_O, destinationId: LONG_D },
      { type: "favorite_edit", originId: LONG_O, destinationId: LONG_D },
      { type: "favorite_move_up", originId: LONG_O, destinationId: LONG_D },
      { type: "favorite_rename", originId: LONG_O, destinationId: LONG_D },
      { type: "list_remove", originId: LONG_O, destinationId: LONG_D },
      { type: "go", originId: LONG_O, destinationId: LONG_D },
      { type: "return", originId: LONG_O, destinationId: LONG_D },
      { type: "wizard_destination", originId: LONG_O, destinationId: LONG_D },
      { type: "pick_origin", originId: LONG_O, destinationId: LONG_D },
      { type: "pick_destination", originId: LONG_O, destinationId: LONG_D },
      { type: "line_stations", lineId: "metrovalencia:10" },
      {
        type: "location",
        stationId: LONG_O,
        latitude: -39.469907,
        longitude: -179.999999,
      },
    ];

    it.each(WORST)("should fit %j in 64 bytes and round-trip", (action) => {
      const data = encodeCallback(action);
      expect(bytes(data)).toBeLessThanOrEqual(MAX_CALLBACK_BYTES);
      expect(decodeCallback(data)).toEqual(action);
    });

    it("should throw CallbackDataTooLongError for a too-long network-qualified id", () => {
      const tooLong = `${"n".repeat(30)}:12345`;
      expect(() =>
        encodeCallback({ type: "list_remove", originId: tooLong, destinationId: tooLong }),
      ).toThrow(CallbackDataTooLongError);
    });

    it("should report the offending data and size in the error", () => {
      const originId = "o".repeat(70);
      try {
        encodeCallback({ type: "wizard_origin", originId });
        throw new Error("expected encodeCallback to throw");
      } catch (error) {
        expect(error).toBeInstanceOf(CallbackDataTooLongError);
        expect((error as Error).message).toContain(String(bytes(`sw|o|${originId}`)));
      }
    });
  });

  it.each([
    "rf|metrovalencia:20|metrovalencia:194",
    "fv|s|metrovalencia:20|metrovalencia:194",
    "fv|r|metrovalencia:20|metrovalencia:194",
    "fve|metrovalencia:20|metrovalencia:194",
    "fvu|metrovalencia:20|metrovalencia:194",
    "fvn|metrovalencia:20|metrovalencia:194",
    "fvl|e",
    "fvl|v",
    "fvl|r|metrovalencia:20|metrovalencia:194",
    "go|metrovalencia:20|metrovalencia:194",
    "rv|metrovalencia:20|metrovalencia:194",
    "lang|val",
    "li|metrovalencia:4",
    "loc|metrovalencia:20|39.469907|-0.376288",
    "sw|o|metrovalencia:20",
    "sw|d|metrovalencia:194|metrovalencia:20",
    "d|o|metrovalencia:20|metrovalencia:194",
    "d|d|metrovalencia:194|metrovalencia:20",
    "set|help",
    "cx",
  ])("should still decode the string old messages carry: %s", (data) => {
    const action = decodeCallback(data);
    expect(action).not.toBeNull();
    expect(encodeCallback(action!)).toBe(data);
  });

  it("should throw on an action type it does not know", () => {
    expect(() => encodeCallback({ type: "bogus" } as never)).toThrow();
  });
});
