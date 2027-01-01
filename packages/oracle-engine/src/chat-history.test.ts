import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ChatHistoryService } from "./chat-history.svelte";

const originalBroadcastChannel = globalThis.BroadcastChannel;
const originalURL = globalThis.URL;

describe("ChatHistoryService", () => {
  let service: ChatHistoryService;
  let mockDB: any;

  beforeEach(() => {
    (globalThis as any).BroadcastChannel = vi.fn().mockImplementation(
      class {
        postMessage = vi.fn();
        onmessage = null;
      } as any,
    ) as any;

    service = new ChatHistoryService();
    mockDB = {
      appSettings: {
        get: vi.fn().mockResolvedValue(undefined),
        put: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
      },
    };
  });

  afterEach(() => {
    (globalThis as any).BroadcastChannel = originalBroadcastChannel;
    (globalThis as any).URL = originalURL;
  });

  it("should initialize with empty messages", async () => {
    await service.init(mockDB, "vault-1");
    expect(service.messages).toEqual([]);
  });

  it("should add a message and save to DB", async () => {
    await service.init(mockDB, "vault-1");
    const msg = { id: "1", role: "user", content: "hello" } as any;
    await service.addMessage(msg);
    expect(service.messages.length).toBe(1);
    expect(service.messages[0].id).toBe("1");
    expect(mockDB.appSettings.put).toHaveBeenCalled();
  });

  it("should remove a message", async () => {
    await service.init(mockDB, "vault-1");
    const msg = { id: "1", role: "user", content: "hello" } as any;
    await service.addMessage(msg);
    await service.removeMessage("1");
    expect(service.messages.length).toBe(0);
  });

  it("should initialize and restore blob URLs", async () => {
    (globalThis as any).URL = {
      createObjectURL: vi.fn(() => "restored-url"),
      revokeObjectURL: originalURL?.revokeObjectURL,
    } as any;
    mockDB.appSettings.get.mockResolvedValue({
      value: [
        { id: "1", role: "assistant", imageBlob: new Blob([]), content: "img" },
      ],
    });
    await service.init(mockDB, "vault-1");
    expect(service.messages[0].imageUrl).toBe("restored-url");
    (globalThis as any).URL = originalURL;
  });

  it("should handle removeMessage with blob URL", async () => {
    (globalThis as any).URL = {
      revokeObjectURL: vi.fn(),
      createObjectURL: originalURL?.createObjectURL,
    } as any;
    await service.init(mockDB, "vault-1");
    const msg = { id: "1", role: "assistant", imageUrl: "blob:123" } as any;
    await service.addMessage(msg);
    await service.removeMessage("1");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:123");
    (globalThis as any).URL = originalURL;
  });

  it("should strip blob URLs when saving to DB", async () => {
    await service.init(mockDB, "vault-1");
    const msg = {
      id: "1",
      role: "assistant",
      imageUrl: "blob:123",
      content: "c",
    } as any;

    await service.addMessage(msg);

    const putCall = mockDB.appSettings.put.mock.calls[0][0];
    expect(putCall.value[0].imageUrl).toBeUndefined();
  });

  it("should start wizard", async () => {
    await service.init(mockDB, "vault-1");
    await service.startWizard("connection");
    expect(service.messages[0].type).toBe("wizard");
    expect(service.messages[0].wizardType).toBe("connection");
  });

  it("should update message entity", async () => {
    await service.init(mockDB, "vault-1");
    await service.addMessage({ id: "m1", role: "user", content: "c" } as any);
    service.updateMessageEntity("m1", "e1");
    expect(service.messages[0].archiveTargetId).toBe("e1");
  });

  it("should handle saveToDB error gracefully", async () => {
    await service.init(mockDB, "vault-1");
    mockDB.appSettings.put.mockImplementation(() => {
      throw new Error("IDB fail");
    });

    // Should not throw - errors are silently caught
    await service.addMessage({ id: "1" } as any);
  });

  it("should revoke blob URLs on destroy", async () => {
    (globalThis as any).URL = {
      revokeObjectURL: vi.fn(),
      createObjectURL: originalURL?.createObjectURL,
    } as any;
    await service.init(mockDB, "vault-1");

    const msg = { id: "1", role: "assistant", imageUrl: "blob:test123" } as any;
    await service.addMessage(msg);

    service.destroy();

    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test123");
    (globalThis as any).URL = originalURL;
  });

  it("should handle destroy with no blob URLs", async () => {
    await service.init(mockDB, "vault-1");

    const msg = { id: "1", role: "user", content: "hello" } as any;
    await service.addMessage(msg);

    // Should not throw
    expect(() => service.destroy()).not.toThrow();
  });

  it("should save to DB using the per-vault scoped key", async () => {
    await service.init(mockDB, "vault-abc");
    await service.addMessage({
      id: "1",
      role: "user",
      content: "hello",
    } as any);
    const putCall = mockDB.appSettings.put.mock.calls.at(-1)[0];
    expect(putCall.key).toBe("chat_history_vault-abc");
  });

  it("should migrate messages from the legacy flat key on first init", async () => {
    const legacyMessages = [
      { id: "legacy-1", role: "user", content: "old msg" },
    ];
    mockDB.appSettings.get.mockImplementation(async (key: string) => {
      if (key === "chat_history") return { value: legacyMessages };
      return undefined;
    });

    await service.init(mockDB, "vault-1");

    expect(service.messages).toHaveLength(1);
    expect(service.messages[0].id).toBe("legacy-1");
    expect(mockDB.appSettings.put).toHaveBeenCalledWith(
      expect.objectContaining({ key: "chat_history_vault-1" }),
    );
  });

  describe("switchVault", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("should flush a pending debounced save before switching vault", async () => {
      await service.init(mockDB, "vault-1");
      const msg = { id: "m1", role: "assistant", content: "c" } as any;
      await service.addMessage(msg);
      mockDB.appSettings.put.mockClear();

      // Trigger debounce (timer not yet fired)
      await service.addProposal("m1", { title: "P1" });
      expect(mockDB.appSettings.put).not.toHaveBeenCalled();

      mockDB.appSettings.get.mockResolvedValue(undefined);
      await service.switchVault("vault-2");

      // Flush must have saved under the OLD vault key
      expect(mockDB.appSettings.put).toHaveBeenCalledWith(
        expect.objectContaining({ key: "chat_history_vault-1" }),
      );
    });

    it("should load messages for the new vault after switching", async () => {
      await service.init(mockDB, "vault-1");
      mockDB.appSettings.get.mockResolvedValue({
        value: [{ id: "m2", role: "user", content: "vault-2 msg" }],
      });

      await service.switchVault("vault-2");

      expect(service.messages).toHaveLength(1);
      expect(service.messages[0].id).toBe("m2");
    });

    it("should restore image URLs when loading the new vault", async () => {
      (globalThis as any).URL = {
        createObjectURL: vi.fn(() => "restored-vault-image"),
        revokeObjectURL: originalURL?.revokeObjectURL,
      } as any;
      await service.init(mockDB, "vault-1");
      mockDB.appSettings.get.mockResolvedValue({
        value: [
          {
            id: "m2",
            role: "assistant",
            imageBlob: new Blob([]),
            content: "image",
          },
        ],
      });

      await service.switchVault("vault-2");

      expect(service.messages[0].imageUrl).toBe("restored-vault-image");
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
      (globalThis as any).URL = originalURL;
    });

    it("should revoke blob URLs from the old vault on switch", async () => {
      (globalThis as any).URL = {
        revokeObjectURL: vi.fn(),
        createObjectURL: vi.fn(() => "new-url"),
      } as any;

      await service.init(mockDB, "vault-1");
      service.messages = [
        {
          id: "old",
          role: "assistant",
          content: "c",
          imageUrl: "blob:old",
        } as any,
      ];

      mockDB.appSettings.get.mockResolvedValue(undefined);
      await service.switchVault("vault-2");

      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:old");
      (globalThis as any).URL = originalURL;
    });

    it("should only apply results from the last concurrent switch call", async () => {
      await service.init(mockDB, "vault-1");

      // Two rapid switches: vault-2 then vault-3
      let resolveVault2: (v: any) => void;
      const vault2Promise = new Promise((res) => (resolveVault2 = res));
      mockDB.appSettings.get.mockImplementationOnce(() => vault2Promise);
      mockDB.appSettings.get.mockResolvedValue({
        value: [{ id: "v3-msg", role: "user", content: "from vault 3" }],
      });

      const switch2 = service.switchVault("vault-2");
      const switch3 = service.switchVault("vault-3");

      // Resolve vault-2 after vault-3 has already won the sequence
      resolveVault2!({
        value: [{ id: "v2-msg", role: "user", content: "from vault 2" }],
      });

      await Promise.all([switch2, switch3]);

      // vault-3 wins; vault-2 result must be discarded
      expect(service.messages.every((m) => m.id !== "v2-msg")).toBe(true);
    });
  });

  describe("addProposal", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("should add proposal to message and debounce persistence", async () => {
      await service.init(mockDB, "vault-1");
      const msg = { id: "m1", role: "assistant", content: "c" } as any;
      await service.addMessage(msg);
      mockDB.appSettings.put.mockClear();

      const proposal = { title: "New NPC", type: "character" };
      await service.addProposal("m1", proposal);

      expect(service.messages[0].proposals).toContainEqual(proposal);
      // Should NOT have saved yet due to debounce
      expect(mockDB.appSettings.put).not.toHaveBeenCalled();

      // Fast-forward time
      vi.advanceTimersByTime(500);
      expect(mockDB.appSettings.put).toHaveBeenCalled();
    });

    it("should ignore duplicate proposals by title", async () => {
      await service.init(mockDB, "vault-1");
      const msg = {
        id: "m1",
        role: "assistant",
        content: "c",
        proposals: [{ title: "Existing NPC" }],
      } as any;
      service.messages = [msg];

      await service.addProposal("m1", { title: "Existing NPC" });
      expect(service.messages[0].proposals!.length).toBe(1);
    });

    it("should clear debounce timeout on destroy", async () => {
      await service.init(mockDB, "vault-1");
      const msg = { id: "m1", role: "assistant", content: "c" } as any;
      await service.addMessage(msg);

      await service.addProposal("m1", { title: "P1" });
      service.destroy();

      vi.advanceTimersByTime(500);
      // Should NOT have saved because destroy clears timeout
      expect(mockDB.appSettings.put).toHaveBeenCalledTimes(1); // Only the initial addMessage call
    });
  });

  describe("injected runtime seams", () => {
    it("stamps lastUpdated from the injected clock", async () => {
      const NOW = 1_700_000_000_000;
      const svc = new ChatHistoryService({ now: () => NOW });
      await svc.addMessage({
        id: "m1",
        role: "assistant",
        content: "c",
      } as any);
      expect(svc.lastUpdated).toBe(NOW);
    });

    it("uses the injected id generator for wizard message ids", async () => {
      let n = 0;
      const svc = new ChatHistoryService(
        { now: () => 0 },
        { uuid: () => `wiz-${++n}` },
      );
      await svc.startWizard("merge");
      expect(svc.messages[0].id).toBe("wiz-1");
    });
  });

  it("keeps mentions and assistant source ids through save and reload", async () => {
    await service.init(mockDB, "vault-1");
    const mention = {
      entityId: "e-elara",
      displayName: "Elara Voss",
      entityType: "character",
      start: 4,
      end: 16,
    };
    await service.addMessage({
      id: "u1",
      role: "user",
      content: "Who is @Elara Voss?",
      mentions: [mention],
    } as any);
    await service.addMessage({
      id: "a1",
      role: "assistant",
      content: "She leads the Academy.",
      sourceIds: ["e-elara"],
    } as any);
    const saved = mockDB.appSettings.put.mock.calls.at(-1)[0].value;

    const reloaded = new ChatHistoryService();
    await reloaded.init(
      {
        appSettings: {
          ...mockDB.appSettings,
          get: vi.fn().mockResolvedValue({ value: saved }),
        },
      },
      "vault-1",
    );

    expect(reloaded.messages[0].mentions).toEqual([mention]);
    expect((reloaded.messages[1] as any).sourceIds).toEqual(["e-elara"]);
  });

  it("loads older messages that have no mentions or source ids", async () => {
    const legacy = [{ id: "old", role: "user", content: "Plain question" }];
    await service.init(
      {
        appSettings: {
          ...mockDB.appSettings,
          get: vi.fn().mockResolvedValue({ value: legacy }),
        },
      } as any,
      "vault-1",
    );
    expect(service.messages).toHaveLength(1);
    expect(service.messages[0].mentions).toBeUndefined();
  });

  describe("streaming coalescing and in-place mutation (#6501)", () => {
    function createManualScheduler() {
      let nextId = 1;
      const queue = new Map<number, () => void>();
      return {
        scheduler: {
          schedule: vi.fn((cb: () => void) => {
            const id = nextId++;
            queue.set(id, cb);
            return id;
          }),
          cancel: vi.fn((handle: number) => {
            queue.delete(handle);
          }),
        },
        flushNextFrame: () => {
          const entry = queue.entries().next();
          if (entry.done) return false;
          const [id, cb] = entry.value;
          queue.delete(id);
          cb();
          return true;
        },
        pendingCount: () => queue.size,
      };
    }

    it("coalesces streamed chunks within a frame, mutates in place with zero array reallocation, and makes zero DB writes", async () => {
      const manual = createManualScheduler();
      let now = 100;
      const svc = new ChatHistoryService(
        { now: () => ++now },
        undefined,
        manual.scheduler,
      );
      await svc.init(mockDB, "vault-1");
      await svc.addMessage({ id: "u1", role: "user", content: "hi" } as any);
      await svc.addMessage({
        id: "a1",
        role: "assistant",
        content: "",
      } as any);
      mockDB.appSettings.put.mockClear();

      const arrayRef = svc.messages;
      const siblingRef = svc.messages[0];
      const activeRef = svc.messages[1];

      await svc.updateMessage("a1", { content: "Part 1" }, false);
      await svc.updateMessage("a1", { content: "Part 1 Part 2" }, false);
      await svc.updateMessage("a1", { content: "Part 1 Part 2 Part 3" }, false);

      expect(svc.streamingMessageId).toBe("a1");
      expect(manual.scheduler.schedule).toHaveBeenCalledTimes(1);
      expect(mockDB.appSettings.put).not.toHaveBeenCalled();
      expect(svc.messages[1].content).toBe("");

      manual.flushNextFrame();

      expect(svc.messages).toBe(arrayRef);
      expect(svc.messages[0]).toBe(siblingRef);
      expect(svc.messages[1]).toBe(activeRef);
      expect(svc.messages[1].content).toBe("Part 1 Part 2 Part 3");
      expect(mockDB.appSettings.put).not.toHaveBeenCalled();
    });

    it("ignores streamed updates for messages that are not in history", async () => {
      const manual = createManualScheduler();
      const svc = new ChatHistoryService(
        undefined,
        undefined,
        manual.scheduler,
      );
      await svc.init(mockDB, "vault-1");

      await svc.updateMessage("missing", { content: "ignored" }, false);

      expect(svc.streamingMessageId).toBeNull();
      expect(svc.messages).toEqual([]);
      expect(manual.scheduler.schedule).not.toHaveBeenCalled();
    });

    it("shallow-clones messages in addMessage so external raw mutation does not mask streamed updates", async () => {
      const manual = createManualScheduler();
      let now = 500;
      const svc = new ChatHistoryService(
        { now: () => ++now },
        undefined,
        manual.scheduler,
      );
      await svc.init(mockDB, "vault-1");

      const rawMsg = { id: "a1", role: "assistant", content: "" } as any;
      await svc.addMessage(rawMsg);
      expect(svc.messages[0]).not.toBe(rawMsg);

      // Simulate ChatExecutor mutating rawMsg before calling updateMessage
      rawMsg.content = "mutated externally";
      expect(svc.messages[0].content).toBe("");

      await svc.updateMessage("a1", { content: "mutated externally" }, false);
      svc.flushStreamUpdates("a1");
      expect(svc.messages[0].content).toBe("mutated externally");
    });

    it("flushes pending coalesced patches before immediate persist=true updates and cancels redundant debounce", async () => {
      vi.useFakeTimers();
      try {
        const manual = createManualScheduler();
        const svc = new ChatHistoryService(
          undefined,
          undefined,
          manual.scheduler,
        );
        await svc.init(mockDB, "vault-1");
        await svc.addMessage({
          id: "a1",
          role: "assistant",
          content: "",
        } as any);
        await svc.addProposal("a1", { title: "Draft" });
        mockDB.appSettings.put.mockClear();

        await svc.updateMessage("a1", { content: "Buffered text" }, false);
        const arrayRef = svc.messages;
        await svc.updateMessage("a1", { entityId: "e-1" }, true);

        expect(svc.messages).toBe(arrayRef);
        expect(svc.messages[0].content).toBe("Buffered text");
        expect(svc.messages[0].entityId).toBe("e-1");
        expect(mockDB.appSettings.put).toHaveBeenCalledTimes(1);

        // Pending proposal debounce was cancelled when immediate save ran
        vi.advanceTimersByTime(500);
        expect(mockDB.appSettings.put).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("flushes pending stream updates under the old vault key on switchVault", async () => {
      const manual = createManualScheduler();
      const svc = new ChatHistoryService(
        undefined,
        undefined,
        manual.scheduler,
      );
      await svc.init(mockDB, "vault-1");
      await svc.addMessage({ id: "a1", role: "assistant", content: "" } as any);
      mockDB.appSettings.put.mockClear();

      await svc.updateMessage("a1", { content: "mid-stream text" }, false);
      expect(svc.streamingMessageId).toBe("a1");

      mockDB.appSettings.get.mockResolvedValue(undefined);
      await svc.switchVault("vault-2");

      expect(svc.streamingMessageId).toBeNull();
      expect(mockDB.appSettings.put).toHaveBeenCalledWith(
        expect.objectContaining({
          key: "chat_history_vault-1",
          value: [
            expect.objectContaining({ id: "a1", content: "mid-stream text" }),
          ],
        }),
      );
      expect(manual.pendingCount()).toBe(0);
    });

    it("persists streamed text under old vault key on switchVault even if frame already flushed", async () => {
      const manual = createManualScheduler();
      const svc = new ChatHistoryService(
        undefined,
        undefined,
        manual.scheduler,
      );
      await svc.init(mockDB, "vault-1");
      await svc.addMessage({ id: "a1", role: "assistant", content: "" } as any);
      mockDB.appSettings.put.mockClear();

      await svc.updateMessage(
        "a1",
        { content: "already flushed frame" },
        false,
      );
      manual.flushNextFrame();
      expect(mockDB.appSettings.put).not.toHaveBeenCalled();
      expect(svc.streamingMessageId).toBe("a1");

      mockDB.appSettings.get.mockResolvedValue(undefined);
      await svc.switchVault("vault-2");

      expect(svc.streamingMessageId).toBeNull();
      expect(mockDB.appSettings.put).toHaveBeenCalledWith(
        expect.objectContaining({
          key: "chat_history_vault-1",
          value: [
            expect.objectContaining({
              id: "a1",
              content: "already flushed frame",
            }),
          ],
        }),
      );
    });

    it("cancels pending stream updates on destroy without saving", async () => {
      const manual = createManualScheduler();
      const svc = new ChatHistoryService(
        undefined,
        undefined,
        manual.scheduler,
      );
      await svc.init(mockDB, "vault-1");
      await svc.addMessage({ id: "a1", role: "assistant", content: "" } as any);
      mockDB.appSettings.put.mockClear();

      await svc.updateMessage("a1", { content: "unsaved chunk" }, false);
      expect(svc.streamingMessageId).toBe("a1");

      svc.destroy();

      expect(svc.streamingMessageId).toBeNull();
      expect(manual.scheduler.cancel).toHaveBeenCalled();
      expect(manual.flushNextFrame()).toBe(false);
      expect(svc.messages[0].content).toBe("");
      expect(mockDB.appSettings.put).not.toHaveBeenCalled();
    });

    it("cancels pending stream updates on removeMessage, clearMessages, and setMessages", async () => {
      const manual = createManualScheduler();
      const svc = new ChatHistoryService(
        undefined,
        undefined,
        manual.scheduler,
      );
      await svc.init(mockDB, "vault-1");
      await svc.addMessage({ id: "a1", role: "assistant", content: "" } as any);
      await svc.addMessage({ id: "a2", role: "assistant", content: "" } as any);

      await svc.updateMessage("a1", { content: "temp-1" }, false);
      await svc.removeMessage("a1");
      expect(svc.streamingMessageId).toBeNull();
      manual.flushNextFrame();
      expect(svc.messages.find((m) => m.id === "a1")).toBeUndefined();

      await svc.updateMessage("a2", { content: "temp-2" }, false);
      await svc.setMessages([
        { id: "a2", role: "assistant", content: "final" } as any,
      ]);
      expect(svc.streamingMessageId).toBeNull();
      manual.flushNextFrame();
      expect(svc.messages[0].content).toBe("final");

      await svc.updateMessage("a2", { content: "temp-3" }, false);
      await svc.clearMessages();
      expect(svc.streamingMessageId).toBeNull();
      expect(svc.messages).toEqual([]);
      expect(manual.pendingCount()).toBe(0);
    });

    it("handles saveToDB rejection cleanly when flushing on switchVault", async () => {
      const manual = createManualScheduler();
      const svc = new ChatHistoryService(
        undefined,
        undefined,
        manual.scheduler,
      );
      await svc.init(mockDB, "vault-1");
      await svc.addMessage({ id: "a1", role: "assistant", content: "" } as any);

      await svc.updateMessage("a1", { content: "buffered" }, false);
      mockDB.appSettings.put.mockRejectedValueOnce(
        new Error("QuotaExceededError"),
      );

      await expect(svc.switchVault("vault-2")).resolves.toBeUndefined();
      expect(svc.streamingMessageId).toBeNull();
    });
  });
});
