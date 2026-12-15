import { describe, it, expect } from "bun:test";
import { InMemoryConversationStore } from "./InMemoryConversationStore";

const TTL_MS = 15 * 60_000;

function makeStore() {
  const clock = { now: 1_000_000 };
  return { clock, store: new InMemoryConversationStore(TTL_MS, () => clock.now) };
}

describe("InMemoryConversationStore", () => {
  it("should return the state it was given", () => {
    const { store } = makeStore();
    store.set(1, { step: "awaiting_destination", originId: "metrovalencia:20" });
    expect(store.get(1)).toEqual({ step: "awaiting_destination", originId: "metrovalencia:20" });
  });

  it("should keep chats independent", () => {
    const { store } = makeStore();
    store.set(1, { step: "awaiting_origin" });
    expect(store.get(2)).toBeUndefined();
  });

  it("should forget a cleared chat", () => {
    const { store } = makeStore();
    store.set(1, { step: "awaiting_origin" });
    store.clear(1);
    expect(store.get(1)).toBeUndefined();
  });

  it("should still return the state just before the TTL", () => {
    const { store, clock } = makeStore();
    store.set(1, { step: "awaiting_origin" });
    clock.now += TTL_MS - 1;
    expect(store.get(1)).toEqual({ step: "awaiting_origin" });
  });

  it("should treat the state as absent once the TTL has passed", () => {
    const { store, clock } = makeStore();
    store.set(1, { step: "awaiting_origin" });
    clock.now += TTL_MS;
    expect(store.get(1)).toBeUndefined();
  });

  it("should restart the TTL when the state is set again", () => {
    const { store, clock } = makeStore();
    store.set(1, { step: "awaiting_origin" });
    clock.now += TTL_MS - 1;
    store.set(1, { step: "awaiting_destination", originId: "metrovalencia:20" });
    clock.now += TTL_MS - 1;
    expect(store.get(1)?.step).toBe("awaiting_destination");
  });

  it("should drop other chats' expired entries when setting", () => {
    const { store, clock } = makeStore();
    store.set(1, { step: "awaiting_origin" });
    clock.now += TTL_MS;
    store.set(2, { step: "awaiting_origin" });
    expect(store["entries"].size).toBe(1);
  });
});
