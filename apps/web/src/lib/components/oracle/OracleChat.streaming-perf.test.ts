/** @vitest-environment jsdom */

import { cleanup, render } from "@testing-library/svelte";
import { tick } from "svelte";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import DOMPurify from "dompurify";
import * as editorCore from "editor-core";
import { ChatHistoryService, type FrameScheduler } from "@codex/oracle-engine";
import { OracleChatManager } from "#lib/stores/oracle/chat-manager.svelte.js";
import { parserService } from "#lib/services/parser.js";

const env = vi.hoisted(() => {
  const vault = {
    activeVaultId: "v1",
    isGuest: false,
    defaultVisibility: "visible" as const,
    selectedEntityId: null as string | null,
    entities: {
      "entity-1": {
        id: "entity-1",
        title: "Elara Voss",
        type: "character",
        status: "published",
      },
    } as Record<string, any>,
  };

  const ui = {
    pendingPrompt: null as string | null,
    takePendingPrompt() {
      const prompt = this.pendingPrompt;
      this.pendingPrompt = null;
      return prompt;
    },
  };

  const oracle = {
    ui,
    vault,
    chat: null as OracleChatManager | null,
    context: {
      isAdventureContextBlocked: () => false,
      isGuestSession: () => false,
      diagnosticTurnCount: 0,
      getDiagnosticSnapshotJson: () => null,
      clearDiagnostics: vi.fn(),
      adventureContext: {
        availableAdventures: [],
        selection: { mode: "off", selectedIds: [] },
        refreshAvailable: vi.fn(),
        syncVault: vi.fn(),
      },
    },
    get messages() {
      return this.chat?.messages ?? [];
    },
    isEnabled: true,
    isLoading: false,
    isThinking: false,
    undoStack: [] as any[],
    tier: "lite" as const,
    activeStyleTitle: null as string | null,
    ask: vi.fn(),
    updateMessageEntity: vi.fn(),
    drawMessage: vi.fn(),
  };

  return { oracle, vault };
});

vi.mock("editor-core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("editor-core")>();
  return {
    ...actual,
    parseOracleResponse: vi.fn(actual.parseOracleResponse),
  };
});

vi.mock("./link-entity-html", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./link-entity-html")>();
  return {
    ...actual,
    linkEntityTitlesInHtml: vi.fn(actual.linkEntityTitlesInHtml),
  };
});

vi.mock("#lib/stores/oracle.svelte.js", () => ({
  oracle: env.oracle,
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: env.vault,
}));

vi.mock("#lib/stores/graph.svelte.js", () => ({
  graph: {},
}));

import OracleChat from "./OracleChat.svelte";
import { linkEntityTitlesInHtml } from "./link-entity-html";

