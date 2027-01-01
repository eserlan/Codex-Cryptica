/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from "vitest";

const saveOutput = vi.hoisted(() => vi.fn());
const saveHub = vi.hoisted(() => vi.fn());
const navigate = vi.hoisted(() => vi.fn());
const track = vi.hoisted(() => vi.fn());

vi.mock("#lib/components/seo/generator-save-flow.js", () => ({
  saveGeneratorOutput: saveOutput,
  saveSessionHubEntities: saveHub,
}));
vi.mock("#lib/services/analytics/zaraz-analytics.js", () => ({
  trackPublicGeneratorAction: track,
}));
vi.mock("#lib/services/analytics/generator-save-tracking.js", () => ({
  trackSaveToCodex: vi.fn(),
  countRelatedEntities: vi.fn(),
}));
vi.mock("#lib/stores/session-hub.svelte.js", () => ({
  sessionHubStore: { provenance: {}, entities: [] },
}));

import { useGeneratorSave } from "./use-generator-save.svelte";
import { InvalidGeneratorOutputError } from "../generator-save";

function setup(
  options: {
    hasData?: boolean;
    isGenerating?: boolean;
    exportDiagramImage?: () => Promise<string | undefined>;
  } = {},
) {
  const setError = vi.fn();
  const save = useGeneratorSave({
    getGeneratorType: () => "npc",
    getGeneratedData: () =>
      (options.hasData === false ? null : { title: "Mira" }) as never,
    isGenerationInProgress: () => options.isGenerating ?? false,
    getDocumentLayout: () => ({ content: "Body" }) as never,
    exportDiagramImage: options.exportDiagramImage ?? (async () => undefined),
    setError,
    navigate,
  });
  return { save, setError };
}

