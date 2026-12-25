/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";

const hub = vi.hoisted(() => ({
  addEntity: vi.fn(() => "entity-1"),
  addProvenance: vi.fn(),
}));
const track = vi.hoisted(() => vi.fn());

vi.mock("$app/environment", () => ({ browser: true, dev: false }));
vi.mock("#lib/stores/session-hub.svelte.js", () => ({ sessionHubStore: hub }));
vi.mock("#lib/stores/online.svelte.js", () => ({
  onlineStatus: { current: true },
}));
vi.mock("#lib/services/analytics/zaraz-analytics.js", () => ({
  trackEvent: track,
}));

import { useGeneratorSession } from "./use-generator-session.svelte";

const output = {
  type: "character" as const,
  title: "Mira",
  summary: "A rogue",
  content: "Body",
  lore: "Lore",
  labels: [],
  status: "draft" as const,
};

function setup(
  options: {
    beginDemand?: () => (result: unknown) => void;
    onDemandSkip?: (reason: "forceAI skipped" | "automatic skipped") => void;
    generate?: ReturnType<typeof vi.fn>;
    autoGenerateExplicit?: boolean;
    aiModeRequired?: boolean;
    supportsStreaming?: boolean;
    generatorType?: string;
    documentLayout?: { content: string; lore: string };
    curatedCues?: string[];
    initialDraft?: typeof output | null;
    initialDraftIsUserGenerated?: boolean;
  } = {},
) {
  const generate = options.generate ?? vi.fn(async () => output);
  let canonicalPath = $state("/generators/npc");
  let curatedCues = $state(options.curatedCues ?? []);
  let initialDraft = $state<typeof output | null>(options.initialDraft ?? null);
  let initialDraftIsUserGenerated = $state(
    options.initialDraftIsUserGenerated ?? false,
  );
  let session!: ReturnType<typeof useGeneratorSession>;
  const cleanup = $effect.root(() => {
    session = useGeneratorSession({
      getCanonicalPath: () => canonicalPath,
      getInitialDraft: () => initialDraft,
      getInitialDraftIsUserGenerated: () => initialDraftIsUserGenerated,
      getAutoGenerateExplicit: () => options.autoGenerateExplicit ?? true,
      getAiModeRequired: () => options.aiModeRequired ?? false,
      getSupportsStreaming: () => options.supportsStreaming ?? false,
      getSingleColumn: () => false,
      getGeneratorType: () => options.generatorType ?? "npc",
      getDocumentLayout: () =>
        options.documentLayout ?? { content: "Body", lore: "Lore" },
      getContextSelection: () => ({ entities: [], trimmed: false }) as never,
      getOutputCard: () => null,
      getCuratedCues: () => curatedCues,
      beginDemand: options.beginDemand,
      onDemandSkip: options.onDemandSkip,
      generate: generate as never,
    });
  });
  flushSync();
  return {
    session,
    generate,
    cleanup,
    setCanonicalPath(path: string) {
      canonicalPath = path;
      flushSync();
    },
    setCuratedCues(cues: string[]) {
      curatedCues = cues;
      flushSync();
    },
    setInitialDraft(draft: typeof output | null, isUserGenerated: boolean) {
      initialDraft = draft;
      initialDraftIsUserGenerated = isUserGenerated;
      flushSync();
    },
  };
}

