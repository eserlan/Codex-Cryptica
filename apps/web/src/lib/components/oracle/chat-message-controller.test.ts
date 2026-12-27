import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { ORACLE_EVENTS } from "@codex/oracle-engine";
import { ChatMessageController } from "./chat-message-controller.svelte";

vi.mock("$app/environment", () => ({ browser: true }));
vi.mock("dompurify", () => ({
  default: { sanitize: vi.fn((html: string) => html) },
}));
vi.mock("@codex/events", () => ({
  appEventBus: { subscribe: vi.fn() },
}));
vi.mock("#lib/services/ClipboardService.js", () => ({
  clipboardService: { copyHtmlAndText: vi.fn() },
}));
vi.mock("#lib/services/parser.js", () => ({
  parserService: { parse: vi.fn() },
}));
vi.mock("#lib/services/RevisionService.svelte.js", () => ({
  revisionService: { pendingDraft: null },
}));
vi.mock("#lib/stores/graph.svelte.js", () => ({
  graph: {},
}));
vi.mock("#lib/stores/oracle.svelte.js", () => ({
  oracle: { updateMessageEntity: vi.fn() },
}));
vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: { isGuest: false, entities: {} },
}));
vi.mock("./chat-message.actions", () => ({
  ChatMessageActions: vi.fn(),
}));