describe("useGeneratorSave", () => {
  beforeEach(() => {
    saveOutput.mockReset();
    saveHub.mockReset();
    track.mockClear();
    navigate.mockReset();
  });

  it("navigates to Codex with the redirect query after saving", async () => {
    saveOutput.mockResolvedValue("?utm_medium=save-to-vault");
    const { save } = setup();

    await save.handleSaveToCodex();

    expect(navigate).toHaveBeenCalledWith(
      expect.stringContaining("?utm_medium=save-to-vault"),
    );
    expect(save).not.toHaveProperty("showSaveModal");
    expect(track).toHaveBeenCalledWith("open_codex", {
      generator_type: "npc",
      source: "save_confirmation",
    });
  });

  it("attaches low-cardinality placement and variant to save_to_codex for result_actions, benefits_card, fallback, and session_hub", async () => {
    saveOutput.mockResolvedValue("?utm_medium=save-to-vault");
    saveHub.mockReturnValue("?hub");

    const { save: r1 } = setup();
    await r1.handleSaveToCodex({
      placement: "result_actions",
      variant: "near_result_compact",
    });
    expect(track).toHaveBeenCalledWith("save_to_codex", {
      generator_type: "npc",
      placement: "result_actions",
      variant: "near_result_compact",
      is_hub_batch: false,
      item_count: 1,
    });

    track.mockClear();
    const { save: r2 } = setup();
    await r2.handleSaveToCodex({
      placement: "benefits_card",
      variant: "benefits_card_compact",
    });
    expect(track).toHaveBeenCalledWith("save_to_codex", {
      generator_type: "npc",
      placement: "benefits_card",
      variant: "benefits_card_compact",
      is_hub_batch: false,
      item_count: 1,
    });

    track.mockClear();
    const { save: r3 } = setup();
    await r3.handleSaveToCodex();
    expect(track).toHaveBeenCalledWith("save_to_codex", {
      generator_type: "npc",
      placement: "draft_actions",
      variant: "inline_save",
      is_hub_batch: false,
      item_count: 1,
    });

    track.mockClear();
    const { save: r4 } = setup();
    r4.handleSaveHubToCodex([{ id: "e1" } as never, { id: "e2" } as never]);
    expect(track).toHaveBeenCalledWith("save_to_codex", {
      generator_type: "npc",
      placement: "session_hub",
      variant: "hub_batch",
      is_hub_batch: true,
      item_count: 2,
    });
  });

  it("reports blocked storage and does not navigate", async () => {
    saveOutput.mockRejectedValue(new Error("blocked"));
    const { save, setError } = setup();

    await save.handleSaveToCodex();

    expect(navigate).not.toHaveBeenCalled();
    expect(save.isSaving).toBe(false);
    expect(save.saveError).toBe(
      "Storage access is blocked. Please copy the Markdown below instead.",
    );
    expect(setError).toHaveBeenCalledWith(
      "Storage access is blocked. Please copy the Markdown below instead.",
    );
  });

  it("reports invalid generated content and keeps the draft available", async () => {
    const error = new InvalidGeneratorOutputError(
      "This deity draft is missing required public sections. Generate it again or copy the draft manually.",
    );
    saveOutput.mockRejectedValue(error);
    const { save, setError } = setup();

    await save.handleSaveToCodex();

    expect(navigate).not.toHaveBeenCalled();
    expect(save.isSaving).toBe(false);
    expect(save.saveError).toBe(error.message);
    expect(setError).toHaveBeenCalledWith(error.message);
  });

  it("stages once when called again while staging is pending", async () => {
    let release!: (value: string | undefined) => void;
    const exportDiagramImage = () =>
      new Promise<string | undefined>((r) => (release = r));
    saveOutput.mockImplementation(async (...args: unknown[]) => {
      await (args[4] as () => Promise<unknown>)();
      return "?q";
    });
    const { save } = setup({ exportDiagramImage });

    const first = save.handleSaveToCodex();
    expect(save.isSaving).toBe(true);
    await save.handleSaveToCodex();
    release(undefined);
    await first;

    expect(saveOutput).toHaveBeenCalledTimes(1);
    expect(
      track.mock.calls.filter(([name]) => name === "save_to_codex"),
    ).toHaveLength(1);
    expect(navigate).toHaveBeenCalledTimes(1);
    // The page is leaving, so further clicks stay ignored.
    expect(save.isSaving).toBe(true);
    await save.handleSaveToCodex();
    expect(saveOutput).toHaveBeenCalledTimes(1);
  });

  it("re-enables saving when navigation fails", async () => {
    saveOutput.mockResolvedValue("?q");
    navigate.mockRejectedValue(new Error("nav failed"));
    const { save } = setup();

    await save.handleSaveToCodex();
    await vi.waitFor(() => expect(save.isSaving).toBe(false));
  });

  it("navigates after saving a hub selection", async () => {
    saveHub.mockReturnValue("?hub");
    const { save } = setup();

    save.handleSaveHubToCodex([{ id: "e1" } as never]);

    await vi.waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(expect.stringContaining("?hub")),
    );
  });

  it("does not save without a generated result", async () => {
    const { save } = setup({ hasData: false });

    await save.handleSaveToCodex();

    expect(saveOutput).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });

  it("does not save a streamed preview while generation is still in progress", async () => {
    const { save } = setup({ isGenerating: true });

    await save.handleSaveToCodex();

    expect(saveOutput).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });

  it("ignores an empty hub selection and reports hub storage failures", () => {
    const { save, setError } = setup();

    save.handleSaveHubToCodex([]);
    expect(saveHub).not.toHaveBeenCalled();

    saveHub.mockImplementation(() => {
      throw new Error("blocked");
    });
    save.handleSaveHubToCodex([{ id: "e1" } as never]);
    expect(navigate).not.toHaveBeenCalled();
    expect(setError).toHaveBeenCalledWith(
      "Storage access is blocked. Please copy drafts manually.",
    );
  });

  it("distinguishes storage-full errors from storage-blocked errors on single and hub saves", async () => {
    const quotaError = new DOMException("Quota exceeded", "QuotaExceededError");
    saveOutput.mockRejectedValueOnce(quotaError);
    const { save, setError } = setup();

    await save.handleSaveToCodex();
    expect(navigate).not.toHaveBeenCalled();
    expect(save.saveError).toBe(
      "Browser storage is full. Clear some site storage or copy the Markdown below instead.",
    );

    const legacyQuota = { name: "DOMException", code: 1014 };
    saveOutput.mockRejectedValueOnce(legacyQuota);
    await save.handleSaveToCodex();
    expect(save.saveError).toBe(
      "Browser storage is full. Clear some site storage or copy the Markdown below instead.",
    );

    const securityError = new DOMException("Blocked", "SecurityError");
    saveOutput.mockRejectedValueOnce(securityError);
    await save.handleSaveToCodex();
    expect(save.saveError).toBe(
      "Storage access is blocked. Please copy the Markdown below instead.",
    );

    saveHub.mockImplementationOnce(() => {
      throw new DOMException("Full", "NS_ERROR_DOM_QUOTA_REACHED");
    });
    save.handleSaveHubToCodex([{ id: "e1" } as never]);
    expect(setError).toHaveBeenLastCalledWith(
      "Browser storage is full. Clear some site storage or copy drafts manually.",
    );
  });

  it("resets isSaving via clearSavingState after bfcache return navigation", async () => {
    saveOutput.mockResolvedValue("?utm_medium=save-to-vault");
    const { save } = setup();

    await save.handleSaveToCodex();
    expect(save.isSaving).toBe(true);

    save.clearSavingState();
    expect(save.isSaving).toBe(false);
  });

  it("reports structured item_count and is_hub_batch=true for oneShot and adventureScenario outputs", async () => {
    saveOutput.mockResolvedValue("?utm_source=generator-one-shot");
    const setError = vi.fn();

    const oneShotSave = useGeneratorSave({
      getGeneratorType: () => "one-shot-adventure-generator",
      getGeneratedData: () =>
        ({
          type: "note",
          title: "One Shot",
          content: "",
          lore: "",
          labels: [],
          status: "draft",
          oneShot: {
            scenes: [
              { location: "Docks" },
              { location: "Tavern" },
              { location: "Docks" },
            ],
            npcs: [{ id: "n1" }, { id: "n2" }],
            endings: [{ id: "e1" }],
          },
        }) as never,
      getDocumentLayout: () => ({ content: "", lore: "" }) as never,
      exportDiagramImage: async () => undefined,
      setError,
      navigate,
    });
    await oneShotSave.handleSaveToCodex();
    expect(track).toHaveBeenCalledWith("save_to_codex", {
      generator_type: "one-shot-adventure-generator",
      placement: "draft_actions",
      variant: "inline_save",
      is_hub_batch: true,
      item_count: 10,
    });

    track.mockClear();
    const scenarioSave = useGeneratorSave({
      getGeneratorType: () => "adventure-generator",
      getGeneratedData: () =>
        ({
          type: "note",
          title: "Scenario",
          content: "",
          lore: "",
          labels: [],
          status: "draft",
          adventureScenario: {
            graph: {
              nodes: [{ id: "s1" }, { id: "s2" }, { id: "s3" }],
              edges: [],
            },
          },
        }) as never,
      getDocumentLayout: () => ({ content: "", lore: "" }) as never,
      exportDiagramImage: async () => undefined,
      setError,
      navigate,
    });
    await scenarioSave.handleSaveToCodex();
    expect(track).toHaveBeenCalledWith("save_to_codex", {
      generator_type: "adventure-generator",
      placement: "draft_actions",
      variant: "inline_save",
      is_hub_batch: true,
      item_count: 4,
    });
  });

  it("surfaces a clear user-facing error when PendingAdventurePayloadTooLargeError is thrown", async () => {
    const oversizedErr = new Error("Payload exceeds limit");
    oversizedErr.name = "PendingAdventurePayloadTooLargeError";
    saveOutput.mockRejectedValue(oversizedErr);
    const { save, setError } = setup();

    await save.handleSaveToCodex();

    expect(navigate).not.toHaveBeenCalled();
    expect(save.isSaving).toBe(false);
    expect(save.saveError).toContain("over 1 MiB");
    expect(save.saveError).toContain("Copy the Markdown below instead");
    expect(setError).toHaveBeenCalledWith(save.saveError);
  });
});
