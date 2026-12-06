import { describe, it, expect } from "bun:test";
import { registerGracefulShutdown } from "./gracefulShutdown";

describe("registerGracefulShutdown", () => {
  it("should run steps in order and exit 0", async () => {
    const calls: string[] = [];
    const shutdown = registerGracefulShutdown(
      [
        { name: "a", run: () => void calls.push("a") },
        { name: "b", run: async () => void calls.push("b") },
      ],
      { exit: (code) => void calls.push(`exit:${code}`) },
    );
    await shutdown("SIGTERM");
    expect(calls).toEqual(["a", "b", "exit:0"]);
  });

  it("should only run once", async () => {
    let runs = 0;
    const shutdown = registerGracefulShutdown([{ name: "a", run: () => void runs++ }], {
      exit: () => {},
    });
    await shutdown("SIGTERM");
    await shutdown("SIGINT");
    expect(runs).toBe(1);
  });

  it("should continue after a failing step", async () => {
    const calls: string[] = [];
    const shutdown = registerGracefulShutdown(
      [
        {
          name: "bad",
          run: () => {
            throw new Error("boom");
          },
        },
        { name: "ok", run: () => void calls.push("ok") },
      ],
      { exit: (code) => void calls.push(`exit:${code}`) },
    );
    await shutdown("SIGINT");
    expect(calls).toEqual(["ok", "exit:0"]);
  });

  it("should force exit 1 when a step hangs", async () => {
    const codes: number[] = [];
    const shutdown = registerGracefulShutdown(
      [{ name: "hang", run: () => new Promise(() => {}) }],
      { timeoutMs: 10, exit: (code) => void codes.push(code) },
    );
    void shutdown("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(codes).toEqual([1]);
  });
});
