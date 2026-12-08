import { describe, expect, it, vi } from "vitest";
import { VAULT_TOOL_DECLARATIONS } from "@codex/ai-engine/vault-tools";
import { createProposerWorkerHandler } from "./proposer.worker";

describe("proposer.worker", () => {
  it("executes TOOL_TURN with VAULT_TOOL_DECLARATIONS and supports CANCEL_TOOL_TURN", async () => {
    const posted: any[] = [];
    let capturedSignal: AbortSignal | undefined;
    const generateToolTurn = vi
      .fn()
      .mockImplementationOnce(async (req) => {
        capturedSignal = req.signal;
        return {
          functionCalls: [{ name: "get_connections", args: { id: "e1" } }],
        };
      })
      .mockImplementationOnce(
        (req) =>
          new Promise((_resolve, reject) => {
            req.signal?.addEventListener("abort", () => {
              const err = new Error("Aborted in worker");
              err.name = "AbortError";
              reject(err);
            });
          }),
      );

    const handler = createProposerWorkerHandler({
      postMessage: (msg) => posted.push(msg),
      textGeneration: { generateToolTurn },
    });

    await handler({
      data: {
        type: "TOOL_TURN",
        id: "turn-1",
        payload: {
          apiKey: "",
          modelName: "gemini-3.5-flash-lite",
          messages: [{ role: "user", content: "Analyze" }],
          tools: [{ functionDeclarations: VAULT_TOOL_DECLARATIONS }],
        },
      },
    } as MessageEvent);

    expect(capturedSignal).toBeInstanceOf(AbortSignal);
    expect(generateToolTurn.mock.calls[0][0].tools).toEqual([
      { functionDeclarations: VAULT_TOOL_DECLARATIONS },
    ]);
    expect(posted[0]).toEqual({
      type: "TOOL_TURN_RESULT",
      id: "turn-1",
      payload: {
        functionCalls: [{ name: "get_connections", args: { id: "e1" } }],
      },
    });

    const pendingCancel = handler({
      data: {
        type: "TOOL_TURN",
        id: "turn-2",
        payload: {
          apiKey: "",
          modelName: "gemini-3.5-flash-lite",
          messages: [{ role: "user", content: "Cancel me" }],
        },
      },
    } as MessageEvent);

    await handler({
      data: { type: "CANCEL_TOOL_TURN", id: "turn-2" },
    } as MessageEvent);
    await pendingCancel;

    expect(posted[1]).toEqual({
      type: "ERROR",
      id: "turn-2",
      payload: "Aborted in worker",
      errorName: "AbortError",
    });
  });
});