function createManualScheduler(): {
  scheduler: FrameScheduler;
  flushNextFrame: () => boolean;
  pendingCount: () => number;
} {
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

describe("OracleChat streaming performance & cross-layer contract", () => {
  const originalAnimate = Element.prototype.animate;
  const originalScrollTo = HTMLElement.prototype.scrollTo;
  const OriginalDOMParser = globalThis.DOMParser;
  let installedAnimateStub = false;
  let installedScrollToStub = false;
  let domParserCalls = 0;

  let mockDb: {
    appSettings: {
      get: ReturnType<typeof vi.fn>;
      put: ReturnType<typeof vi.fn>;
    };
  };
  let manual: ReturnType<typeof createManualScheduler>;
  let chatHistoryService: ChatHistoryService;
  let chatManager: OracleChatManager;
  let parseSpy: ReturnType<typeof vi.spyOn>;
  let sanitizeSpy: ReturnType<typeof vi.spyOn>;

  beforeAll(() => {
    if (!Element.prototype.animate) {
      Element.prototype.animate = vi.fn().mockReturnValue({
        finished: Promise.resolve(),
        cancel: vi.fn(),
      });
      installedAnimateStub = true;
    }
    if (!HTMLElement.prototype.scrollTo) {
      HTMLElement.prototype.scrollTo = vi.fn();
      installedScrollToStub = true;
    }
  });

  afterAll(() => {
    if (installedAnimateStub) {
      Element.prototype.animate = originalAnimate;
    }
    if (installedScrollToStub) {
      HTMLElement.prototype.scrollTo = originalScrollTo;
    }
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    domParserCalls = 0;
    (globalThis as any).DOMParser =
      class TrackingDOMParser extends OriginalDOMParser {
        parseFromString(str: string, type: DOMParserSupportedType) {
          domParserCalls++;
          return super.parseFromString(str, type);
        }
      };

    mockDb = {
      appSettings: {
        get: vi.fn().mockResolvedValue(undefined),
        put: vi.fn().mockResolvedValue(undefined),
      },
    };
    manual = createManualScheduler();
    chatHistoryService = new ChatHistoryService(
      undefined,
      undefined,
      manual.scheduler,
    );
    chatManager = new OracleChatManager({
      chatHistoryService,
      context: env.oracle.context,
    } as any);
    env.oracle.chat = chatManager;
    await chatHistoryService.init(mockDb, "v1");

    parseSpy = vi
      .spyOn(parserService, "parse")
      .mockImplementation(async (content: string) => `<p>${content}</p>`);
    sanitizeSpy = vi
      .spyOn(DOMPurify, "sanitize")
      .mockImplementation((html: any) => String(html));
  });

  afterEach(() => {
    cleanup();
    chatHistoryService.destroy();
    parseSpy.mockRestore();
    sanitizeSpy.mockRestore();
    vi.mocked(editorCore.parseOracleResponse).mockClear();
    vi.mocked(linkEntityTitlesInHtml).mockClear();
    (globalThis as any).DOMParser = OriginalDOMParser;
    vi.useRealTimers();
  });

  it("streams 2,000 chunks across 20 frames into a 200-message history with zero sibling work, deferred DOMParser, and single completion write", async () => {
    const seeded = Array.from({ length: 200 }, (_, i) => ({
      id: `seed-${i}`,
      role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content:
        i % 2 === 0
          ? `Question ${i}`
          : `Seeded reply ${i} referencing Elara Voss.`,
      sources: i % 2 === 1 ? ["entity-1"] : undefined,
    }));
    await chatHistoryService.setMessages(seeded);

    const { container } = render(OracleChat);
    await tick();
    await vi.runAllTimersAsync();
    await tick();

    // Add active streaming assistant message, then clear initial mount spies.
    await chatHistoryService.addMessage({
      id: "stream-assistant",
      role: "assistant",
      content: "",
      sources: ["entity-1"],
    });
    await tick();

    mockDb.appSettings.put.mockClear();
    parseSpy.mockClear();
    sanitizeSpy.mockClear();
    vi.mocked(editorCore.parseOracleResponse).mockClear();
    vi.mocked(linkEntityTitlesInHtml).mockClear();
    domParserCalls = 0;

    const arrayRef = chatHistoryService.messages;
    const siblingRef = chatHistoryService.messages[1];
    const activeMsgRef = chatHistoryService.messages.at(-1);

    const wallStart = performance.now();
    let streamedText = "Elara Voss reports: ";

    // 20 frames * 100 chunks = 2,000 streamed chunks
    for (let frame = 0; frame < 20; frame++) {
      for (let c = 0; c < 100; c++) {
        streamedText += `w${frame}_${c} `;
        await chatHistoryService.updateMessage(
          "stream-assistant",
          { content: streamedText },
          false,
        );
      }

      expect(manual.flushNextFrame()).toBe(true);
      await tick();
      await vi.advanceTimersByTimeAsync(16);

      // Zero reallocation and zero DB writes during streaming
      expect(chatHistoryService.messages).toBe(arrayRef);
      expect(chatHistoryService.messages[1]).toBe(siblingRef);
      expect(chatHistoryService.messages.at(-1)).toBe(activeMsgRef);
      expect(chatHistoryService.streamingMessageId).toBe("stream-assistant");
      expect(mockDb.appSettings.put).not.toHaveBeenCalled();

      // Zero parseOracleResponse and zero DOMParser/linkEntityTitlesInHtml during streaming
      expect(editorCore.parseOracleResponse).not.toHaveBeenCalled();
      expect(linkEntityTitlesInHtml).not.toHaveBeenCalled();
      expect(domParserCalls).toBe(0);
    }

    // Complete the stream and persist once
    chatHistoryService.flushStreamUpdates();
    const finalMessages = chatHistoryService.messages.map((m) =>
      m.id === "stream-assistant" ? { ...m, sources: ["entity-1"] } : m,
    );
    await chatHistoryService.setMessages(finalMessages);
    await tick();
    await vi.runAllTimersAsync();
    await tick();

    const wallElapsedMs = performance.now() - wallStart;

    expect(chatHistoryService.streamingMessageId).toBeNull();
    expect(mockDb.appSettings.put).toHaveBeenCalledTimes(1);

    // Exactly 1 parseOracleResponse and 1 DOMParser/linkEntityTitlesInHtml run (for the completed message; 0 for siblings)
    expect(editorCore.parseOracleResponse).toHaveBeenCalledTimes(1);
    expect(linkEntityTitlesInHtml).toHaveBeenCalledTimes(1);
    expect(domParserCalls).toBe(1);

    // Throttled Markdown renders (far below 2,000 chunks and 20 frames) and every preview sanitized
    expect(parseSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(parseSpy.mock.calls.length).toBeLessThanOrEqual(6);
    expect(sanitizeSpy.mock.calls.length).toBe(parseSpy.mock.calls.length);

    // Linked entity title appears in the completed message DOM
    const linkedAnchors = container.querySelectorAll(
      'a[data-entity-id="entity-1"]',
    );
    expect(linkedAnchors.length).toBeGreaterThanOrEqual(1);
    expect(linkedAnchors[linkedAnchors.length - 1]?.textContent).toBe(
      "Elara Voss",
    );

    // Generous CI-safe wall-clock ceiling (jsdom micro-benchmark; not real browser frame profiling)
    expect(wallElapsedMs).toBeLessThan(5000);
  });

  it("clears streamingMessageId and cancels pending frames on abort without resurrecting deleted message", async () => {
    await chatHistoryService.addMessage({
      id: "user-1",
      role: "user",
      content: "Tell me a secret",
    });
    await chatHistoryService.addMessage({
      id: "abort-assistant",
      role: "assistant",
      content: "",
    });
    render(OracleChat);
    await tick();
    mockDb.appSettings.put.mockClear();

    await chatHistoryService.updateMessage(
      "abort-assistant",
      { content: "Partial aborted reply" },
      false,
    );
    expect(chatManager.streamingMessageId).toBe("abort-assistant");
    expect(manual.pendingCount()).toBe(1);

    // Abort path: cancel pending stream updates and clear streamingMessageId before removing
    chatHistoryService.cancelStreamUpdates("abort-assistant");
    chatHistoryService.setStreamingMessageId(null);
    await chatHistoryService.setMessages(
      chatHistoryService.messages.filter((m) => m.id !== "abort-assistant"),
    );
    await tick();

    expect(chatManager.streamingMessageId).toBeNull();
    expect(manual.pendingCount()).toBe(0);
    expect(
      chatHistoryService.messages.some((m) => m.id === "abort-assistant"),
    ).toBe(false);
    expect(mockDb.appSettings.put).toHaveBeenCalledTimes(1);
  });

  it("cancels pending controller render timers cleanly when OracleChat unmounts mid-stream", async () => {
    await chatHistoryService.addMessage({
      id: "unmount-assistant",
      role: "assistant",
      content: "",
    });
    const { unmount } = render(OracleChat);
    await tick();

    parseSpy.mockClear();
    sanitizeSpy.mockClear();

    // Chunk 1 -> leading render
    await chatHistoryService.updateMessage(
      "unmount-assistant",
      { content: "First chunk" },
      false,
    );
    expect(manual.flushNextFrame()).toBe(true);
    await tick();
    expect(parseSpy).toHaveBeenCalledTimes(1);

    // Chunk 2 within 100ms -> schedules trailing render timer
    await vi.advanceTimersByTimeAsync(16);
    await chatHistoryService.updateMessage(
      "unmount-assistant",
      { content: "First chunk Second chunk" },
      false,
    );
    expect(manual.flushNextFrame()).toBe(true);
    await tick();
    expect(parseSpy).toHaveBeenCalledTimes(1);

    // Unmount mid-stream before trailing timer fires
    unmount();
    await vi.advanceTimersByTimeAsync(200);
    expect(parseSpy).toHaveBeenCalledTimes(1);
    expect(sanitizeSpy).toHaveBeenCalledTimes(1);
  });

  it("flushes partial streamed text and clears streamingMessageId on mid-stream error", async () => {
    await chatHistoryService.addMessage({
      id: "user-err",
      role: "user",
      content: "Describe Elara Voss",
    });
    await chatHistoryService.addMessage({
      id: "err-assistant",
      role: "assistant",
      content: "",
      sources: ["entity-1"],
    });
    const { container } = render(OracleChat);
    await tick();
    await vi.runAllTimersAsync();
    await tick();

    mockDb.appSettings.put.mockClear();
    parseSpy.mockClear();
    vi.mocked(editorCore.parseOracleResponse).mockClear();
    vi.mocked(linkEntityTitlesInHtml).mockClear();
    domParserCalls = 0;

    // Buffer partial chunks without flushing a frame yet
    await chatHistoryService.updateMessage(
      "err-assistant",
      { content: "Elara Voss began" },
      false,
    );
    await chatHistoryService.updateMessage(
      "err-assistant",
      { content: "Elara Voss began speaking before" },
      false,
    );
    expect(chatManager.streamingMessageId).toBe("err-assistant");
    expect(mockDb.appSettings.put).not.toHaveBeenCalled();

    // Error handler path: flush buffered partial text, clear streamingMessageId, add error message
    chatHistoryService.flushStreamUpdates();
    chatHistoryService.setStreamingMessageId(null);
    await chatHistoryService.addMessage({
      id: "err-sys",
      role: "system",
      content: "Stream failed.",
    });
    await tick();
    await vi.runAllTimersAsync();
    await tick();

    expect(chatManager.streamingMessageId).toBeNull();
    expect(chatHistoryService.messages[1].content).toBe(
      "Elara Voss began speaking before",
    );
    expect(mockDb.appSettings.put).toHaveBeenCalledTimes(1);
    expect(domParserCalls).toBe(1);
    expect(
      container.querySelector('a[data-entity-id="entity-1"]')?.textContent,
    ).toBe("Elara Voss");
  });
});
