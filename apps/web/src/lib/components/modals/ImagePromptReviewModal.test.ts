/** @vitest-environment jsdom */
import { render, fireEvent, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import ImagePromptReviewModal from "./ImagePromptReviewModal.svelte";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { oracle } from "#lib/stores/oracle.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";

vi.mock("#lib/stores/oracle.svelte.js", () => ({
  oracle: {
    regenerateEntityPrompt: vi.fn(),
    regenerateMessagePrompt: vi.fn(),
    generateEntityFromPrompt: vi.fn(),
    generateMessageFromPrompt: vi.fn(),
    isVisualizingEntity: () => false,
    isVisualizingMessage: () => false,
  },
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    isGuest: false,
    addLabel: vi.fn().mockResolvedValue(true),
  },
}));

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { notify: vi.fn() },
}));

const openDialog = () =>
  modalUIStore.openImagePromptReview(
    { kind: "entity", id: "entity-1", title: "Entity One" },
    "a tall figure in flowing garments",
    ["watermark"],
  );

const openAndRevise = async () => {
  // Opened before render: the dialog body only exists while it is open.
  openDialog();
  const utils = render(ImagePromptReviewModal);
  await fireEvent.click(await utils.findByText(/advanced art direction/i));
  await fireEvent.click(await utils.findByText(/revise prompt/i));
  return utils;
};

describe("ImagePromptReviewModal stature", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom has no Web Animations API; Svelte transitions need one.
    HTMLElement.prototype.animate = vi.fn().mockReturnValue({
      cancel: vi.fn(),
      finished: Promise.resolve(),
      onfinish: null,
      oncancel: null,
      pause: vi.fn(),
      play: vi.fn(),
      reverse: vi.fn(),
    } as unknown as Animation);
    (vault as any).isGuest = false;
    modalUIStore.closeImagePromptReview();
  });

  it("offers to keep a stature the Oracle read from the lore", async () => {
    (oracle.regenerateEntityPrompt as any).mockResolvedValue({
      prompt: "revised",
      negativeTerms: [],
      statureId: "divine",
      statureSource: "inferred",
    });

    const { getByTestId } = await openAndRevise();

    await waitFor(() => {
      expect(
        getByTestId("image-prompt-resolved-stature").textContent,
      ).toContain("Divine");
      expect(getByTestId("image-prompt-pin-stature")).toBeTruthy();
    });

    await fireEvent.click(getByTestId("image-prompt-pin-stature"));

    await waitFor(() => {
      expect(vault.addLabel).toHaveBeenCalledWith("entity-1", "divine");
    });
  });

  it("does not offer to pin a stature that is already a label", async () => {
    // Nothing to fix: it is already the user's, stable, and on the entity.
    (oracle.regenerateEntityPrompt as any).mockResolvedValue({
      prompt: "revised",
      negativeTerms: [],
      statureId: "divine",
      statureSource: "labels",
    });

    const { getByTestId, queryByTestId } = await openAndRevise();

    await waitFor(() => {
      expect(getByTestId("image-prompt-resolved-stature")).toBeTruthy();
    });
    expect(queryByTestId("image-prompt-pin-stature")).toBeNull();
  });

  it("never writes to a vault the viewer does not own", async () => {
    (vault as any).isGuest = true;
    (oracle.regenerateEntityPrompt as any).mockResolvedValue({
      prompt: "revised",
      negativeTerms: [],
      statureId: "divine",
      statureSource: "inferred",
    });

    const { getByTestId, queryByTestId } = await openAndRevise();

    await waitFor(() => {
      expect(getByTestId("image-prompt-resolved-stature")).toBeTruthy();
    });
    expect(queryByTestId("image-prompt-pin-stature")).toBeNull();
  });
});

