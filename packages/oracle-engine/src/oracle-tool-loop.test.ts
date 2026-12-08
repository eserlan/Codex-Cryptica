import { describe, expect, it, vi } from "vitest";
import { MAX_TOOL_ROUNDS, runOracleToolLoop } from "./oracle-tool-loop";

describe("runOracleToolLoop", () => {
  it("executes multi-hop tool calls and returns the final grounded text", async () => {
    const statusEvents: boolean[] = [];
    const invokeModel = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [{ name: "search_vault", args: { query: "Pagen" } }],
      })
      .mockResolvedValueOnce({
        functionCalls: [{ name: "get_entity", args: { id: "king-tamas" } }],
      })
      .mockResolvedValueOnce({
        text: "Király Tamas VII is the reigning king of Pagen.",
      });

    const executeTool = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        name: "search_vault",
        entityIds: ["king-tamas"],
        response: {
          results: [{ id: "king-tamas", title: "Király Tamas VII" }],
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        name: "get_entity",
        entityIds: ["king-tamas"],
        response: {
          id: "king-tamas",
          title: "Király Tamas VII",
          content: "The reigning king of Pagen.",
        },
      });

    const result = await runOracleToolLoop({
      initialMessages: [{ role: "user", content: "Tell me of him" }],
      invokeModel,
      executeTool,
      onToolStatus: (s) => statusEvents.push(s),
    });

    expect(result.text).toBe("Király Tamas VII is the reigning king of Pagen.");
    expect(result.roundsUsed).toBe(2);
    expect(result.retrievedEntityIds).toEqual(["king-tamas"]);
    expect(result.toolCalls).toHaveLength(2);
    expect(result.toolCalls.map((t) => t.name)).toEqual([
      "search_vault",
      "get_entity",
    ]);
    // Diagnostics must never include raw lore bodies.
    expect(JSON.stringify(result.toolCalls)).not.toContain("reigning king");
    expect(statusEvents).toContain(true);
    expect(statusEvents.at(-1)).toBe(false);
  });

  it("forces a final text synthesis turn with tools omitted when MAX_TOOL_ROUNDS is reached", async () => {
    const invokeModel = vi
      .fn()
      .mockImplementation(async (_msgs, includeTools) => {
        if (!includeTools) {
          return { text: "Synthesized answer after hop limit." };
        }
        return {
          functionCalls: [{ name: "search_vault", args: { query: "loop" } }],
        };
      });

    const executeTool = vi.fn().mockResolvedValue({
      ok: true,
      name: "search_vault",
      entityIds: ["ent-1"],
      response: { results: [{ id: "ent-1" }] },
    });

    const result = await runOracleToolLoop({
      initialMessages: [{ role: "user", content: "Keep searching" }],
      invokeModel,
      executeTool,
    });

    expect(result.roundsUsed).toBe(MAX_TOOL_ROUNDS);
    expect(result.text).toBe("Synthesized answer after hop limit.");
    expect(invokeModel).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS + 1);
    expect(invokeModel.mock.calls.at(-1)?.[1]).toBe(false);
  });

  it("aborts cleanly when AbortSignal fires mid-loop", async () => {
    const controller = new AbortController();
    const statusEvents: boolean[] = [];

    const invokeModel = vi.fn().mockImplementation(async () => {
      controller.abort();
      return {
        functionCalls: [{ name: "search_vault", args: { query: "Pagen" } }],
      };
    });

    const executeTool = vi.fn();

    await expect(
      runOracleToolLoop({
        initialMessages: [{ role: "user", content: "Who rules Pagen?" }],
        invokeModel,
        executeTool,
        signal: controller.signal,
        onToolStatus: (s) => statusEvents.push(s),
      }),
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(executeTool).not.toHaveBeenCalled();
    expect(statusEvents.at(-1)).toBe(false);
  });

  it("stops waiting for a pending tool when the signal aborts", async () => {
    const controller = new AbortController();
    const statusEvents: boolean[] = [];
    const invokeModel = vi.fn().mockResolvedValue({
      functionCalls: [{ name: "search_vault", args: { query: "Pagen" } }],
    });

    const pendingTool = new Promise<never>(() => {});
    const executeTool = vi.fn(
      (_call: unknown, _signal?: AbortSignal) => pendingTool,
    );
    const run = runOracleToolLoop({
      initialMessages: [{ role: "user", content: "Who rules Pagen?" }],
      invokeModel,
      executeTool,
      signal: controller.signal,
      onToolStatus: (searching) => statusEvents.push(searching),
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(executeTool).toHaveBeenCalledOnce();
    controller.abort();
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    expect(statusEvents.at(-1)).toBe(false);
    expect(executeTool.mock.calls[0][1]).toBe(controller.signal);
  });

  it("stops waiting for a pending model turn when the signal aborts", async () => {
    const controller = new AbortController();
    const invokeModel = vi.fn(() => new Promise<never>(() => {}));
    const run = runOracleToolLoop({
      initialMessages: [{ role: "user", content: "Search" }],
      invokeModel,
      executeTool: vi.fn(),
      signal: controller.signal,
    });

    await Promise.resolve();
    expect(invokeModel).toHaveBeenCalledOnce();
    controller.abort();
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
  });

  it("does not exceed the response budget when the truncation notice cannot fit", async () => {
    const invokeModel = vi.fn().mockResolvedValue({
      functionCalls: [{ name: "search_vault", args: { query: "Pagen" } }],
    });
    const executeTool = vi.fn().mockResolvedValue({
      ok: true,
      name: "search_vault",
      entityIds: [],
      response: { results: [{ id: "too-large" }] },
    });

    await expect(
      runOracleToolLoop({
        initialMessages: [{ role: "user", content: "Search" }],
        invokeModel,
        executeTool,
        maxToolResponseChars: 10,
      }),
    ).rejects.toThrow("Oracle tool response budget exhausted");
    expect(invokeModel).toHaveBeenCalledOnce();
  });

  it("enforces the response budget before calling JSON.stringify on oversized payloads", async () => {
    const stringifySpy = vi.spyOn(JSON, "stringify");
    const invokeModel = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [{ name: "get_entity", args: { id: "giant" } }],
      })
      .mockResolvedValueOnce({ text: "Final answer." });
    const executeTool = vi.fn().mockResolvedValue({
      ok: true,
      name: "get_entity",
      entityIds: ["giant"],
      response: { id: "giant", content: "X".repeat(5_000) },
    });

    const result = await runOracleToolLoop({
      initialMessages: [{ role: "user", content: "Inspect giant" }],
      invokeModel,
      executeTool,
      maxToolResponseChars: 500,
    });

    expect(result.text).toBe("Final answer.");
    const stringifiedSizes = stringifySpy.mock.calls.map(
      ([arg]) => typeof arg === "object" && arg !== null && "content" in arg,
    );
    expect(stringifiedSizes).not.toContain(true);
    stringifySpy.mockRestore();
  });
});