describe("ChatMessageController", () => {
  let oracle: any;
  let vault: any;
  let parserService: any;
  let clipboardService: any;
  let domPurify: any;
  let appEventBus: any;
  let revisionService: any;
  let actions: any;

  beforeEach(() => {
    vi.useFakeTimers();
    oracle = {
      updateMessageEntity: vi.fn().mockResolvedValue(undefined),
    };
    vault = {
      isGuest: false,
      entities: {
        existing: { id: "existing", title: "Existing" },
      },
    };
    parserService = {
      parse: vi.fn().mockResolvedValue("<p>Rendered</p>"),
    };
    clipboardService = {
      copyHtmlAndText: vi.fn().mockResolvedValue(true),
    };
    domPurify = {
      sanitize: vi
        .fn()
        .mockImplementation((html: string) =>
          html.replace("Rendered", "Clean"),
        ),
    };
    appEventBus = {
      subscribe: vi.fn().mockReturnValue(vi.fn()),
    };
    revisionService = {
      pendingDraft: null,
    };
    actions = {
      applySmart: vi.fn().mockImplementation(({ setSaved }) => setSaved(true)),
      createAsNode: vi
        .fn()
        .mockImplementation(({ setSaved }) => setSaved(true)),
      copyToChronicle: vi
        .fn()
        .mockImplementation(({ setSaved }) => setSaved(true)),
      copyToLore: vi.fn().mockImplementation(({ setSaved }) => setSaved(true)),
      undo: vi.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function createController(
    overrides: Partial<{
      streamRenderIntervalMs: number;
      now: () => number;
    }> = {},
  ) {
    return new ChatMessageController({
      oracle,
      vault,
      parserService,
      clipboardService,
      domPurify,
      appEventBus,
      revisionService,
      browser: true,
      actions,
      ...overrides,
    });
  }

  it("renders, sanitizes, and caches message html", async () => {
    const controller = createController();

    await controller.renderContent({ content: "hello" });
    await controller.renderContent({ content: "hello" });

    expect(parserService.parse).toHaveBeenCalledTimes(1);
    expect(parserService.parse).toHaveBeenCalledWith("hello");
    expect(domPurify.sanitize).toHaveBeenCalledWith("<p>Rendered</p>", {
      ALLOWED_URI_REGEXP: expect.any(RegExp),
    });
    expect(controller.htmlCache).toBe("<p>Clean</p>");
  });

  it("copies cached rich text and resets copied state", async () => {
    const controller = createController();
    await controller.renderContent({ content: "raw markdown" });

    await controller.copyToClipboard({ content: "raw markdown" });

    expect(clipboardService.copyHtmlAndText).toHaveBeenCalledWith(
      "<p>Clean</p>",
      "raw markdown",
    );
    expect(parserService.parse).toHaveBeenCalledTimes(1);
    expect(controller.isCopied).toBe(true);

    vi.advanceTimersByTime(2000);
    expect(controller.isCopied).toBe(false);
  });

  it("re-renders clipboard html when cached content is stale", async () => {
    const controller = createController();
    parserService.parse
      .mockResolvedValueOnce("<p>Old Rendered</p>")
      .mockResolvedValueOnce("<p>Fresh Rendered</p>");

    await controller.renderContent({ content: "old markdown" });
    await controller.copyToClipboard({ content: "fresh markdown" });

    expect(parserService.parse).toHaveBeenCalledTimes(2);
    expect(parserService.parse).toHaveBeenLastCalledWith("fresh markdown");
    expect(clipboardService.copyHtmlAndText).toHaveBeenCalledWith(
      "<p>Fresh Clean</p>",
      "fresh markdown",
    );
  });

  it("subscribes to undo events, clears matching saved state, and cleans up on destroy", () => {
    const controller = createController();
    const unsubscribe = vi.fn();
    appEventBus.subscribe.mockReturnValue(unsubscribe);
    controller.isSaved = true;

    controller.subscribeToUndo({ id: "message-1" });
    const listener = appEventBus.subscribe.mock.calls[0][1];
    listener({
      type: ORACLE_EVENTS.UNDO_PERFORMED,
      payload: { messageId: "other" },
    });
    expect(controller.isSaved).toBe(true);

    listener({
      type: ORACLE_EVENTS.UNDO_PERFORMED,
      payload: { messageId: "message-1" },
    });
    expect(controller.isSaved).toBe(false);

    controller.destroy();
    controller.destroy();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("consumes selected entity links and resets selection state", async () => {
    const controller = createController();
    controller.selectedEntityId = "target";
    controller.isSelectingEntity = true;

    await controller.consumeSelectedEntity({ id: "message-2" });

    expect(oracle.updateMessageEntity).toHaveBeenCalledWith(
      "message-2",
      "target",
    );
    expect(controller.selectedEntityId).toBeNull();
    expect(controller.isSelectingEntity).toBe(false);
  });

  it("deduplicates visible discovery proposals and filters guest-only entities", () => {
    const controller = createController();
    const proposals = [
      { title: "Existing", entityId: "existing", confidence: 0.9 },
      { title: "Existing", entityId: "existing", confidence: 0.8 },
      { title: "Missing", entityId: "missing", confidence: 0.9 },
      { title: "New", entityId: null, confidence: 0.9 },
    ];

    expect(
      controller.getVisibleProposals({ proposals } as any).map((p) => p.title),
    ).toEqual(["Existing", "Missing", "New"]);

    vault.isGuest = true;
    expect(
      controller.getVisibleProposals({ proposals } as any).map((p) => p.title),
    ).toEqual(["Existing"]);
  });

  it("wraps message actions with active and saved state", async () => {
    const controller = createController();

    await controller.applySmart({
      message: { id: "message-3", content: "content" } as any,
      parsed: { title: "Title" },
      activeEntityId: "existing",
    });

    expect(actions.applySmart).toHaveBeenCalled();
    expect(controller.isSaved).toBe(true);
    expect(controller.activeAction).toBeNull();
  });

  it("throttles streaming renders with leading and trailing edges and sanitizes every preview", async () => {
    let clock = 0;
    const controller = createController({
      streamRenderIntervalMs: 100,
      now: () => clock,
    });
    parserService.parse.mockImplementation(
      async (content: string) => `<p>${content}</p>`,
    );
    domPurify.sanitize.mockImplementation((html: string) => `safe:${html}`);

    // Leading edge fires immediately even when clock starts at 0
    await controller.renderContent({ content: "c1" }, { isStreaming: true });
    expect(parserService.parse).toHaveBeenCalledTimes(1);
    expect(parserService.parse).toHaveBeenLastCalledWith("c1");
    expect(domPurify.sanitize).toHaveBeenCalledTimes(1);
    expect(controller.htmlCache).toBe("safe:<p>c1</p>");

    // Chunks within 100ms coalesce into a single trailing render at t=100 (throttle, not debounce)
    clock = 20;
    await controller.renderContent({ content: "c2" }, { isStreaming: true });
    clock = 60;
    await controller.renderContent({ content: "c3" }, { isStreaming: true });
    expect(parserService.parse).toHaveBeenCalledTimes(1);

    clock = 100;
    await vi.advanceTimersByTimeAsync(80);
    expect(parserService.parse).toHaveBeenCalledTimes(2);
    expect(parserService.parse).toHaveBeenLastCalledWith("c3");
    expect(domPurify.sanitize).toHaveBeenCalledTimes(2);
    expect(controller.htmlCache).toBe("safe:<p>c3</p>");

    // Next interval schedules trailing edge at t=200
    clock = 130;
    await controller.renderContent({ content: "c4" }, { isStreaming: true });
    expect(parserService.parse).toHaveBeenCalledTimes(2);

    clock = 200;
    await vi.advanceTimersByTimeAsync(70);
    expect(parserService.parse).toHaveBeenCalledTimes(3);
    expect(parserService.parse).toHaveBeenLastCalledWith("c4");
    expect(domPurify.sanitize).toHaveBeenCalledTimes(3);
  });

  it("flushes immediately and cancels pending trailing timer when isStreaming becomes false", async () => {
    let clock = 1000;
    const controller = createController({
      streamRenderIntervalMs: 100,
      now: () => clock,
    });
    parserService.parse.mockImplementation(
      async (content: string) => `<p>${content}</p>`,
    );

    await controller.renderContent({ content: "c1" }, { isStreaming: true });
    clock = 1020;
    await controller.renderContent({ content: "c2" }, { isStreaming: true });
    expect(parserService.parse).toHaveBeenCalledTimes(1);

    clock = 1040;
    await controller.renderContent(
      { content: "c2 final" },
      { isStreaming: false },
    );
    expect(parserService.parse).toHaveBeenCalledTimes(2);
    expect(parserService.parse).toHaveBeenLastCalledWith("c2 final");
    expect(controller.htmlCache).toBe("<p>c2 final</p>");

    // Cancelled trailing timer must not fire
    await vi.advanceTimersByTimeAsync(200);
    expect(parserService.parse).toHaveBeenCalledTimes(2);
  });

  it("discards stale async parse successes and stale rejections", async () => {
    const controller = createController();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const slowSuccess = Promise.withResolvers<string>();
    const slowFailure = Promise.withResolvers<string>();
    parserService.parse
      .mockImplementationOnce(() => slowSuccess.promise)
      .mockResolvedValueOnce("<p>Rendered Fresh</p>")
      .mockImplementationOnce(() => slowFailure.promise)
      .mockResolvedValueOnce("<p>Rendered Final</p>");

    // 1. Stale success discarded
    const first = controller.renderContent({ content: "stale-ok" });
    const second = controller.renderContent({ content: "fresh-ok" });
    await second;
    expect(controller.htmlCache).toBe("<p>Clean Fresh</p>");

    slowSuccess.resolve("<p>Rendered Stale</p>");
    await first;
    expect(controller.htmlCache).toBe("<p>Clean Fresh</p>");

    // 2. Stale rejection discarded
    const third = controller.renderContent({ content: "stale-err" });
    const fourth = controller.renderContent({ content: "final-ok" });
    await fourth;
    expect(controller.htmlCache).toBe("<p>Clean Final</p>");

    slowFailure.reject(new Error("boom"));
    await third;
    expect(controller.htmlCache).toBe("<p>Clean Final</p>");
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("bypasses pending render throttle in copyToClipboard and cancels duplicate timer", async () => {
    let clock = 1000;
    const controller = createController({
      streamRenderIntervalMs: 100,
      now: () => clock,
    });
    parserService.parse.mockImplementation(
      async (content: string) => `<p>${content}</p>`,
    );

    await controller.renderContent({ content: "c1" }, { isStreaming: true });
    clock = 1020;
    await controller.renderContent({ content: "c2" }, { isStreaming: true });

    clock = 1030;
    await controller.copyToClipboard({ content: "c2" });

    expect(parserService.parse).toHaveBeenCalledTimes(2);
    expect(clipboardService.copyHtmlAndText).toHaveBeenCalledWith(
      "<p>c2</p>",
      "c2",
    );

    // Pending trailing timer was cancelled
    await vi.advanceTimersByTimeAsync(200);
    expect(parserService.parse).toHaveBeenCalledTimes(2);
  });

  it("cancels pending render timers and ignores late parse results after destroy", async () => {
    let clock = 1000;
    const controller = createController({
      streamRenderIntervalMs: 100,
      now: () => clock,
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    // Pending timer cancelled by destroy
    await controller.renderContent({ content: "c1" }, { isStreaming: true });
    clock = 1020;
    await controller.renderContent({ content: "c2" }, { isStreaming: true });

    const inFlight = Promise.withResolvers<string>();
    parserService.parse.mockImplementationOnce(() => inFlight.promise);
    const pendingRender = controller.renderContent(
      { content: "c3" },
      { isStreaming: false },
    );

    controller.destroy();
    await vi.advanceTimersByTimeAsync(200);
    expect(parserService.parse).toHaveBeenCalledTimes(2);

    inFlight.reject(new Error("late failure after unmount"));
    await pendingRender;
    expect(controller.htmlCache).toBe("<p>Clean</p>");
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