describe("useGeneratorSession", () => {
  let cleanup: (() => void) | undefined;
  beforeEach(() => {
    hub.addEntity.mockClear();
    hub.addProvenance.mockClear();
    track.mockClear();
  });
  afterEach(() => cleanup?.());

  it("records a BBEG's original public face and GM lore in the Session Hub even when the preview promotes it", async () => {
    const villain = {
      ...output,
      summary: "",
      content: "Public face",
      lore: "GM secret plan",
      labels: ["villain", "npc-generator", "imported-draft"],
    };
    const ctx = setup({
      generate: vi.fn(async () => villain),
      generatorType: "bbeg-generator",
      documentLayout: { content: "Public face\nGM secret plan", lore: "" },
    });
    cleanup = ctx.cleanup;
    await ctx.session.handleGenerate();
    expect(hub.addEntity).toHaveBeenCalledOnce();
    expect(hub.addEntity).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "character",
        content: villain.content,
        lore: villain.lore,
        labels: villain.labels,
      }),
    );
    expect(ctx.session.generatedData).toEqual(villain);
  });

  it("records NPC Full Dossier source notes privately instead of the preview layout", async () => {
    const npc = {
      ...output,
      summary: "",
      content: "Known details",
      lore: "### At a Glance\n- **Secret**: Hidden ledger",
      labels: ["npc-generator"],
    };
    const ctx = setup({
      generate: vi.fn(async () => npc),
      generatorType: "npc",
      documentLayout: { content: "Known details and Hidden ledger", lore: "" },
    });
    cleanup = ctx.cleanup;
    await ctx.session.handleGenerate();
    expect(hub.addEntity).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "character",
        content: npc.content,
        lore: npc.lore,
      }),
    );
  });

  it("keeps Urban Faction summaries with GM notes in the Session Hub", async () => {
    const secret = "The mayor secretly controls the faction.";
    const faction = {
      ...output,
      type: "faction" as const,
      summary: secret,
      content: "### Secret\nThe mayor controls the faction.",
      lore: "### Rival Faction\nThe city watch is closing in.",
    };
    const ctx = setup({
      generate: vi.fn(async () => faction),
      generatorType: "urban-fantasy-faction",
    });
    cleanup = ctx.cleanup;

    await ctx.session.handleGenerate();

    expect(hub.addEntity).toHaveBeenCalledWith(
      expect.objectContaining({
        content: "",
        summary: undefined,
        lore: expect.stringContaining(secret),
      }),
    );
  });

  it("keeps Plot Twist summaries and reveals in Session Hub GM notes", async () => {
    const twist = {
      ...output,
      type: "note" as const,
      summary: "The patron paid the smugglers.",
      content: "### The Reveal\nThe patron is behind the theft.",
      lore: "GM consequence.",
    };
    const ctx = setup({
      generate: vi.fn(async () => twist),
      generatorType: "plot-twist-generator",
    });
    cleanup = ctx.cleanup;
    await ctx.session.handleGenerate();
    expect(hub.addEntity).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.not.stringContaining(twist.summary),
        summary: undefined,
        lore: expect.stringContaining(twist.summary),
      }),
    );
    expect(hub.addEntity).toHaveBeenCalledWith(
      expect.objectContaining({ lore: expect.stringContaining(twist.content) }),
    );
  });

  it("generates with AI by default, records the result and tracks the run", async () => {
    const ctx = setup();
    cleanup = ctx.cleanup;

    await ctx.session.handleGenerate();

    expect(ctx.generate).toHaveBeenCalledWith({ useAI: true });
    expect(ctx.session.generatedData).toEqual(output);
    expect(ctx.session.userGenerationSucceeded).toBe(true);
    expect(ctx.session.currentEntityId).toBe("entity-1");
    expect(hub.addEntity).toHaveBeenCalledOnce();
    expect(track).toHaveBeenCalledWith("generator_started", {
      generator_type: "npc",
    });
    expect(track).toHaveBeenCalledWith("generator_completed", {
      generator_type: "npc",
    });
  });

  it("generates locally when the user turned AI off", async () => {
    const ctx = setup();
    cleanup = ctx.cleanup;
    ctx.session.useAI = false;

    await ctx.session.handleGenerate();

    expect(ctx.generate).toHaveBeenCalledWith({ useAI: false });
  });

  it("forces AI for a retry when AI is off, while still respecting offline status", async () => {
    const ctx = setup();
    cleanup = ctx.cleanup;
    ctx.session.useAI = false;

    await ctx.session.handleGenerate({ forceAI: true });

    expect(ctx.generate).toHaveBeenCalledWith({ useAI: true });

    ctx.generate.mockClear();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await ctx.session.handleGenerate({ forceAI: true });
    online.mockRestore();

    expect(ctx.generate).toHaveBeenCalledWith({ useAI: false });
  });

  it("reports a failure without marking the run as successful", async () => {
    const ctx = setup({
      generate: vi.fn().mockRejectedValue(new Error("boom")),
    });
    cleanup = ctx.cleanup;

    await ctx.session.handleGenerate();

    expect(ctx.session.errorMessage).toBe("Failed to generate: boom");
    expect(ctx.session.userGenerationSucceeded).toBe(false);
    expect(ctx.session.isBusy).toBe(false);
    expect(hub.addEntity).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith("generator_failed", {
      generator_type: "npc",
    });
    expect(track).not.toHaveBeenCalledWith(
      "generator_completed",
      expect.anything(),
    );
    expect(
      track.mock.calls.filter(
        ([eventName]) => eventName === "generator_failed",
      ),
    ).toEqual([["generator_failed", { generator_type: "npc" }]]);
  });

  it("does not report a generation failure when hub provenance recording throws", async () => {
    const ctx = setup();
    cleanup = ctx.cleanup;
    hub.addProvenance.mockImplementationOnce(() => {
      throw new Error("invalid session hub entity");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await ctx.session.handleGenerate();

    expect(ctx.session.generatedData).toEqual(output);
    expect(ctx.session.userGenerationSucceeded).toBe(true);
    expect(ctx.session.errorMessage).toBeNull();
    expect(track).toHaveBeenCalledWith("generator_completed", {
      generator_type: "npc",
    });
    expect(track).not.toHaveBeenCalledWith(
      "generator_failed",
      expect.anything(),
    );
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("shows streamed previews as they arrive", async () => {
    let seenDuringRun: unknown;
    const generate = vi.fn(
      async (opts: { onPreview?: (p: typeof output) => void }) => {
        opts.onPreview?.({ ...output, title: "Preview" });
        seenDuringRun = ctxRef.session.generatedData;
        return output;
      },
    );
    const ctxRef = setup({ generate, supportsStreaming: true });
    cleanup = ctxRef.cleanup;

    await ctxRef.session.handleGenerate();

    expect(seenDuringRun).toMatchObject({ title: "Preview" });
    expect(ctxRef.session.generatedData).toEqual(output);
  });

  it("ignores streamed previews and results after navigating to another generator", async () => {
    let release!: (value: typeof output) => void;
    let emitPreview!: (value: typeof output) => void;
    const generate = vi.fn(
      (opts: { onPreview?: (value: typeof output) => void }) => {
        emitPreview = opts.onPreview!;
        return new Promise<typeof output>((resolve) => {
          release = resolve;
        });
      },
    );
    const ctx = setup({ generate, supportsStreaming: true });
    cleanup = ctx.cleanup;

    const pending = ctx.session.handleGenerate();
    emitPreview({ ...output, title: "Old route preview" });
    expect(ctx.session.generatedData?.title).toBe("Old route preview");

    ctx.setCanonicalPath("/generators/urban-fantasy-faction");
    expect(ctx.session.generatedData).toBeNull();
    expect(ctx.session.isBusy).toBe(false);

    emitPreview({ ...output, title: "Late old route preview" });
    release({ ...output, title: "Old route result" });
    await pending;

    expect(ctx.session.generatedData).toBeNull();
    expect(hub.addEntity).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalledWith("generator_completed", {
      generator_type: "npc",
    });
  });

  it("ignores a second generate while one is running", async () => {
    let release!: () => void;
    const generate = vi.fn(
      () =>
        new Promise<typeof output>((resolve) => {
          release = () => resolve(output);
        }),
    );
    const ctx = setup({ generate });
    cleanup = ctx.cleanup;

    const first = ctx.session.handleGenerate();
    await ctx.session.handleGenerate();
    release();
    await first;

    expect(generate).toHaveBeenCalledOnce();
  });

  it("seeds a local example draft on load unless AI is required", async () => {
    const seeded = setup({ autoGenerateExplicit: false });
    await vi.waitFor(() => expect(seeded.session.generatedData).toBeTruthy());
    expect(seeded.generate).toHaveBeenCalledWith({ useAI: false });
    expect(seeded.session.isExampleDraft).toBe(true);
    seeded.cleanup();

    const aiOnly = setup({ autoGenerateExplicit: false, aiModeRequired: true });
    cleanup = aiOnly.cleanup;
    await Promise.resolve();
    expect(aiOnly.generate).not.toHaveBeenCalled();
    expect(aiOnly.session.generatedData).toBeNull();
  });

  it("replaces the result with an accepted refinement", () => {
    const ctx = setup();
    cleanup = ctx.cleanup;

    ctx.session.applyRefinedOutput({ ...output, title: "Refined" }, "e9");

    expect(ctx.session.generatedData?.title).toBe("Refined");
    expect(ctx.session.currentEntityId).toBe("e9");
    expect(ctx.session.userGenerationSucceeded).toBe(true);
    expect(ctx.session.isExampleDraft).toBe(false);
  });

  it("swaps in an edited result without touching the saved entity", () => {
    const ctx = setup();
    cleanup = ctx.cleanup;

    ctx.session.applyRefinedOutput({ ...output, title: "Refined" }, "e9");
    ctx.session.replaceOutput({ ...output, title: "Edited scene" });

    expect(ctx.session.generatedData?.title).toBe("Edited scene");
    expect(ctx.session.currentEntityId).toBe("e9");
  });

  it("increments resultVersion on explicit generation and refinement, not on failure or in-place edits", async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce({ ...output, title: "First" })
      .mockRejectedValueOnce(new Error("AI timeout"))
      .mockResolvedValueOnce({ ...output, title: "Second" });
    const ctx = setup({ generate });
    cleanup = ctx.cleanup;
    const initialVersion = ctx.session.resultVersion;

    await ctx.session.handleGenerate();
    expect(ctx.session.resultVersion).toBe(initialVersion + 1);

    // Failed run does not increment resultVersion
    await ctx.session.handleGenerate();
    expect(ctx.session.resultVersion).toBe(initialVersion + 1);

    // In-place edit (replaceOutput) preserves resultVersion
    ctx.session.replaceOutput({ ...output, title: "In-place edit" });
    expect(ctx.session.resultVersion).toBe(initialVersion + 1);

    // Second successful generation increments resultVersion
    await ctx.session.handleGenerate();
    expect(ctx.session.resultVersion).toBe(initialVersion + 2);

    // Accepted refinement increments resultVersion
    ctx.session.applyRefinedOutput({ ...output, title: "Refined" }, "e2");
    expect(ctx.session.resultVersion).toBe(initialVersion + 3);
  });

  it("scrolls stacked viewports to the output card immediately when generation starts, before generate resolves", async () => {
    const scrollIntoView = vi.fn();
    const outputCard = { scrollIntoView } as unknown as HTMLElement;
    let release!: () => void;
    const generate = vi.fn(
      () =>
        new Promise<typeof output>((resolve) => {
          release = () => resolve(output);
        }),
    );

    const canonicalPath = "/generators/npc";
    let session!: ReturnType<typeof useGeneratorSession>;
    cleanup = $effect.root(() => {
      session = useGeneratorSession({
        getCanonicalPath: () => canonicalPath,
        getInitialDraft: () => null,
        getInitialDraftIsUserGenerated: () => false,
        getAutoGenerateExplicit: () => true,
        getAiModeRequired: () => false,
        getSupportsStreaming: () => false,
        getSingleColumn: () => true,
        getGeneratorType: () => "npc",
        getDocumentLayout: () => ({ content: "Body", lore: "Lore" }) as never,
        getContextSelection: () => ({ entities: [], trimmed: false }) as never,
        getOutputCard: () => outputCard,
        generate: generate as never,
      });
    });
    flushSync();

    const pending = session.handleGenerate();
    expect(generate).toHaveBeenCalledOnce();
    await vi.waitFor(() =>
      expect(scrollIntoView).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "start",
      }),
    );

    release();
    await pending;
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("uses instant scroll when prefers-reduced-motion is enabled and does not steal focus", async () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    const triggerButton = document.createElement("button");
    document.body.appendChild(triggerButton);
    triggerButton.focus();

    const scrollIntoView = vi.fn();
    const outputCard = { scrollIntoView } as unknown as HTMLElement;
    const generate = vi.fn(async () => output);

    try {
      let session!: ReturnType<typeof useGeneratorSession>;
      cleanup = $effect.root(() => {
        session = useGeneratorSession({
          getCanonicalPath: () => "/generators/star-system",
          getInitialDraft: () => null,
          getInitialDraftIsUserGenerated: () => false,
          getAutoGenerateExplicit: () => true,
          getAiModeRequired: () => false,
          getSupportsStreaming: () => false,
          getSingleColumn: () => true,
          getGeneratorType: () => "star-system",
          getDocumentLayout: () => ({ content: "Body", lore: "Lore" }) as never,
          getContextSelection: () =>
            ({ entities: [], trimmed: false }) as never,
          getOutputCard: () => outputCard,
          generate: generate as never,
        });
      });
      flushSync();

      await session.handleGenerate();

      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView).toHaveBeenCalledWith({
        behavior: "instant",
        block: "start",
      });
      expect(document.activeElement).toBe(triggerButton);
    } finally {
      triggerButton.remove();
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });

  it("does not scroll on mount seed draft or initial draft restoration", async () => {
    const scrollIntoView = vi.fn();
    const outputCard = { scrollIntoView } as unknown as HTMLElement;
    const generate = vi.fn(async () => output);

    cleanup = $effect.root(() => {
      useGeneratorSession({
        getCanonicalPath: () => "/generators/star-system",
        getInitialDraft: () => output,
        getInitialDraftIsUserGenerated: () => false,
        getAutoGenerateExplicit: () => false,
        getAiModeRequired: () => false,
        getSupportsStreaming: () => false,
        getSingleColumn: () => true,
        getGeneratorType: () => "star-system",
        getDocumentLayout: () => ({ content: "Body", lore: "Lore" }) as never,
        getContextSelection: () => ({ entities: [], trimmed: false }) as never,
        getOutputCard: () => outputCard,
        generate: generate as never,
      });
    });
    flushSync();
    await Promise.resolve();

    expect(scrollIntoView).not.toHaveBeenCalled();
  });
  it("records visualCues on character outputs in the Session Hub", async () => {
    const npcWithCues = {
      ...output,
      visualCues: ["female", "ranger", "young"],
      visualCueGroups: { primary: ["ranger"] },
    };
    const ctx = setup({
      generate: vi.fn(async () => npcWithCues),
      generatorType: "npc",
      curatedCues: ["merchant", "elf"],
    });
    cleanup = ctx.cleanup;
    await ctx.session.handleGenerate();
    expect(hub.addEntity).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "character",
        visualCues: ["female", "ranger", "young"],
        visualCueGroups: { primary: ["ranger"] },
        curatedCues: ["merchant", "elf"],
      }),
    );
  });

  it("snapshots curatedCues on generation and ignores cue changes until the next Generate (#5997)", async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce(output)
      .mockRejectedValueOnce(new Error("network error"))
      .mockResolvedValueOnce({ ...output, title: "Second" });
    const ctx = setup({
      generate,
      curatedCues: ["merchant", "elf"],
    });
    cleanup = ctx.cleanup;

    await ctx.session.handleGenerate();
    expect(ctx.session.generatedCues).toEqual(["merchant", "elf"]);

    // Subsequent edits to form cues or replaceOutput must not mutate frozen cues.
    ctx.setCuratedCues(["blacksmith", "dwarf"]);
    expect(ctx.session.generatedCues).toEqual(["merchant", "elf"]);

    ctx.session.replaceOutput({ ...output, title: "Edited" });
    expect(ctx.session.generatedCues).toEqual(["merchant", "elf"]);

    // A failed retry before any preview leaves the displayed result's cues intact.
    await ctx.session.handleGenerate();
    expect(ctx.session.generatedCues).toEqual(["merchant", "elf"]);

    // The next successful generation picks up the updated cues.
    await ctx.session.handleGenerate();
    expect(ctx.session.generatedCues).toEqual(["blacksmith", "dwarf"]);
  });

  it("snapshots curatedCues on streaming previews and user-generated initial drafts without tracking later cue edits (#5997)", async () => {
    let previewCues: readonly string[] = [];
    const ctx = setup({
      supportsStreaming: true,
      curatedCues: ["assassin"],
      initialDraft: { ...output, title: "Example" },
      initialDraftIsUserGenerated: false,
      generate: vi.fn(
        async (opts: { onPreview?: (p: typeof output) => void }) => {
          opts.onPreview?.({ ...output, title: "Preview" });
          previewCues = [...ctx.session.generatedCues];
          return { ...output, title: "Final" };
        },
      ),
    });
    cleanup = ctx.cleanup;

    expect(ctx.session.generatedCues).toEqual([]);

    // Async user-generated draft (e.g. remix) snapshots cues at that moment.
    ctx.setInitialDraft({ ...output, title: "Remixed" }, true);
    expect(ctx.session.generatedCues).toEqual(["assassin"]);

    ctx.setCuratedCues(["wizard", "human"]);
    expect(ctx.session.generatedCues).toEqual(["assassin"]);

    await ctx.session.handleGenerate();
    expect(previewCues).toEqual(["wizard", "human"]);
    expect(ctx.session.generatedCues).toEqual(["wizard", "human"]);

    // Navigating to a new page with an example draft resets generatedCues.
    ctx.setInitialDraft({ ...output, title: "Next Example" }, false);
    ctx.setCanonicalPath("/generators/tavern");
    expect(ctx.session.generatedCues).toEqual([]);
  });
});

