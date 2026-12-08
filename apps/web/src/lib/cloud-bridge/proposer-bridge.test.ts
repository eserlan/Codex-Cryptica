import { describe, it, expect, vi, beforeEach } from "vitest";
import { VAULT_TOOL_DECLARATIONS } from "@codex/ai-engine/vault-tools";
import { ProposerBridge } from "./proposer-bridge";

describe("ProposerBridge", () => {
  let mockWorker: any;

  beforeEach(() => {
    mockWorker = {
      postMessage: vi.fn(),
      terminate: vi.fn(),
      onmessage: null,
    };
  });

  it("uses injected IdGenerator for worker request IDs", async () => {
    const mockIdGen = { uuid: vi.fn().mockReturnValue("req-proposer-999") };
    const bridge = new ProposerBridge({
      idGenerator: mockIdGen,
      worker: mockWorker,
    });

    const analyzePromise = bridge.analyzeEntity(
      "key",
      "model",
      "vault-1",
      "entity-1",
      "content",
      [],
    );

    expect(mockIdGen.uuid).toHaveBeenCalled();
    expect(mockWorker.postMessage).toHaveBeenCalledWith({
      type: "ANALYZE",
      id: "req-proposer-999",
      payload: {
        apiKey: "key",
        modelName: "model",
        vaultId: "vault-1",
        entityId: "entity-1",
        content: "content",
        availableTargets: [],
      },
    });

    // Simulate successful worker message
    mockWorker.onmessage({
      data: {
        type: "SUCCESS",
        id: "req-proposer-999",
        payload: [{ id: "prop-1" }],
      },
    });

    const result = await analyzePromise;
    expect(result).toEqual([{ id: "prop-1" }]);
  });

  it("handles worker error responses gracefully", async () => {
    const mockIdGen = { uuid: vi.fn().mockReturnValue("req-proposer-err") };
    const bridge = new ProposerBridge({
      idGenerator: mockIdGen,
      worker: mockWorker,
    });

    const analyzePromise = bridge.analyzeEntity(
      "key",
      "model",
      "vault-1",
      "entity-1",
      "content",
      [],
    );

    // Simulate error worker message
    mockWorker.onmessage({
      data: {
        type: "ERROR",
        id: "req-proposer-err",
        payload: "Analysis failed in worker",
      },
    });

    await expect(analyzePromise).rejects.toThrow("Analysis failed in worker");
  });

  it("returns empty array if worker is not initialized", async () => {
    const bridge = new ProposerBridge({ worker: null });
    const result = await bridge.analyzeEntity(
      "key",
      "model",
      "v",
      "e",
      "c",
      [],
    );
    expect(result).toEqual([]);
  });

  it("relays a session token to the worker via postMessage", () => {
    const bridge = new ProposerBridge({ worker: mockWorker });
    bridge.setSessionToken({ token: "abc", expiresAt: 123 });
    expect(mockWorker.postMessage).toHaveBeenCalledWith({
      type: "SESSION_TOKEN",
      payload: { token: "abc", expiresAt: 123 },
    });
  });

  it("does not throw when relaying a session token before the worker is ready", () => {
    const bridge = new ProposerBridge({ worker: null });
    expect(() => bridge.setSessionToken(null)).not.toThrow();
  });

  it("answers a worker's token pull request using the registered provider", async () => {
    const bridge = new ProposerBridge({ worker: mockWorker });
    const provider = vi
      .fn()
      .mockResolvedValue({ token: "pulled-1", expiresAt: 999 });
    bridge.setTokenProvider(provider);

    mockWorker.onmessage({
      data: {
        type: "REQUEST_SESSION_TOKEN",
        id: "req-pull-1",
        payload: { forceRefresh: true },
      },
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(provider).toHaveBeenCalledWith(true);
    expect(mockWorker.postMessage).toHaveBeenCalledWith({
      type: "SESSION_TOKEN_RESPONSE",
      id: "req-pull-1",
      payload: { token: "pulled-1", expiresAt: 999 },
    });
  });

  it("answers a worker's token pull request with null when no provider is wired", async () => {
    new ProposerBridge({ worker: mockWorker });

    mockWorker.onmessage({
      data: { type: "REQUEST_SESSION_TOKEN", id: "req-pull-2" },
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(mockWorker.postMessage).toHaveBeenCalledWith({
      type: "SESSION_TOKEN_RESPONSE",
      id: "req-pull-2",
      payload: null,
    });
  });

  it("answers a worker's token pull request with null when the provider rejects", async () => {
    const bridge = new ProposerBridge({ worker: mockWorker });
    bridge.setTokenProvider(() =>
      Promise.reject(new Error("handshake failed")),
    );

    mockWorker.onmessage({
      data: { type: "REQUEST_SESSION_TOKEN", id: "req-pull-failure" },
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(mockWorker.postMessage).toHaveBeenCalledWith({
      type: "SESSION_TOKEN_RESPONSE",
      id: "req-pull-failure",
      payload: null,
    });
  });

  it("rejects pending requests when terminated", async () => {
    const mockIdGen = { uuid: vi.fn().mockReturnValue("req-term") };
    const bridge = new ProposerBridge({
      idGenerator: mockIdGen,
      worker: mockWorker,
    });

    const promise = bridge.analyzeEntity("key", "model", "v", "e", "c", []);
    bridge.terminate();

    await expect(promise).rejects.toThrow(
      "Proposer worker terminated while request req-term was pending",
    );
  });

  describe("lazy start", () => {
    const analyze = (bridge: ProposerBridge) =>
      bridge.analyzeEntity("key", "model", "v", "e", "content", []);

    it("does not load a worker on construction", () => {
      const loadWorker = vi.fn().mockResolvedValue(mockWorker);
      new ProposerBridge({ loadWorker });
      expect(loadWorker).not.toHaveBeenCalled();
    });

    it("loads once on first analyzeEntity and posts ANALYZE", async () => {
      const loadWorker = vi.fn().mockResolvedValue(mockWorker);
      let n = 0;
      const bridge = new ProposerBridge({
        idGenerator: { uuid: () => `id-${++n}` },
        loadWorker,
      });
      const first = analyze(bridge);
      const second = analyze(bridge);
      await vi.waitFor(() =>
        expect(mockWorker.postMessage).toHaveBeenCalledTimes(2),
      );
      expect(loadWorker).toHaveBeenCalledTimes(1);
      expect(mockWorker.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ type: "ANALYZE", id: "id-1" }),
      );
      expect(mockWorker.onmessage).toBeTypeOf("function");
      mockWorker.onmessage({
        data: { type: "RESULT", id: "id-1", payload: [] },
      });
      mockWorker.onmessage({
        data: { type: "RESULT", id: "id-2", payload: [] },
      });
      await expect(first).resolves.toEqual([]);
      await expect(second).resolves.toEqual([]);
    });

    it("posts a token set before start as SESSION_TOKEN before ANALYZE", async () => {
      const loadWorker = vi.fn().mockResolvedValue(mockWorker);
      const bridge = new ProposerBridge({ loadWorker });
      bridge.setSessionToken({ token: "old", expiresAt: 1 });
      bridge.setSessionToken({ token: "new", expiresAt: 2 });
      void analyze(bridge);
      await vi.waitFor(() =>
        expect(mockWorker.postMessage).toHaveBeenCalledTimes(2),
      );
      expect(mockWorker.postMessage.mock.calls[0][0]).toEqual({
        type: "SESSION_TOKEN",
        payload: { token: "new", expiresAt: 2 },
      });
      expect(mockWorker.postMessage.mock.calls[1][0].type).toBe("ANALYZE");
    });

    it("resolves [] and does not retry when the load fails", async () => {
      const loadWorker = vi.fn().mockRejectedValue(new Error("nope"));
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const bridge = new ProposerBridge({ loadWorker });

      await expect(analyze(bridge)).resolves.toEqual([]);
      await expect(analyze(bridge)).resolves.toEqual([]);

      expect(loadWorker).toHaveBeenCalledTimes(1);
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });
  });

  describe("generateToolTurn", () => {
    it("forwards exact tools payload without signal and resolves TOOL_TURN_RESULT", async () => {
      const controller = new AbortController();
      const mockIdGen = { uuid: vi.fn().mockReturnValue("tool-turn-1") };
      const bridge = new ProposerBridge({
        idGenerator: mockIdGen,
        worker: mockWorker,
      });
      const tools = [{ functionDeclarations: [...VAULT_TOOL_DECLARATIONS] }];

      const pending = bridge.generateToolTurn({
        apiKey: "",
        modelName: "gemini-3.5-flash-lite",
        messages: [{ role: "user", content: "Find links" }],
        tools,
        signal: controller.signal,
      });

      const posted = mockWorker.postMessage.mock.calls[0][0];
      expect(posted).toEqual({
        type: "TOOL_TURN",
        id: "tool-turn-1",
        payload: {
          apiKey: "",
          modelName: "gemini-3.5-flash-lite",
          messages: [{ role: "user", content: "Find links" }],
          tools,
        },
      });
      expect(posted.payload).not.toHaveProperty("signal");
      expect(() => structuredClone(posted)).not.toThrow();

      mockWorker.onmessage({
        data: {
          type: "TOOL_TURN_RESULT",
          id: "tool-turn-1",
          payload: {
            functionCalls: [{ name: "get_connections", args: { id: "e1" } }],
          },
        },
      });

      await expect(pending).resolves.toEqual({
        functionCalls: [{ name: "get_connections", args: { id: "e1" } }],
      });
    });

    it("rejects immediately when signal is already aborted and cancels mid-flight turns", async () => {
      const preAborted = new AbortController();
      preAborted.abort();
      const bridge = new ProposerBridge({
        idGenerator: { uuid: vi.fn().mockReturnValue("tool-turn-2") },
        worker: mockWorker,
      });

      await expect(
        bridge.generateToolTurn({
          apiKey: "",
          modelName: "model",
          messages: [{ role: "user", content: "Hi" }],
          signal: preAborted.signal,
        }),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(mockWorker.postMessage).not.toHaveBeenCalled();

      const midFlight = new AbortController();
      const pending = bridge.generateToolTurn({
        apiKey: "",
        modelName: "model",
        messages: [{ role: "user", content: "Hi" }],
        signal: midFlight.signal,
      });

      midFlight.abort();
      await expect(pending).rejects.toMatchObject({ name: "AbortError" });
      expect(mockWorker.postMessage).toHaveBeenCalledWith({
        type: "CANCEL_TOOL_TURN",
        id: "tool-turn-2",
      });
    });

    it("degrades gracefully when worker is unavailable", async () => {
      const bridge = new ProposerBridge({ worker: null });
      await expect(
        bridge.generateToolTurn({
          apiKey: "",
          modelName: "model",
          messages: [{ role: "user", content: "Hi" }],
        }),
      ).resolves.toEqual({ text: "" });
    });
  });
});