describe("ImagePromptReviewModal decorative icons", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom has no Web Animations API; Svelte transitions need one.
    HTMLElement.prototype.animate = vi.fn().mockReturnValue({
      cancel: vi.fn(),
      finished: Promise.resolve(),
      onfinish: null,
      oncancel: null,
      pause: vi.fn(),
      play: vi.fn(),
      reverse: vi.fn(),
    } as unknown as Animation);
    (vault as any).isGuest = false;
    (oracle.isVisualizingEntity as any) = vi.fn(() => false);
    modalUIStore.closeImagePromptReview();
  });

  const iconOf = (button: HTMLElement) =>
    button.querySelector('[class*="icon-"]');

  it("hides the Copy and Revise icons from screen readers", async () => {
    openDialog();
    const { getByText } = render(ImagePromptReviewModal);

    const copyButton = getByText("Copy").closest("button")!;
    const reviseButton = getByText("Revise Prompt").closest("button")!;

    expect(iconOf(copyButton)?.getAttribute("aria-hidden")).toBe("true");
    expect(iconOf(reviseButton)?.getAttribute("aria-hidden")).toBe("true");
  });

  it("hides the Generate icon from screen readers", async () => {
    openDialog();
    const { getByText } = render(ImagePromptReviewModal);

    const generateButton = getByText("Generate").closest("button")!;

    expect(iconOf(generateButton)?.getAttribute("aria-hidden")).toBe("true");
  });

  it("hides the loading spinner icon while revising the prompt", async () => {
    let resolveRevise!: (value: unknown) => void;
    (oracle.regenerateEntityPrompt as any).mockReturnValue(
      new Promise((resolve) => {
        resolveRevise = resolve;
      }),
    );

    openDialog();
    const { getByText } = render(ImagePromptReviewModal);
    await fireEvent.click(getByText(/advanced art direction/i));
    await fireEvent.click(getByText("Revise Prompt"));

    const revisingButton = getByText("Revising").closest("button")!;
    expect(iconOf(revisingButton)?.getAttribute("aria-hidden")).toBe("true");

    resolveRevise({ prompt: "", negativeTerms: [] });
    await waitFor(() => {});
  });

  it("hides the loading spinner icon while generating", async () => {
    (oracle.isVisualizingEntity as any) = vi.fn(() => true);
    openDialog();
    const { getByText } = render(ImagePromptReviewModal);

    const generatingButton = getByText("Generating").closest("button")!;
    expect(iconOf(generatingButton)?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("ImagePromptReviewModal status banner, controls, copy & provenance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    HTMLElement.prototype.animate = vi.fn().mockReturnValue({
      cancel: vi.fn(),
      finished: Promise.resolve(),
      onfinish: null,
      oncancel: null,
      pause: vi.fn(),
      play: vi.fn(),
      reverse: vi.fn(),
    } as unknown as Animation);
    (vault as any).isGuest = false;
    (oracle.isVisualizingEntity as any) = vi.fn(() => false);
    (oracle.generateEntityFromPrompt as any) = vi
      .fn()
      .mockResolvedValue(undefined);
    modalUIStore.closeImagePromptReview();
  });

  it("renders AI-enriched banner with context-inferred theme note", () => {
    modalUIStore.openImagePromptReview(
      { kind: "entity", id: "entity-1", title: "Matilda" },
      "Coach driver in patched waterproof coat",
      ["watermark"],
      "2:3",
      {
        enrichmentMode: "llm-authored",
        themeResolutionSource: "context-inferred",
      },
    );

    const { getByTestId } = render(ImagePromptReviewModal);
    const banner = getByTestId("image-prompt-status-banner");
    expect(banner.getAttribute("data-status-kind")).toBe("enriched");
    expect(banner.textContent).toContain("AI-enriched prompt");
    expect(banner.textContent).toContain("genre and setting");
  });

  it("renders deterministic fallback banner with readable reason", () => {
    modalUIStore.openImagePromptReview(
      { kind: "entity", id: "entity-1", title: "Matilda" },
      "Coach driver portrait",
      ["watermark"],
      "2:3",
      {
        enrichmentMode: "deterministic-fallback",
        fallbackReason: "ai-disabled",
        themeResolutionSource: "neutral-editorial",
      },
    );

    const { getByTestId } = render(ImagePromptReviewModal);
    const banner = getByTestId("image-prompt-status-banner");
    expect(banner.getAttribute("data-status-kind")).toBe("fallback");
    expect(banner.textContent).toContain("Deterministic fallback");
    expect(banner.textContent).toContain("AI prompt enrichment is disabled");
  });

  it("renders neutral saved prompt banner for legacy records without claiming AI enrichment", () => {
    modalUIStore.openImagePromptReview(
      { kind: "entity", id: "entity-1", title: "Matilda" },
      "Legacy saved prompt",
      ["watermark"],
      "3:2",
      { isSavedPrompt: true },
    );

    const { getByTestId } = render(ImagePromptReviewModal);
    const banner = getByTestId("image-prompt-status-banner");
    expect(banner.getAttribute("data-status-kind")).toBe("saved");
    expect(banner.textContent).toContain("Saved prompt");
    expect(banner.textContent).not.toContain("AI-enriched");
  });

  it("copies edited prompt and negative terms for manual workflows", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    modalUIStore.openImagePromptReview(
      { kind: "entity", id: "entity-1", title: "Matilda" },
      "Initial prompt",
      ["watermark", "blurry"],
      "2:3",
      {
        enrichmentMode: "deterministic-fallback",
        fallbackReason: "ai-disabled",
      },
    );

    const { getByLabelText, getByText } = render(ImagePromptReviewModal);
    const textarea = getByLabelText("Prompt") as HTMLTextAreaElement;
    await fireEvent.input(textarea, {
      target: { value: "Edited manual prompt" },
    });
    await fireEvent.click(getByText("Copy").closest("button")!);

    expect(writeText).toHaveBeenCalledWith(
      "Edited manual prompt\n\nNegative prompt:\nwatermark, blurry",
    );
  });

  it("updates aspectRatio and provenance on Revise Prompt and forwards them on Generate", async () => {
    (oracle.regenerateEntityPrompt as any).mockResolvedValue({
      prompt: "Revised portrait prompt",
      negativeTerms: ["watermark", "extra limbs"],
      aspectRatio: "2:3",
      statureId: "renowned",
      statureSource: "explicit",
      enrichmentMode: "llm-authored",
      themeResolutionSource: "explicit-theme",
      visualAnchors: ["dark curls"],
    });

    modalUIStore.openImagePromptReview(
      { kind: "entity", id: "entity-1", title: "Matilda" },
      "Saved legacy prompt",
      ["watermark"],
      "16:9",
      { isSavedPrompt: true },
    );

    const { getByTestId, getByText } = render(ImagePromptReviewModal);
    expect(
      getByTestId("image-prompt-status-banner").getAttribute(
        "data-status-kind",
      ),
    ).toBe("saved");

    await fireEvent.click(getByText(/advanced art direction/i));
    await fireEvent.change(getByTestId("image-prompt-camera-variant"), {
      target: { value: "portrait" },
    });
    await fireEvent.change(getByTestId("image-prompt-stature"), {
      target: { value: "renowned" },
    });
    await fireEvent.change(getByTestId("image-prompt-style-mode"), {
      target: { value: "name-free" },
    });
    await fireEvent.click(getByText("Revise Prompt").closest("button")!);

    await waitFor(() => {
      expect(oracle.regenerateEntityPrompt).toHaveBeenCalledWith("entity-1", {
        cameraVariant: "portrait",
        stature: "renowned",
        styleReferenceMode: "name-free",
      });
      expect(
        getByTestId("image-prompt-status-banner").getAttribute(
          "data-status-kind",
        ),
      ).toBe("enriched");
    });

    await fireEvent.click(getByText("Generate").closest("button")!);

    await waitFor(() => {
      expect(oracle.generateEntityFromPrompt).toHaveBeenCalledWith(
        "entity-1",
        "Revised portrait prompt",
        {
          negativeTerms: ["watermark", "extra limbs"],
          aspectRatio: "2:3",
          enrichmentMode: "llm-authored",
          themeResolutionSource: "explicit-theme",
          visualAnchors: ["dark curls"],
        },
      );
    });
  });
});