it("reports only final explicit results and isolates observer failures", async () => {
  const report = vi.fn(() => {
    throw Error("offline");
  });
  const ctx = setup({
    beginDemand: () => report,
    supportsStreaming: true,
    generate: vi.fn(async (opts) => {
      opts.onPreview?.(output);
      return output;
    }),
  });
  await ctx.session.handleGenerate();
  await ctx.session.handleGenerate({ forceAI: true });
  expect(report).toHaveBeenCalledTimes(1);
  expect(ctx.session.errorMessage).toBeFalsy();
  ctx.cleanup();
});
it("drops disposed or failed runs before demand delivery", async () => {
  const report = vi.fn();
  const ctx = setup({
    beginDemand: () => report,
    generate: vi
      .fn()
      .mockRejectedValueOnce(Error("abort"))
      .mockResolvedValue(output),
  });
  await ctx.session.handleGenerate();
  const pending = ctx.session.handleGenerate();
  ctx.cleanup();
  await pending;
  expect(report).not.toHaveBeenCalled();
});

it("emits onDemandSkip for forceAI and automatic runs while isolating thrown errors", async () => {
  const onDemandSkip = vi
    .fn<(reason: "forceAI skipped" | "automatic skipped") => void>()
    .mockImplementationOnce(() => {
      throw new Error("observer failure");
    });
  const beginDemand = vi.fn(() => vi.fn());
  const ctx = setup({ beginDemand, onDemandSkip });

  await ctx.session.handleGenerate({ forceAI: true });
  expect(onDemandSkip).toHaveBeenNthCalledWith(1, "forceAI skipped");
  expect(ctx.session.errorMessage).toBeNull();
  expect(beginDemand).not.toHaveBeenCalled();

  await ctx.session.handleGenerate({ automatic: true });
  expect(onDemandSkip).toHaveBeenNthCalledWith(2, "automatic skipped");
  expect(beginDemand).not.toHaveBeenCalled();

  await ctx.session.handleGenerate();
  expect(onDemandSkip).toHaveBeenCalledTimes(2);
  expect(beginDemand).toHaveBeenCalledTimes(1);
  ctx.cleanup();
});
