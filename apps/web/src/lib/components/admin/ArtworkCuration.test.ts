import { tick } from "svelte";
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { parseCatalogue } from "@codex/adventure-artwork-engine";
import { readyArtworkCatalogue } from "@codex/adventure-artwork-engine/curation";
import { ARTWORK_MATCHER_VERSION } from "@codex/adventure-artwork-engine/demand";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import ArtworkCuration from "./ArtworkCuration.svelte";
import { encodeVariants } from "#lib/services/admin/webp-variants.js";
import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
import {
  ArtworkCurationService,
  type CandidateWord,
  type PublishedVariant,
} from "#lib/services/admin/artwork-curation.js";
import { ArtworkVocabularyService } from "#lib/services/admin/artwork-vocabulary.js";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  buildArtworkRelease,
  compileArtworkVocabulary,
  getBundledArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import { makeDraft } from "./artwork-vocabulary-test-utils.js";

vi.mock("#lib/services/admin/webp-variants.js", () => ({
  encodeVariants: vi.fn(async () => ({
    display: {
      blob: new Blob(["d"], { type: "image/webp" }),
      width: 768,
      height: 1024,
      bytes: 150_000,
      quality: 0.86,
    },
    preview: {
      blob: new Blob(["p"], { type: "image/webp" }),
      width: 240,
      height: 320,
      bytes: 18_000,
      quality: 0.86,
    },
  })),
}));

let catalogueVersion = "";
beforeAll(async () => {
  const ready = await readyArtworkCatalogue(parseCatalogue(seedArtwork));
  if (ready.status !== "ready") throw new Error("catalogue");
  catalogueVersion = ready.catalogueVersion;
  URL.createObjectURL = vi.fn(() => "blob:test");
  URL.revokeObjectURL = vi.fn();
});

const demandRow = () => ({
  signature: "a".repeat(64),
  type: "npc",
  genre: "pirate",
  knownCues: ["human", "official"],
  unmappedCues: [],
  demographicCues: ["adult", "female"],
  matchedAssetId: null,
  observationCount: 17,
  lastSeenAt: "2026-12-06T14:16:30.470Z",
  catalogueVersion,
  matcherVersion: ARTWORK_MATCHER_VERSION,
  resolutionStatus: "no-match",
  outcome: "catalogue-gap",
  gap: "catalogue-gap",
  candidateQuality: "none",
  selectionSource: "none",
  selectedAssetType: null,
  displayStatus: "not-observed",
});

const uploaded = (variant: string, width: number, height: number) =>
  ({
    key: `adventure-artwork/x-${variant}.webp`,
    url: `https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-official-01-${variant}-abcdef123456.webp`,
    sha256: "abcdef123456".padEnd(64, "0"),
    bytes: 1000,
    width,
    height,
    existed: false,
  }) satisfies PublishedVariant;

const memoryStorage = (initial: Record<string, string> = {}) => {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    store,
  };
};

/** Renders the tab with the vocabulary service answering from a bundled draft. */
function renderCuration(service: ArtworkCurationService) {
  const vocabularyService = new ArtworkVocabularyService(
    vi.fn(),
    "https://w.test",
  );
  vi.spyOn(vocabularyService, "draft").mockResolvedValue(makeDraft());
  vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
  render(ArtworkCuration, {
    props: { service, token: "admin", vocabularyService },
  });
}

function setup(
  reviews: Record<string, string> = {},
  storage = memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
) {
  const service = new ArtworkCurationService(vi.fn(), "https://w.test");
  const vocabularyService = new ArtworkVocabularyService(
    vi.fn(),
    "https://w.test",
  );
  const draft = vi
    .spyOn(vocabularyService, "draft")
    .mockResolvedValue(makeDraft());
  vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
  const addAsset = vi
    .spyOn(vocabularyService, "addAsset")
    .mockImplementation(async (_token, asset) => ({
      assetId: asset.id,
      draftRevision: 1,
    }));
  vi.spyOn(service, "demand").mockResolvedValue({
    items: [
      demandRow(),
      {
        ...demandRow(),
        signature: "b".repeat(64),
        type: "atmosphere",
        knownCues: ["dawn", "quiet", "interior", "town"],
        demographicCues: [],
        observationCount: 6,
      },
    ],
    truncated: false,
  });
  vi.spyOn(service, "reviews").mockResolvedValue({
    reviews: reviews as never,
  });
  const saveReviews = vi
    .spyOn(service, "saveReviews")
    .mockImplementation(async (_token, next) => ({ reviews: next }));
  render(ArtworkCuration, {
    props: { service, token: "admin", vocabularyService, storage },
  });
  return { service, saveReviews, vocabularyService, draft, storage, addAsset };
}

async function approveFirst() {
  const card = (await screen.findAllByTestId("artwork-proposal"))[0];
  await fireEvent.change(within(card).getByRole("combobox"), {
    target: { value: "approved" },
  });
  return card;
}

describe("artwork curation: proposals", () => {
  it("lists live proposals and opens the studio once approved", async () => {
    const { saveReviews } = setup();
    const card = (await screen.findAllByTestId("artwork-proposal"))[0];
    expect(card.textContent).toContain("npc · pirate · official");
    expect(within(card).queryByRole("button", { name: /Studio/ })).toBeNull();

    await approveFirst();
    expect(saveReviews).toHaveBeenCalledTimes(1);
    expect(Object.values(saveReviews.mock.calls[0][1])).toEqual(["approved"]);
    await fireEvent.click(
      await within(card).findByRole("button", { name: /Studio/ }),
    );
    expect(screen.getByTestId("artwork-studio")).toBeTruthy();
  });

  it("keeps the old decision when saving fails", async () => {
    const { saveReviews } = setup();
    saveReviews.mockRejectedValueOnce(new AdminConsoleError("Nope", 500));
    const card = await approveFirst();
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Nope",
    );
    expect(
      (within(card).getByRole("combobox") as HTMLSelectElement).value,
    ).toBe("pending");
  });

  it("saves one decision at a time", async () => {
    const { saveReviews } = setup();
    let finish!: () => void;
    saveReviews.mockImplementationOnce(
      (_token, next) =>
        new Promise((done) => (finish = () => done({ reviews: next }))),
    );
    const cards = await screen.findAllByTestId("artwork-proposal");
    expect(cards).toHaveLength(2);
    await fireEvent.change(within(cards[0]).getByRole("combobox"), {
      target: { value: "approved" },
    });
    const other = within(cards[1]).getByRole("combobox") as HTMLSelectElement;
    expect(other.disabled).toBe(true);
    finish();
    await vi.waitFor(() => expect(other.disabled).toBe(false));
    expect(saveReviews).toHaveBeenCalledTimes(1);
  });

  it("recovers from an invalid minimum instead of failing", async () => {
    setup();
    await screen.findAllByTestId("artwork-proposal");
    const minimum = screen.getByLabelText(
      /Min. observations/,
    ) as HTMLInputElement;
    await fireEvent.input(minimum, { target: { value: "" } });
    await fireEvent.change(minimum);
    await vi.waitFor(() => expect(minimum.value).toBe("5"));
    expect(screen.getAllByTestId("artwork-proposal")).toHaveLength(2);
  });

  it("says so when nothing needs artwork", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    renderCuration(service);
    expect(await screen.findByText(/No proposals/)).toBeTruthy();
  });
});

describe("artwork curation: studio", () => {
  async function openStudio(service: ArtworkCurationService) {
    const card = await approveFirst();
    await fireEvent.click(
      await within(card).findByRole("button", { name: /Studio/ }),
    );
    return within(service && screen.getByTestId("artwork-studio"));
  }

  it("revokes the previous generation URLs before replacing them", async () => {
    const { service } = setup();
    vi.mocked(URL.revokeObjectURL).mockClear();
    vi.mocked(encodeVariants).mockClear();
    vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "gpt-image-1",
    });
    const studio = await openStudio(service);
    const button = studio.getByRole("button", { name: /Generate/ });
    await fireEvent.click(button);
    await studio.findByAltText("preview variant");
    await vi.waitFor(() =>
      expect((button as HTMLButtonElement).disabled).toBe(false),
    );
    await fireEvent.click(button);
    await vi.waitFor(() => expect(encodeVariants).toHaveBeenCalledTimes(2));
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(3);
  });

  it("does not create variant URLs when encoding finishes after the studio closes", async () => {
    const { service } = setup();
    const create = vi.mocked(URL.createObjectURL);
    const revoke = vi.mocked(URL.revokeObjectURL);
    create.mockClear();
    revoke.mockClear();
    vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "gpt-image-1",
    });
    let finishEncoding!: (
      value: Awaited<ReturnType<typeof encodeVariants>>,
    ) => void;
    vi.mocked(encodeVariants).mockReturnValueOnce(
      new Promise((resolve) => (finishEncoding = resolve)),
    );
    const studio = await openStudio(service);
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    await fireEvent.click(studio.getByRole("button", { name: /Close/ }));
    finishEncoding({
      display: {
        blob: new Blob(["d"]),
        width: 768,
        height: 1024,
        bytes: 1,
        quality: 1,
      },
      preview: {
        blob: new Blob(["p"]),
        width: 240,
        height: 320,
        bytes: 1,
        quality: 1,
      },
    });
    await vi.waitFor(() => expect(revoke).toHaveBeenCalledWith("blob:test"));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("generates once, publishes both variants and adds the entry to the catalogue draft", async () => {
    const { service, addAsset } = setup();
    let resolve!: (value: { image: string; model: string }) => void;
    const generate = vi
      .spyOn(service, "generate")
      .mockReturnValue(new Promise((done) => (resolve = done)));
    const upload = vi
      .spyOn(service, "upload")
      .mockImplementation(async (_token, _id, variant) =>
        variant === "display"
          ? uploaded("display", 768, 1024)
          : uploaded("preview", 240, 320),
      );
    const studio = await openStudio(service);
    const button = studio.getByRole("button", { name: /Generate/ });
    await fireEvent.click(button);
    await fireEvent.click(button);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][1]).toMatchObject({
      orientation: "portrait",
      quality: "high",
    });
    resolve({ image: btoa("png"), model: "gpt-image-1" });

    const publish = (await studio.findByRole("button", {
      name: /^Publish$/,
    })) as HTMLButtonElement;
    // Alt text is pre-filled from the proposal so publish is ready; clearing it disables publish.
    const altInput = studio.getByLabelText(/Alt text/) as HTMLInputElement;
    expect(altInput.value).toMatch(/Portrait of pirate.*official/i);
    expect(publish.disabled).toBe(false);
    await fireEvent.input(altInput, { target: { value: "" } });
    expect(publish.disabled).toBe(true);
    // The next number free in the bundled catalogue.
    const id = (studio.getByLabelText(/Catalogue id/) as HTMLInputElement)
      .value;
    expect(id).toMatch(/^npc-pirate-official-\d{2}$/);
    expect(seedArtwork.some((asset) => asset.id === id)).toBe(false);
    await fireEvent.input(altInput, {
      target: { value: "Stern city official in a dark coat." },
    });
    await fireEvent.click(publish);

    await studio.findByTestId("catalogue-added");
    expect(upload.mock.calls.map((call) => call[2])).toEqual([
      "display",
      "preview",
    ]);
    expect(upload.mock.calls[0][4]).toBe("Mira");
    expect(upload.mock.calls[1][4]).toBe("Mira");
    expect(addAsset).toHaveBeenCalledTimes(1);
    const [, asset, input] = addAsset.mock.calls[0];
    expect(asset.id).toBe(id);
    expect(asset.provenance.model).toBe("gpt-image-1");
    expect(input).toEqual({ reviewer: "Mira" });
    expect(studio.queryByText(/seed\.ts/)).toBeNull();
    // The draft now lists this id; it is the artwork's own, not a clash.
    expect(
      studio.queryByText("That id is already in the catalogue."),
    ).toBeNull();
    expect(
      studio
        .getAllByRole("link")
        .map((link) => link.getAttribute("href"))
        .every((href) => href?.startsWith("https://assets.codexcryptica.com/")),
    ).toBe(true);
    expect(studio.queryByText(/would reject/)).toBeNull();
    // Generating again would replace an image that is already published.
    expect(
      (studio.getByRole("button", { name: /Generate/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("refreshes reviews and draft state after Studio publishes an artwork", async () => {
    const { service, vocabularyService, draft } = setup();
    const reviewsSpy = vi.spyOn(service, "reviews");
    vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "gpt-image-2",
    });
    vi.spyOn(service, "upload").mockImplementation(
      async (_token, _id, variant) =>
        variant === "display"
          ? uploaded("display", 768, 1024)
          : uploaded("preview", 240, 320),
    );
    const studio = await openStudio(service);
    const draftCallsBefore = draft.mock.calls.length;
    const reviewCallsBefore = reviewsSpy.mock.calls.length;

    reviewsSpy.mockResolvedValue({
      reviews: {
        "npc:pirate:official:human+official:adult+female": "approved",
        "atmo:pirate:dawn+interior+quiet+town:dawn+interior+quiet+town:any":
          "deferred",
      },
    });
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    await fireEvent.click(
      await studio.findByRole("button", { name: /^Publish$/ }),
    );
    await studio.findByTestId("catalogue-added");

    await vi.waitFor(() => {
      expect(reviewCallsBefore).toBeLessThan(reviewsSpy.mock.calls.length);
      expect(draftCallsBefore).toBeLessThan(draft.mock.calls.length);
    });
    expect(vocabularyService.draft).toHaveBeenCalled();
  });

  it("shows the worker's error and publishes nothing", async () => {
    const { service } = setup();
    vi.spyOn(service, "generate").mockRejectedValue(
      new AdminConsoleError("Image generation is not configured.", 503),
    );
    const upload = vi.spyOn(service, "upload");
    const studio = await openStudio(service);
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    expect((await studio.findByRole("alert")).textContent).toBe(
      "Image generation is not configured.",
    );
    expect(studio.queryByRole("button", { name: /Publish/ })).toBeNull();
    expect(upload).not.toHaveBeenCalled();
  });

  it("stays silent when closed while generating, and distinguishes timeout, 502, 499, and network errors", async () => {
    const { service } = setup();

    // 1. Timeout (504 / 524 / CLIENT_TIMEOUT) mentions retrying or switching quality to medium
    vi.spyOn(service, "generate").mockRejectedValueOnce(
      new AdminConsoleError("The image service timed out.", 504, {
        code: "UPSTREAM_TIMEOUT",
      }),
    );
    const studio = await openStudio(service);
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    const timeoutAlert = (await studio.findByRole("alert")).textContent ?? "";
    expect(timeoutAlert).toMatch(/timed out/i);
    expect(timeoutAlert).toMatch(/medium/);

    // 2. Upstream 502 preserves the Worker's real upstream error message
    vi.spyOn(service, "generate").mockRejectedValueOnce(
      new AdminConsoleError(
        "Image generation failed: Your prompt was rejected.",
        502,
        { code: "UPSTREAM_ERROR" },
      ),
    );
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    expect((await studio.findByRole("alert")).textContent).toBe(
      "Image generation failed: Your prompt was rejected.",
    );

    // 3. Unexpected 499/abort while studio stays open
    vi.spyOn(service, "generate").mockRejectedValueOnce(
      new AdminConsoleError("Generation cancelled", 499, {
        code: "GENERATION_CANCELLED",
      }),
    );
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    expect((await studio.findByRole("alert")).textContent).toMatch(
      /cancelled/i,
    );

    // 4. Genuine network failure
    vi.spyOn(service, "generate").mockRejectedValueOnce(
      new AdminConsoleError("Could not reach the worker.", undefined, {
        code: "NETWORK_ERROR",
      }),
    );
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    expect((await studio.findByRole("alert")).textContent).toMatch(
      /network error/i,
    );

    // 5. Closing the studio aborts the in-flight request silently with no alert
    let capturedSignal: AbortSignal | undefined;
    vi.spyOn(service, "generate").mockImplementationOnce(
      (_token, _input, signal) =>
        new Promise((_resolve, reject) => {
          capturedSignal = signal;
          signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    expect(capturedSignal?.aborted).toBe(false);
    await fireEvent.click(studio.getByRole("button", { name: /Close/ }));
    expect(capturedSignal?.aborted).toBe(true);
    expect(screen.queryByTestId("artwork-studio")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("refuses an id already in the catalogue", async () => {
    const { service } = setup();
    vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "gpt-image-1",
    });
    const studio = await openStudio(service);
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    await studio.findByRole("button", { name: /^Publish$/ });
    await fireEvent.input(studio.getByLabelText(/Catalogue id/), {
      target: { value: seedArtwork.find((a) => a.type === "npc")!.id },
    });
    await fireEvent.input(studio.getByLabelText(/Alt text/), {
      target: { value: "Alt." },
    });
    expect(
      studio.getByText("That id is already in the catalogue."),
    ).toBeTruthy();
    expect(
      (
        studio.getByRole("button", {
          name: /^Publish$/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("keeps the prompt sent to generate in the entry even if the prompt is edited afterwards", async () => {
    const { service, addAsset } = setup();
    vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "gpt-image-1",
    });
    vi.spyOn(service, "upload").mockImplementation(
      async (_token, _id, variant) =>
        variant === "display"
          ? uploaded("display", 768, 1024)
          : uploaded("preview", 240, 320),
    );
    const studio = await openStudio(service);
    const promptInput = studio.getByLabelText(/Prompt/) as HTMLTextAreaElement;
    await fireEvent.input(promptInput, {
      target: { value: "Original generated prompt." },
    });
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    await studio.findByAltText("preview variant");

    // Edit the prompt after generation; the snippet must still record the prompt used.
    await fireEvent.input(promptInput, {
      target: { value: "Edited prompt never sent." },
    });
    await fireEvent.input(studio.getByLabelText(/Alt text/), {
      target: { value: "A portrait." },
    });
    await fireEvent.click(studio.getByRole("button", { name: /^Publish$/ }));
    await studio.findByTestId("catalogue-added");
    expect(addAsset.mock.calls[0][1].provenance.prompt).toBe(
      "Original generated prompt.",
    );
  });

  it("offers a retry that adds the entry without uploading again", async () => {
    const { service, addAsset } = setup();
    vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "gpt-image-1",
    });
    const upload = vi
      .spyOn(service, "upload")
      .mockImplementation(async (_token, _id, variant) =>
        variant === "display"
          ? uploaded("display", 768, 1024)
          : uploaded("preview", 240, 320),
      );
    addAsset.mockRejectedValueOnce(
      new AdminConsoleError("Database unavailable", 500),
    );
    const studio = await openStudio(service);
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    await fireEvent.click(
      await studio.findByRole("button", { name: /^Publish$/ }),
    );
    expect((await studio.findByRole("alert")).textContent).toBe(
      "Database unavailable",
    );
    expect(studio.queryByTestId("catalogue-added")).toBeNull();

    await fireEvent.click(studio.getByRole("button", { name: /Try again/ }));
    await studio.findByTestId("catalogue-added");
    expect(addAsset).toHaveBeenCalledTimes(2);
    expect(addAsset.mock.calls[1][1]).toEqual(addAsset.mock.calls[0][1]);
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it("suggests an id that is not already waiting in the draft", async () => {
    const { service, draft } = setup();
    const taken = {
      ...structuredClone(seedArtwork.find((a) => a.type === "npc")!),
      id: "npc-pirate-official-01",
    };
    draft.mockResolvedValue(
      makeDraft({
        assets: [
          {
            assetId: taken.id,
            version: 1,
            asset: taken,
            revision: 1,
            updatedAt: "2026-12-13T10:00:00.000Z",
            updatedBy: "Mira",
          },
        ],
      }),
    );
    vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "gpt-image-1",
    });
    const studio = await openStudio(service);
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    await studio.findByRole("button", { name: /^Publish$/ });
    expect(
      (studio.getByLabelText(/Catalogue id/) as HTMLInputElement).value,
    ).toBe("npc-pirate-official-02");
  });

  it("waits for a reviewer name before publishing", async () => {
    const { service } = setup({}, memoryStorage());
    vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "gpt-image-1",
    });
    const studio = await openStudio(service);
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    const publish = (await studio.findByRole("button", {
      name: /^Publish$/,
    })) as HTMLButtonElement;
    expect(publish.disabled).toBe(true);
    expect(studio.getByText(/Enter your reviewer name above/)).toBeTruthy();
  });

  it("falls back to the default model when the Worker omits or returns a blank model", async () => {
    const { service, addAsset } = setup();
    vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "   ",
    });
    vi.spyOn(service, "upload").mockImplementation(
      async (_token, _id, variant) =>
        variant === "display"
          ? uploaded("display", 768, 1024)
          : uploaded("preview", 240, 320),
    );
    const studio = await openStudio(service);
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    await fireEvent.click(
      await studio.findByRole("button", { name: /^Publish$/ }),
    );
    await studio.findByTestId("catalogue-added");
    expect(addAsset.mock.calls[0][1].provenance.model).toBe("gpt-image-2");
  });

  it("seeds Studio prompts with full-body creature framing for monster proposals", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(makeDraft());
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [
        {
          ...demandRow(),
          signature: "1".repeat(64),
          type: "monster",
          genre: "fantasy",
          knownCues: ["dragon"],
          demographicCues: [],
          observationCount: 12,
        },
      ],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({
      reviews: { "monster:fantasy:dragon:dragon:any": "approved" },
    });
    const generate = vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "gpt-image-2",
    });
    render(ArtworkCuration, {
      props: { service, token: "admin", vocabularyService },
    });

    const card = (await screen.findAllByTestId("artwork-proposal"))[0];
    await fireEvent.click(
      await within(card).findByRole("button", { name: /Studio/ }),
    );
    const studio = within(screen.getByTestId("artwork-studio"));
    expect(studio.queryByTestId("portrait-composition")).toBeNull();
    expect(
      studio.queryByRole("button", { name: /Vary composition/ }),
    ).toBeNull();
    const promptInput = studio.getByLabelText(/Prompt/) as HTMLTextAreaElement;
    expect(promptInput.value).toContain("clear full-body silhouette");
    expect(promptInput.value).not.toContain("expressive bust or half-body");

    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    expect(generate).toHaveBeenCalledWith(
      "admin",
      expect.objectContaining({
        orientation: "portrait",
        prompt: expect.stringContaining("clear full-body silhouette"),
      }),
      expect.any(AbortSignal),
    );
  });

  it("preserves NPC featureCues from the active vocabulary release through Studio publish", async () => {
    const stagingFp = "d".repeat(64);
    const featureVocab = compileArtworkVocabulary({
      ...BUNDLED_ARTWORK_VOCABULARY,
      fingerprint: stagingFp,
      entries: [
        ...BUNDLED_ARTWORK_VOCABULARY.entries,
        { word: "scarred", facets: ["feature"], synonyms: [] },
      ],
    });
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(
      makeDraft({
        environments: [
          {
            environment: "staging",
            fingerprint: stagingFp,
            release: 4,
            bundled: false,
            recent: [],
            healthy: true,
          },
          {
            environment: "prod",
            fingerprint: null,
            release: null,
            bundled: true,
            recent: [],
            healthy: true,
          },
        ],
      }),
    );
    vi.spyOn(vocabularyService, "vocabularyFor").mockResolvedValue(
      featureVocab,
    );
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(
      new Map([[stagingFp, featureVocab]]),
    );
    const addAsset = vi
      .spyOn(vocabularyService, "addAsset")
      .mockImplementation(async (_token, asset) => ({
        assetId: asset.id,
        draftRevision: 1,
      }));
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [
        {
          ...demandRow(),
          signature: "f".repeat(64),
          vocabularyVersion: stagingFp,
          type: "npc",
          genre: "fantasy",
          knownCues: ["official", "scarred"],
          demographicCues: ["female"],
          observationCount: 15,
        },
      ],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({
      reviews: { "npc:fantasy:official:official:female": "approved" },
    });
    vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "gpt-image-1.5",
    });
    vi.spyOn(service, "upload").mockImplementation(
      async (_token, _id, variant) =>
        variant === "display"
          ? uploaded("display", 768, 1024)
          : uploaded("preview", 240, 320),
    );
    render(ArtworkCuration, {
      props: {
        service,
        token: "admin",
        vocabularyService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
      },
    });

    const card = (await screen.findAllByTestId("artwork-proposal"))[0];
    await fireEvent.click(
      await within(card).findByRole("button", { name: /Studio/ }),
    );
    const studio = within(screen.getByTestId("artwork-studio"));
    await fireEvent.click(studio.getByRole("button", { name: /Generate/ }));
    await fireEvent.click(
      await studio.findByRole("button", { name: /^Publish$/ }),
    );
    await studio.findByTestId("catalogue-added");
    expect(addAsset).toHaveBeenCalledTimes(1);
    const [, asset] = addAsset.mock.calls[0];
    expect(asset.featureCues).toEqual(["scarred"]);
    expect(asset.provenance.model).toBe("gpt-image-1.5");
  });

  it("shows NPC composition chips, updates prompt and chips on Vary composition, and snapshots intendedComposition at generation time", async () => {
    const { service, addAsset } = setup();
    vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "gpt-image-2",
    });
    vi.spyOn(service, "upload").mockImplementation(
      async (_token, _id, variant) =>
        variant === "display"
          ? uploaded("display", 768, 1024)
          : uploaded("preview", 240, 320),
    );
    const studio = await openStudio(service);
    expect(studio.getByTestId("portrait-composition")).toBeTruthy();
    const initialChips = studio
      .getAllByTestId("portrait-composition-chip")
      .map((el) => el.textContent?.trim());
    expect(initialChips).toHaveLength(8);
    const promptInput = studio.getByLabelText(/Prompt/) as HTMLTextAreaElement;
    const initialPrompt = promptInput.value;
    expect(initialPrompt).not.toContain("expressive bust or half-body");

    const varyButton = studio.getByRole("button", { name: /Vary composition/ });
    await fireEvent.click(varyButton);
    const variedChips = studio
      .getAllByTestId("portrait-composition-chip")
      .map((el) => el.textContent?.trim());
    expect(variedChips).not.toEqual(initialChips);
    expect(promptInput.value).not.toBe(initialPrompt);

    // Generate with variantIndex=1, then vary again before publish: published metadata keeps the generated snapshot.
    await fireEvent.click(studio.getByRole("button", { name: /^Generate$/ }));
    await studio.findByAltText("preview variant");
    await fireEvent.click(varyButton);
    const postGenChips = studio
      .getAllByTestId("portrait-composition-chip")
      .map((el) => el.textContent?.trim());
    expect(postGenChips).not.toEqual(variedChips);

    await fireEvent.click(studio.getByRole("button", { name: /^Publish$/ }));
    await studio.findByTestId("catalogue-added");
    const [, asset] = addAsset.mock.calls[0];
    expect(asset.provenance.intendedComposition).toBeDefined();
    expect(
      Object.keys(asset.provenance.intendedComposition ?? {}).sort(),
    ).toEqual([
      "age",
      "cameraAngle",
      "expression",
      "framing",
      "genderPresentation",
      "lightingMood",
      "physique",
      "pose",
    ]);
    // Matches variantIndex=1 (pose label in variedChips, not postGenChips)
    expect(variedChips.join(" ")).not.toEqual(postGenChips.join(" "));
    expect((varyButton as HTMLButtonElement).disabled).toBe(true);
  });

  it("hides NPC composition controls and omits intendedComposition for non-NPC proposals", async () => {
    const { service, addAsset } = setup();
    vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "gpt-image-2",
    });
    vi.spyOn(service, "upload").mockImplementation(
      async (_token, _id, variant) =>
        variant === "display"
          ? uploaded("display", 1280, 720)
          : uploaded("preview", 320, 180),
    );
    const cards = await screen.findAllByTestId("artwork-proposal");
    const atmoCard = cards.find((card) =>
      card.textContent?.includes("atmosphere · pirate"),
    );
    expect(atmoCard).toBeTruthy();
    await fireEvent.change(within(atmoCard!).getByRole("combobox"), {
      target: { value: "approved" },
    });
    await fireEvent.click(
      await within(atmoCard!).findByRole("button", { name: /Studio/ }),
    );
    const studio = within(screen.getByTestId("artwork-studio"));
    expect(studio.queryByTestId("portrait-composition")).toBeNull();
    expect(
      studio.queryByRole("button", { name: /Vary composition/ }),
    ).toBeNull();
    expect((studio.getByLabelText(/Prompt/) as HTMLTextAreaElement).value).toBe(
      "Painterly tabletop RPG environment illustration, wide 16:9 scene: dawn quiet, interior, town. Atmospheric lighting, cohesive pirate palette. No text, watermarks, borders or UI.",
    );

    await fireEvent.click(studio.getByRole("button", { name: /^Generate$/ }));
    await fireEvent.click(
      await studio.findByRole("button", { name: /^Publish$/ }),
    );
    await studio.findByTestId("catalogue-added");
    expect(
      addAsset.mock.calls[0][1].provenance.intendedComposition,
    ).toBeUndefined();
    expect(addAsset.mock.calls[0][1].provenance.visualIdentity).toBeUndefined();
    expect(studio.queryByTestId("portrait-identity")).toBeNull();
  });

  it("rolls NPC visual identity, reuses it across 504 retry, supports New identity & prompt comparison, preserves manual edits, and publishes provenance.visualIdentity", async () => {
    sessionStorage.clear();
    const { service, addAsset } = setup();
    const identityA = {
      apparentAge: "mid thirties",
      physique: "lean, wiry build",
      presentation: "female",
      faceMorphology: "sharp cheekbones, flinty grey eyes, narrow nose",
      hairAndGrooming: "auburn hair cropped asymmetrically",
      complexionAndMarks: "wind-tanned skin with a crescent eyebrow scar",
      attireAndAccessories:
        "salt-stained navy coat with brass harbour insignia",
    };
    const identityB = {
      ...identityA,
      faceMorphology: "broad jaw, amber eyes, crooked bridge",
      hairAndGrooming: "braided jet-black hair tucked behind one ear",
    };

    const enrichIdentity = vi
      .spyOn(service, "enrichIdentity")
      .mockResolvedValueOnce({
        status: "ready",
        identity: identityA,
        meta: {
          schemaVersion: 1,
          promptVersion: 1,
          source: "llm",
          model: "luna-fast",
        },
      })
      .mockResolvedValueOnce({
        status: "ready",
        identity: identityB,
        meta: {
          schemaVersion: 1,
          promptVersion: 1,
          source: "llm",
          model: "luna-fast",
        },
      });

    const generate = vi
      .spyOn(service, "generate")
      .mockRejectedValueOnce(
        new AdminConsoleError("The image service timed out.", 504, {
          code: "UPSTREAM_TIMEOUT",
        }),
      )
      .mockImplementation(async (_token, input) => ({
        image: btoa("png"),
        model: "gpt-image-2",
        visualIdentity: input.visualIdentity ?? identityA,
        identityMeta: input.visualIdentityMeta ?? {
          schemaVersion: 1,
          promptVersion: 1,
          source: "llm",
          model: "luna-fast",
        },
      }));
    vi.spyOn(service, "upload").mockImplementation(
      async (_token, _id, variant) =>
        variant === "display"
          ? uploaded("display", 768, 1024)
          : uploaded("preview", 240, 320),
    );

    const studio = await openStudio(service);
    const identityPanel = await studio.findByTestId("portrait-identity");
    expect(identityPanel.textContent).toContain("sharp cheekbones");
    expect(identityPanel.textContent).toContain("luna-fast");
    expect(enrichIdentity).toHaveBeenCalledTimes(1);

    const promptInput = studio.getByLabelText(/Prompt/) as HTMLTextAreaElement;
    expect(promptInput.value).toContain("sharp cheekbones");

    // Toggle procedural vs enriched prompt comparison
    await fireEvent.click(
      studio.getByRole("button", { name: /Compare prompts/ }),
    );
    expect(studio.getByTestId("portrait-prompt-compare")).toBeTruthy();

    // Retry after 504 reuses the exact same identity without re-calling enrichIdentity
    await fireEvent.click(studio.getByRole("button", { name: /^Generate$/ }));
    await studio.findByRole("alert");
    await fireEvent.click(studio.getByRole("button", { name: /^Generate$/ }));
    await studio.findByAltText("preview variant");
    expect(enrichIdentity).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][1]).toMatchObject({
      visualIdentity: identityA,
      visualIdentityMeta: { source: "llm", model: "luna-fast" },
    });
    expect(generate.mock.calls[1][1]).toMatchObject({
      visualIdentity: identityA,
      visualIdentityMeta: { source: "llm", model: "luna-fast" },
    });

    // Manual edit sets promptDirty so rolling a New identity does not clobber operator text
    await fireEvent.input(promptInput, {
      target: { value: "Operator custom prompt override." },
    });
    await fireEvent.click(studio.getByRole("button", { name: /New identity/ }));
    await vi.waitFor(() =>
      expect(studio.getByTestId("portrait-identity").textContent).toContain(
        "broad jaw",
      ),
    );
    expect(enrichIdentity).toHaveBeenCalledTimes(2);
    expect(enrichIdentity.mock.calls[1][1].previousIdentitySummary).toContain(
      "sharp cheekbones",
    );
    expect(promptInput.value).toBe("Operator custom prompt override.");

    // Applying enriched mode updates prompt explicitly; publishing stores snapshot
    await fireEvent.click(
      studio.getByRole("button", { name: /Apply enriched/ }),
    );
    expect(promptInput.value).toContain("broad jaw");

    await fireEvent.click(studio.getByRole("button", { name: /^Generate/ }));
    await studio.findByAltText("preview variant");
    await fireEvent.click(
      await studio.findByRole("button", { name: /^Publish$/ }),
    );
    await studio.findByTestId("catalogue-added");
    expect(addAsset.mock.calls[0][1].provenance.visualIdentity).toEqual({
      schemaVersion: 1,
      promptVersion: 1,
      source: "llm",
      model: "luna-fast",
      identity: identityB,
    });
  });

  it("displays procedural fallback banner when identity enrichment falls back", async () => {
    sessionStorage.clear();
    const { service } = setup();
    vi.spyOn(service, "enrichIdentity").mockResolvedValue({
      status: "fallback",
      identity: null,
      meta: {
        schemaVersion: 1,
        promptVersion: 1,
        source: "fallback",
        fallbackReason: "timeout",
      },
    });
    const studio = await openStudio(service);
    const panel = await studio.findByTestId("portrait-identity");
    expect(panel.textContent).toMatch(/fallback/i);
    expect(panel.textContent).toContain("timeout");
  });

  it("clears pending identity roll without sending npcCandidate when procedural mode is active and generate runs", async () => {
    sessionStorage.clear();
    const { service } = setup();
    vi.spyOn(service, "enrichIdentity").mockImplementation(
      () => new Promise(() => {}),
    );
    const generateSpy = vi
      .spyOn(service, "generate")
      .mockRejectedValue(new Error("boom"));

    const studio = await openStudio(service);
    await studio.findByText("Rolling visual identity…");
    await fireEvent.click(
      studio.getByRole("button", { name: "Compare prompts" }),
    );
    await fireEvent.click(
      studio.getByRole("button", { name: "Use procedural" }),
    );
    await fireEvent.click(studio.getByRole("button", { name: "Generate" }));

    await vi.waitFor(() => {
      expect(generateSpy).toHaveBeenCalledTimes(1);
    });
    expect(generateSpy.mock.calls[0]?.[1].npcCandidate).toBeUndefined();
    expect(studio.queryByText("Rolling visual identity…")).toBeNull();
  });

  it("renders requested context and pre-publish observable metadata review for identity-aware NPC proposals (#5963)", async () => {
    sessionStorage.clear();
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(makeDraft());
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    const addAsset = vi
      .spyOn(vocabularyService, "addAsset")
      .mockImplementation(async (_token, asset) => ({
        assetId: asset.id,
        draftRevision: 1,
      }));
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    vi.spyOn(service, "saveReviews").mockImplementation(
      async (_token, next) => ({
        reviews: next,
      }),
    );
    const identityDemandExport = {
      protocolVersion: 1 as const,
      countUnit: "facet-observations" as const,
      coverageCountUnit: "observations" as const,
      thresholds: { minObservations: 5, minDays: 2 },
      retentionDays: 180,
      coverage: {
        explicit: 10,
        unspecified: 0,
        ambiguous: 0,
        contradictory: 0,
        historicalUnknown: 0,
      },
      items: [
        {
          requestedGenre: "contemporary" as const,
          roleCue: "official",
          facet: "nationality" as const,
          value: "filipino",
          outcomeBucket: "missing" as const,
          observationCount: 10,
          distinctDays: 3,
        },
      ],
      coarseItems: [],
      statusSummary: [],
      suppressed: { cells: 0, observations: 0 },
      truncated: false,
    };
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [],
      truncated: false,
      identityDemand: identityDemandExport,
    });

    const filipinoIdentity = {
      apparentAge: "early thirties",
      physique: "lean, poised build",
      presentation: "female",
      faceMorphology: "oval face, warm dark eyes, defined cheekbones",
      hairAndGrooming: "wavy black hair pinned at the nape",
      complexionAndMarks: "medium-brown skin with a faint chin mole",
      attireAndAccessories: "tailored charcoal blazer over crisp collar",
    };
    const enrichSpy = vi.spyOn(service, "enrichIdentity").mockResolvedValue({
      status: "ready",
      identity: filipinoIdentity,
      meta: {
        schemaVersion: 1,
        promptVersion: 2,
        source: "llm",
        model: "luna-fast",
      },
    });
    vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "gpt-image-2",
      visualIdentity: filipinoIdentity,
      identityMeta: {
        schemaVersion: 1,
        promptVersion: 2,
        source: "llm",
        model: "luna-fast",
      },
    });
    vi.spyOn(service, "upload").mockImplementation(
      async (_token, _id, variant) =>
        variant === "display"
          ? uploaded("display", 768, 1024)
          : uploaded("preview", 240, 320),
    );

    render(ArtworkCuration, {
      props: {
        service,
        token: "admin",
        vocabularyService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
      },
    });

    const studio = await openStudio(service);
    const requestedBlock = await studio.findByTestId(
      "portrait-requested-context",
    );
    expect(requestedBlock.textContent).toContain("nationality: filipino");
    expect(
      enrichSpy.mock.calls[0]?.[1].proposal.identityContext?.facets.nationality
        ?.values,
    ).toEqual(["filipino"]);

    const promptInput = studio.getByLabelText(/Prompt/) as HTMLTextAreaElement;
    expect(promptInput.value).toContain("Filipino official");

    await fireEvent.click(studio.getByRole("button", { name: /^Generate$/ }));
    const reviewPanel = await studio.findByTestId("portrait-metadata-review");
    expect(reviewPanel.textContent!.replace(/\s+/g, " ")).toContain(
      "never ethnicity or nationality",
    );

    // Operator edits observable complexion and review state before publishing
    const stateSelect = studio.getByLabelText("Identity review state");
    await fireEvent.change(stateSelect, { target: { value: "adjusted" } });
    const complexionInput = studio.getByLabelText("Observed complexion");
    await fireEvent.input(complexionInput, {
      target: { value: "medium-brown" },
    });
    const notesInput = studio.getByLabelText("Review notes");
    await fireEvent.input(notesInput, {
      target: { value: "Verified crisp lighting." },
    });

    await fireEvent.click(
      await studio.findByRole("button", { name: /^Publish$/ }),
    );
    await studio.findByTestId("catalogue-added");
    const addedAsset = addAsset.mock.calls[0][1];
    expect(
      addedAsset.provenance.intendedIdentity?.facets.nationality?.values,
    ).toEqual(["filipino"]);
    expect(addedAsset.review.identityReview).toEqual({
      schemaVersion: 1,
      reviewState: "adjusted",
      visibleFeatures: {
        apparentAge: "early thirties",
        presentation: "female",
        complexion: "medium-brown",
      },
      notes: "Verified crisp lighting.",
    });
  });

  it("defaults identityReview to adjusted after manual prompt edit and preserves requested nationality cue on identity fallback (#5963)", async () => {
    sessionStorage.clear();
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(makeDraft());
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    const addAsset = vi
      .spyOn(vocabularyService, "addAsset")
      .mockImplementation(async (_token, asset) => ({
        assetId: asset.id,
        draftRevision: 1,
      }));
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    vi.spyOn(service, "saveReviews").mockImplementation(
      async (_token, next) => ({
        reviews: next,
      }),
    );
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [],
      truncated: false,
      identityDemand: {
        protocolVersion: 1,
        countUnit: "facet-observations",
        coverageCountUnit: "observations",
        thresholds: { minObservations: 5, minDays: 2 },
        retentionDays: 180,
        coverage: {
          explicit: 8,
          unspecified: 0,
          ambiguous: 0,
          contradictory: 0,
          historicalUnknown: 0,
        },
        items: [
          {
            requestedGenre: "contemporary",
            roleCue: "official",
            facet: "nationality",
            value: "filipino",
            outcomeBucket: "missing",
            observationCount: 8,
            distinctDays: 3,
          },
        ],
        coarseItems: [],
        statusSummary: [],
        suppressed: { cells: 0, observations: 0 },
        truncated: false,
      },
    });
    vi.spyOn(service, "enrichIdentity").mockResolvedValue({
      status: "fallback",
      identity: null,
      meta: {
        schemaVersion: 1,
        promptVersion: 2,
        source: "fallback",
        fallbackReason: "upstream-502",
      },
    });
    vi.spyOn(service, "generate").mockResolvedValue({
      image: btoa("png"),
      model: "gpt-image-2",
      visualIdentity: null,
      identityMeta: {
        schemaVersion: 1,
        promptVersion: 2,
        source: "fallback",
        fallbackReason: "upstream-502",
      },
    });
    vi.spyOn(service, "upload").mockImplementation(
      async (_token, _id, variant) =>
        variant === "display"
          ? uploaded("display", 768, 1024)
          : uploaded("preview", 240, 320),
    );

    render(ArtworkCuration, {
      props: {
        service,
        token: "admin",
        vocabularyService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
      },
    });

    const studio = await openStudio(service);
    const promptInput = studio.getByLabelText(/Prompt/) as HTMLTextAreaElement;
    expect(promptInput.value).toContain("Filipino official");

    await fireEvent.input(promptInput, {
      target: {
        value: `${promptInput.value} Soft rain-streaked glass behind.`,
      },
    });
    await fireEvent.click(studio.getByRole("button", { name: /^Generate$/ }));
    const reviewPanel = await studio.findByTestId("portrait-metadata-review");
    expect(
      (reviewPanel.querySelector("select") as HTMLSelectElement).value,
    ).toBe("adjusted");

    await fireEvent.click(
      await studio.findByRole("button", { name: /^Publish$/ }),
    );
    await studio.findByTestId("catalogue-added");
    const addedAsset = addAsset.mock.calls[0][1];
    expect(addedAsset.provenance.visualIdentity).toBeUndefined();
    expect(
      addedAsset.provenance.intendedIdentity?.facets.nationality?.values,
    ).toEqual(["filipino"]);
    expect(addedAsset.review.identityReview?.reviewState).toBe("adjusted");
  });
});

describe("artwork curation: unmet demand", () => {
  function setupPriority() {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const generated = {
      ...demandRow(),
      observationCount: 40,
      origin: "public-generator",
      signalKind: "generated",
      requestedGenre: "pirate",
      matchedGenre: null,
    };
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [
        generated,
        {
          ...generated,
          signature: "c".repeat(64),
          observationCount: 2,
          origin: "adventure",
          signalKind: "encountered",
        },
        // Historical row: shown separately, never scored.
        { ...demandRow(), signature: "d".repeat(64), observationCount: 5 },
      ],
      truncated: false,
      totals: {
        generated: 40,
        encountered: 2,
        unknown: 5,
        attributed: 42,
        delivered: 9,
      },
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    renderCuration(service);
  }

  it("ranks unmet demand with origin breakdown and re-weights without changing counts", async () => {
    setupPriority();
    await fireEvent.click(
      await screen.findByRole("button", { name: "Unmet demand" }),
    );
    const row = (await screen.findAllByTestId("opportunity"))[0];
    expect(row.textContent).toContain("human, official");
    expect(row.textContent).toContain("46");
    const totals = screen
      .getByTestId("demand-totals")
      .textContent!.replace(/\s+/g, " ");
    expect(totals).toContain("5 historical");
    expect(totals).toContain("9 Adventure image delivery events (not demand)");
    expect(screen.getByTestId("priority-diagnostics").textContent).toContain(
      "5 historical or unknown",
    );

    await fireEvent.input(screen.getByLabelText("Encountered ×"), {
      target: { value: "10" },
    });
    const reweighted = (await screen.findAllByTestId("opportunity"))[0];
    expect(reweighted.textContent).toContain("60");
    expect(screen.getByTestId("priority-summary").textContent).toContain(
      "40 generated",
    );

    await fireEvent.change(screen.getByLabelText("Origin"), {
      target: { value: "adventure" },
    });
    expect(screen.getByTestId("priority-summary").textContent).toContain(
      "0 generated",
    );
  });

  it("explains invalid weights instead of ranking", async () => {
    setupPriority();
    await fireEvent.click(
      await screen.findByRole("button", { name: "Unmet demand" }),
    );
    await screen.findAllByTestId("opportunity");
    await fireEvent.input(screen.getByLabelText("Generated ×"), {
      target: { value: "500" },
    });
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Weights must be between 0 and 100",
    );
    expect(screen.queryAllByTestId("opportunity")).toHaveLength(0);

    // A cleared field is an error, not a silent return to the default.
    await fireEvent.input(screen.getByLabelText("Generated ×"), {
      target: { value: "" },
    });
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Weights must be between 0 and 100",
    );
  });
});

describe("artwork curation: candidate words", () => {
  const candidate = (
    decision: "ignored" | "added" | null = null,
  ): CandidateWord => ({
    word: "scarred",
    runs: 7,
    days: 3,
    firstSeenDay: "2026-12-01",
    lastSeenDay: "2026-12-06",
    decision,
    slices: [
      { type: "npc", genre: "fantasy", environment: "production", runs: 7 },
    ],
  });
  const response = (items: CandidateWord[]) => ({
    threshold: { minRuns: 5, minDays: 2 },
    structuredThreshold: { minRuns: 1, minDays: 1 },
    retentionDays: 180,
    items,
    truncated: false,
  });
  async function openCandidates(items = [candidate()]) {
    const { service, vocabularyService } = setup();
    const candidates = vi
      .spyOn(service, "candidates")
      .mockResolvedValue(response(items));
    await fireEvent.click(
      await screen.findByRole("button", { name: "Candidate words" }),
    );
    return { service, vocabularyService, candidates };
  }

  it("lists words with environment, and Ignore saves and reloads", async () => {
    const { service, candidates } = await openCandidates();
    const decide = vi
      .spyOn(service, "decideCandidate")
      .mockResolvedValue({ word: "scarred", decision: "ignored" });
    const row = await screen.findByTestId("candidate-row");
    expect(row.textContent).toContain("scarred");
    expect(row.textContent).toContain("production");
    expect(
      screen.getByText(
        /Roles and ancestries surface after 1 run on 1 day; visual cues and legacy words after 5 runs on 2 distinct UTC days\./,
      ),
    ).toBeTruthy();
    await fireEvent.click(within(row).getByRole("button", { name: /Ignore/ }));
    expect(decide).toHaveBeenCalledWith("admin", "scarred", "ignored");
    expect(candidates).toHaveBeenCalledTimes(2);
  });

  it("filters by environment", async () => {
    const { candidates } = await openCandidates();
    await screen.findByTestId("candidate-row");
    await fireEvent.change(screen.getByLabelText("Environment"), {
      target: { value: "staging" },
    });
    expect(candidates).toHaveBeenLastCalledWith("admin", {
      view: "open",
      environment: "staging",
    });
  });

  it("ignores a slower answer for an earlier filter", async () => {
    const { service } = setup();
    let finishAll: (value: ReturnType<typeof response>) => void = () => {};
    const slowAll = new Promise<ReturnType<typeof response>>((resolve) => {
      finishAll = resolve;
    });
    const staging = { ...candidate(), word: "hooded" };
    vi.spyOn(service, "candidates")
      .mockReturnValueOnce(slowAll)
      .mockResolvedValueOnce(response([staging]));
    await fireEvent.click(
      await screen.findByRole("button", { name: "Candidate words" }),
    );
    await fireEvent.change(screen.getByLabelText("Environment"), {
      target: { value: "staging" },
    });
    expect((await screen.findByTestId("candidate-row")).textContent).toContain(
      "hooded",
    );
    finishAll(response([candidate()]));
    await slowAll;
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tick();
    const rows = screen.getAllByTestId("candidate-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("hooded");
    expect(rows[0].textContent).not.toContain("scarred");
  });

  it("adds a word to the draft and marks the candidate added in one step", async () => {
    const { service, vocabularyService } = await openCandidates();
    const saveWord = vi
      .spyOn(vocabularyService, "saveWord")
      .mockResolvedValue({ word: "scarred", draftRevision: 4 });
    const decide = vi.spyOn(service, "decideCandidate");
    await fireEvent.click(
      await screen.findByRole("button", { name: /Add to vocabulary/ }),
    );
    expect(screen.queryByTestId("candidate-snippet")).toBeNull();
    expect(screen.queryByRole("button", { name: "Mark as added" })).toBeNull();
    await fireEvent.change(screen.getByLabelText("Kind of word"), {
      target: { value: "feature" },
    });
    await fireEvent.input(screen.getByLabelText(/^Synonyms \(optional/), {
      target: { value: "scar-faced" },
    });
    const form = screen.getByRole("cell", { name: /Kind of word/ });
    await fireEvent.click(
      within(form).getByRole("button", { name: "Add to vocabulary" }),
    );
    await vi.waitFor(() => expect(saveWord).toHaveBeenCalled());
    expect(saveWord).toHaveBeenCalledWith("admin", "scarred", {
      facets: ["feature"],
      synonyms: ["scar-faced"],
      fromCandidate: true,
      reviewer: "Mira",
    });
    expect(decide).not.toHaveBeenCalled();
  });

  it("reloads the list after the add, and shows added words with a draft note", async () => {
    const { vocabularyService, candidates } = await openCandidates();
    vi.spyOn(vocabularyService, "saveWord").mockResolvedValue({
      word: "scarred",
      draftRevision: 4,
    });
    await fireEvent.click(
      await screen.findByRole("button", { name: /Add to vocabulary/ }),
    );
    candidates.mockResolvedValue(response([]));
    const before = candidates.mock.calls.length;
    await fireEvent.click(
      within(screen.getByRole("cell", { name: /Kind of word/ })).getByRole(
        "button",
        { name: "Add to vocabulary" },
      ),
    );
    await vi.waitFor(() =>
      expect(candidates.mock.calls.length).toBe(before + 1),
    );
    expect(await screen.findByText(/No word has reached/)).toBeTruthy();
    candidates.mockResolvedValue(response([candidate("added")]));
    await fireEvent.click(screen.getByRole("button", { name: "Added" }));
    expect(
      (await screen.findByTestId("candidate-added-note")).textContent,
    ).toContain("vocabulary draft");
  });

  it("adds a candidate as a synonym of an existing word", async () => {
    const { vocabularyService } = await openCandidates();
    const saveWord = vi
      .spyOn(vocabularyService, "saveWord")
      .mockResolvedValue({ word: "aged", draftRevision: 4 });
    await fireEvent.click(
      await screen.findByRole("button", { name: /Add to vocabulary/ }),
    );
    await fireEvent.change(screen.getByLabelText("Kind of word"), {
      target: { value: "synonym-of" },
    });
    await fireEvent.change(screen.getByLabelText("Existing word"), {
      target: { value: "aged" },
    });
    await fireEvent.click(
      within(screen.getByRole("cell", { name: /Kind of word/ })).getByRole(
        "button",
        { name: "Add to vocabulary" },
      ),
    );
    await vi.waitFor(() => expect(saveWord).toHaveBeenCalled());
    const [, word, input] = saveWord.mock.calls[0];
    expect(word).toBe("aged");
    expect(input).toMatchObject({ fromCandidate: "scarred", reviewer: "Mira" });
    expect(input.synonyms).toContain("scarred");
  });

  it("keeps the row and shows the error when the add fails", async () => {
    const { vocabularyService } = await openCandidates();
    vi.spyOn(vocabularyService, "saveWord").mockRejectedValue(
      new AdminConsoleError("Changed by someone else", 409),
    );
    await fireEvent.click(
      await screen.findByRole("button", { name: /Add to vocabulary/ }),
    );
    await fireEvent.click(
      within(screen.getByRole("cell", { name: /Kind of word/ })).getByRole(
        "button",
        { name: "Add to vocabulary" },
      ),
    );
    expect(await screen.findByText("Changed by someone else")).toBeTruthy();
    expect(screen.getAllByTestId("candidate-row")).toHaveLength(1);
  });

  it("offers only Ignore for a word that cannot be a vocabulary word", async () => {
    await openCandidates([{ ...candidate(), word: "it's" }]);
    const row = await screen.findByTestId("candidate-row");
    expect(
      within(row).queryByRole("button", { name: /Add to vocabulary/ }),
    ).toBeNull();
    expect(
      within(row).getByTestId("candidate-shape-note").textContent,
    ).toContain("letters and hyphens");
    expect(within(row).getByRole("button", { name: /Ignore/ })).toBeTruthy();
  });

  it("asks for a reviewer name before adding", async () => {
    const { service } = setup({}, memoryStorage());
    vi.spyOn(service, "candidates").mockResolvedValue(response([candidate()]));
    await fireEvent.click(
      await screen.findByRole("button", { name: "Candidate words" }),
    );
    await fireEvent.click(
      await screen.findByRole("button", { name: /Add to vocabulary/ }),
    );
    const form = screen.getByRole("cell", { name: /Kind of word/ });
    expect(form.textContent).toContain("Enter your name above");
    expect(
      (
        within(form).getByRole("button", {
          name: "Add to vocabulary",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("offers Restore for an ignored word", async () => {
    await openCandidates([candidate("ignored")]);
    expect(await screen.findByRole("button", { name: /Restore/ })).toBeTruthy();
  });

  it("explains the threshold when empty and shows an error banner on failure", async () => {
    const { service } = setup();
    vi.spyOn(service, "candidates")
      .mockResolvedValueOnce(response([]))
      .mockRejectedValueOnce(new AdminConsoleError("Candidates down", 500));
    await fireEvent.click(
      await screen.findByRole("button", { name: "Candidate words" }),
    );
    expect(
      await screen.findByText(
        /1 run on 1 day \(roles and ancestries\) or 5 runs on 2 distinct UTC days \(visual cues and legacy\)/,
      ),
    ).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Ignored" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Candidates down",
    );
  });

  it("shows origin badges, prioritises structured rows, filters by origin, and quick-promotes in one click", async () => {
    const roleItem = {
      ...candidate(),
      word: "auditor",
      source: "role" as const,
      runs: 5,
    };
    const ancestryItem = {
      ...candidate(),
      word: "aasimar",
      source: "ancestry" as const,
      runs: 6,
    };
    const visualItem = {
      ...candidate(),
      word: "scarred",
      source: "visual-cue" as const,
      runs: 40,
    };
    const { service, vocabularyService, candidates } = await openCandidates([
      visualItem,
      roleItem,
      ancestryItem,
    ]);
    await screen.findAllByTestId("candidate-row");

    const rows = screen.getAllByTestId("candidate-row");
    expect(
      rows.map((r) =>
        within(r).getByTestId("candidate-source-badge").textContent?.trim(),
      ),
    ).toEqual(["Ancestry", "Role", "Visual cue"]);
    expect(rows[0].textContent).toContain("aasimar");
    expect(rows[1].textContent).toContain("auditor");
    expect(rows[2].textContent).toContain("scarred");

    await fireEvent.change(screen.getByLabelText("Origin"), {
      target: { value: "structured" },
    });
    expect(candidates).toHaveBeenLastCalledWith("admin", {
      view: "open",
      environment: "all",
      source: "structured",
    });

    await fireEvent.change(screen.getByLabelText("Origin"), {
      target: { value: "all" },
    });
    expect(candidates).toHaveBeenLastCalledWith("admin", {
      view: "open",
      environment: "all",
    });

    let resolveSave!: (value: { word: string; draftRevision: number }) => void;
    const saveWord = vi.spyOn(vocabularyService, "saveWord").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );
    const decide = vi.spyOn(service, "decideCandidate");

    const roleRow = screen
      .getAllByTestId("candidate-row")
      .find((r) => r.textContent?.includes("auditor"))!;
    const quickButton = within(roleRow).getByRole("button", {
      name: /Quick add: Specific role \(NPC\)/,
    }) as HTMLButtonElement;
    await fireEvent.click(quickButton);
    await fireEvent.click(quickButton);
    expect(saveWord).toHaveBeenCalledTimes(1);
    expect(saveWord).toHaveBeenCalledWith("admin", "auditor", {
      facets: ["specific-role"],
      synonyms: [],
      fromCandidate: true,
      reviewer: "Mira",
    });
    expect(decide).not.toHaveBeenCalled();

    candidates.mockResolvedValue(response([ancestryItem, visualItem]));
    resolveSave({ word: "auditor", draftRevision: 9 });
    await vi.waitFor(() =>
      expect(screen.getAllByTestId("candidate-row")).toHaveLength(2),
    );
  });

  it("keeps the row and shows an alert when quick-add fails", async () => {
    const roleItem = {
      ...candidate(),
      word: "auditor",
      source: "role" as const,
    };
    const { vocabularyService } = await openCandidates([roleItem]);
    vi.spyOn(vocabularyService, "saveWord").mockRejectedValue(
      new AdminConsoleError("Already taken", 409),
    );
    await fireEvent.click(
      await screen.findByRole("button", {
        name: /Quick add: Specific role \(NPC\)/,
      }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Already taken",
    );
    expect(screen.getAllByTestId("candidate-row")).toHaveLength(1);
  });

  it("pre-fills role/ancestry facet and suggests matching synonym targets with live search", async () => {
    const { service, draft } = setup();
    draft.mockResolvedValue(
      makeDraft({
        entries: [
          {
            word: "aged",
            facets: ["age"],
            synonyms: ["old"],
            origin: "bundled",
            usage: 2,
          },
          {
            word: "merchant",
            facets: ["specific-role"],
            synonyms: ["trader"],
            origin: "bundled",
            usage: 4,
          },
        ],
      }),
    );
    vi.spyOn(service, "candidates").mockResolvedValue(
      response([{ ...candidate(), word: "auditor", source: "role" as const }]),
    );
    await fireEvent.click(
      await screen.findByRole("button", { name: "Candidate words" }),
    );
    await fireEvent.click(
      await screen.findByRole("button", { name: /Add to vocabulary/ }),
    );
    const kindSelect = screen.getByLabelText(
      "Kind of word",
    ) as HTMLSelectElement;
    expect(kindSelect.value).toBe("specific-role");

    await fireEvent.change(kindSelect, { target: { value: "synonym-of" } });
    const existingSelect = screen.getByLabelText("Existing word");
    await vi.waitFor(() => {
      const groups = [...existingSelect.querySelectorAll("optgroup")].map(
        (group) => group.getAttribute("label"),
      );
      expect(groups).toEqual([
        "Suggested (Specific role (NPC))",
        "All other words",
      ]);
    });

    await fireEvent.input(screen.getByLabelText("Filter existing words"), {
      target: { value: "trader" },
    });
    const optionValues = [...existingSelect.querySelectorAll("option")].map(
      (opt) => (opt as HTMLOptionElement).value,
    );
    expect(optionValues).toEqual(["", "merchant"]);
  });

  it("refreshes ArtworkCuration vocabulary state when a candidate word is added so Proposals reflects it", async () => {
    const stagingFp = "e".repeat(64);
    const initialDraft = makeDraft({
      environments: [
        {
          environment: "staging",
          fingerprint: stagingFp,
          release: 1,
          bundled: false,
          recent: [],
          healthy: true,
        },
        {
          environment: "prod",
          fingerprint: null,
          release: null,
          bundled: true,
          recent: [],
          healthy: true,
        },
      ],
    });
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    const draftSpy = vi
      .spyOn(vocabularyService, "draft")
      .mockResolvedValue(initialDraft);
    vi.spyOn(vocabularyService, "vocabularyFor").mockResolvedValue(
      getBundledArtworkVocabulary(),
    );
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    const demandSpy = vi.spyOn(service, "demand").mockResolvedValue({
      items: [demandRow()],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    vi.spyOn(service, "candidates").mockResolvedValue(response([candidate()]));
    vi.spyOn(vocabularyService, "saveWord").mockResolvedValue({
      word: "scarred",
      draftRevision: 4,
    });

    render(ArtworkCuration, {
      props: {
        service,
        token: "admin",
        vocabularyService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
      },
    });

    await screen.findAllByTestId("artwork-proposal");
    const initialDraftCalls = draftSpy.mock.calls.length;
    const initialDemandCalls = demandSpy.mock.calls.length;

    await fireEvent.click(
      screen.getByRole("button", { name: "Candidate words" }),
    );
    await fireEvent.click(
      await screen.findByRole("button", { name: /Add to vocabulary/ }),
    );
    await fireEvent.change(screen.getByLabelText("Kind of word"), {
      target: { value: "feature" },
    });
    await fireEvent.click(
      within(screen.getByRole("cell", { name: /Kind of word/ })).getByRole(
        "button",
        { name: "Add to vocabulary" },
      ),
    );

    await vi.waitFor(() => {
      expect(draftSpy.mock.calls.length).toBeGreaterThan(initialDraftCalls);
      expect(demandSpy.mock.calls.length).toBeGreaterThan(initialDemandCalls);
    });
  });
});

describe("artwork curation: live release and vocabulary", () => {
  const prodDraft = () =>
    makeDraft({
      environments: [
        {
          environment: "staging",
          fingerprint: null,
          release: null,
          bundled: true,
          recent: [],
          healthy: true,
        },
        {
          environment: "prod",
          fingerprint: "c".repeat(64),
          release: 3,
          bundled: false,
          recent: [],
          healthy: true,
        },
      ],
    });

  it("builds proposals under the production release", async () => {
    const { vocabularyService, draft } = setup();
    draft.mockResolvedValue(prodDraft());
    const forRelease = vi
      .spyOn(vocabularyService, "vocabularyFor")
      .mockImplementation(async () => getBundledArtworkVocabulary());
    await screen.findAllByTestId("artwork-proposal");
    expect(forRelease).toHaveBeenCalledWith("admin", "c".repeat(64));
  });

  it("uses the built-in tags and says so when the release cannot be read", async () => {
    const { vocabularyService, draft } = setup();
    draft.mockResolvedValue(prodDraft());
    vi.spyOn(vocabularyService, "vocabularyFor").mockRejectedValue(
      new AdminConsoleError("A stored release could not be read."),
    );
    expect(
      (await screen.findAllByTestId("artwork-proposal")).length,
    ).toBeGreaterThan(0);
    expect((await screen.findByRole("status")).textContent).toContain(
      "built-in tags",
    );
  });

  it("opens the vocabulary view and asks for the reviewer name once", async () => {
    const storage = memoryStorage();
    setup({}, storage);
    await fireEvent.click(
      await screen.findByRole("button", { name: "Vocabulary" }),
    );
    expect(await screen.findByTestId("vocabulary-editor")).toBeTruthy();
    const name = screen.getByLabelText("Your name") as HTMLInputElement;
    await fireEvent.input(name, { target: { value: "Mira" } });
    await fireEvent.change(name);
    expect(storage.store.get("codex-admin-reviewer-name")).toBe("Mira");
  });

  it("refuses a name the Worker would refuse and does not store it", async () => {
    const storage = memoryStorage();
    setup({}, storage);
    await fireEvent.click(
      await screen.findByRole("button", { name: "Vocabulary" }),
    );
    const name = (await screen.findByLabelText(
      "Your name",
    )) as HTMLInputElement;
    await fireEvent.input(name, { target: { value: "<b>" } });
    await fireEvent.change(name);
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Use 1 to 64",
    );
    expect(storage.store.has("codex-admin-reviewer-name")).toBe(false);
  });
});

describe("artwork curation: priority open in studio and staging vocabulary", () => {
  const prodFp = "c".repeat(64);
  const stagingFp = "d".repeat(64);

  const stagingOnlyDraft = () =>
    makeDraft({
      environments: [
        {
          environment: "staging",
          fingerprint: stagingFp,
          release: 4,
          bundled: false,
          recent: [],
          healthy: true,
        },
        {
          environment: "prod",
          fingerprint: null,
          release: null,
          bundled: true,
          recent: [],
          healthy: true,
        },
      ],
    });

  const bothDraft = () =>
    makeDraft({
      environments: [
        {
          environment: "staging",
          fingerprint: stagingFp,
          release: 4,
          bundled: false,
          recent: [],
          healthy: true,
        },
        {
          environment: "prod",
          fingerprint: prodFp,
          release: 3,
          bundled: false,
          recent: [],
          healthy: true,
        },
      ],
    });

  const cyberpunkStagingVocab = () =>
    compileArtworkVocabulary({
      ...BUNDLED_ARTWORK_VOCABULARY,
      fingerprint: stagingFp,
      entries: [
        ...BUNDLED_ARTWORK_VOCABULARY.entries,
        { word: "netrunner", facets: ["specific-role"], synonyms: [] },
      ],
    });

  it("opens Studio directly from an actionable priority row while staying in priority view, and omits the button on unresolvable rows", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(makeDraft());
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [
        {
          ...demandRow(),
          origin: "public-generator",
          signalKind: "generated",
          requestedGenre: "pirate",
          matchedGenre: null,
          observationCount: 20,
        },
        {
          ...demandRow(),
          signature: "e".repeat(64),
          origin: "public-generator",
          signalKind: "generated",
          requestedGenre: "pirate",
          matchedGenre: null,
          knownCues: ["human", "elf", "smith"],
          demographicCues: [],
          observationCount: 10,
        },
      ],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    render(ArtworkCuration, {
      props: { service, token: "admin", vocabularyService },
    });

    await fireEvent.click(
      await screen.findByRole("button", { name: "Unmet demand" }),
    );
    const rows = await screen.findAllByTestId("opportunity");
    // Report has two tables (weighted + raw); pick the actionable row first.
    const actionableRow = rows.find((row) =>
      row.textContent?.includes("human, official"),
    )!;
    const unresolvableRow = rows.find((row) =>
      row.textContent?.includes("elf, human, smith"),
    )!;
    expect(
      within(unresolvableRow).queryByRole("button", {
        name: "Open in Studio",
      }),
    ).toBeNull();

    await fireEvent.click(
      within(actionableRow).getByRole("button", { name: "Open in Studio" }),
    );
    const studio = await screen.findByTestId("artwork-studio");
    expect(studio.textContent).toContain("npc · pirate · official");
    expect(screen.getByTestId("artwork-demand-priority")).toBeTruthy();
  });

  it("automatically falls back to healthy staging with a clear note when prod has no release, and opens custom staging cues in Studio", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    const stagingVocab = cyberpunkStagingVocab();
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(stagingOnlyDraft());
    vi.spyOn(vocabularyService, "vocabularyFor").mockImplementation(
      async (_token, fp) =>
        fp === stagingFp ? stagingVocab : getBundledArtworkVocabulary(),
    );
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(
      new Map([[stagingFp, stagingVocab]]),
    );
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [
        {
          ...demandRow(),
          signature: "f".repeat(64),
          vocabularyVersion: stagingFp,
          genre: "cyberpunk",
          knownCues: ["netrunner"],
          demographicCues: ["female"],
          origin: "public-generator",
          signalKind: "generated",
          requestedGenre: "cyberpunk",
          matchedGenre: null,
          observationCount: 15,
        },
      ],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    render(ArtworkCuration, {
      props: { service, token: "admin", vocabularyService },
    });

    const card = (await screen.findAllByTestId("artwork-proposal"))[0];
    expect(card.textContent).toContain("npc · cyberpunk · netrunner");
    expect((await screen.findByRole("status")).textContent).toContain(
      "staging release",
    );

    const releaseGroup = screen.getByRole("group", {
      name: "Vocabulary release",
    });
    expect(
      within(releaseGroup)
        .getByRole("button", { name: "Staging" })
        .getAttribute("aria-pressed"),
    ).toBe("true");

    await fireEvent.click(screen.getByRole("button", { name: "Unmet demand" }));
    await fireEvent.click(
      (await screen.findAllByRole("button", { name: "Open in Studio" }))[0],
    );
    const studio = await screen.findByTestId("artwork-studio");
    expect(studio.textContent).toContain("npc · cyberpunk · netrunner");
    expect(
      (studio.querySelector("textarea") as HTMLTextAreaElement).value,
    ).toContain("female netrunner");
  });

  it("lets the operator switch between Prod and Staging vocabularies on the fly and hides the selector when no staging release exists", async () => {
    const { draft } = setup();
    draft.mockResolvedValue(
      makeDraft({
        environments: [
          {
            environment: "staging",
            fingerprint: null,
            release: null,
            bundled: true,
            recent: [],
            healthy: true,
          },
          {
            environment: "prod",
            fingerprint: prodFp,
            release: 3,
            bundled: false,
            recent: [],
            healthy: true,
          },
        ],
      }),
    );
    await screen.findAllByTestId("artwork-proposal");
    expect(
      screen.queryByRole("group", { name: "Vocabulary release" }),
    ).toBeNull();

    // Re-render with both prod and staging releases present.
    const service2 = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocab2 = new ArtworkVocabularyService(vi.fn(), "https://w.test");
    const stagingVocab = cyberpunkStagingVocab();
    vi.spyOn(vocab2, "draft").mockResolvedValue(bothDraft());
    const forRelease = vi
      .spyOn(vocab2, "vocabularyFor")
      .mockImplementation(async (_token, fp) =>
        fp === stagingFp ? stagingVocab : getBundledArtworkVocabulary(),
      );
    vi.spyOn(vocab2, "vocabulariesFor").mockResolvedValue(
      new Map([[stagingFp, stagingVocab]]),
    );
    vi.spyOn(service2, "demand").mockResolvedValue({
      items: [
        {
          ...demandRow(),
          signature: "f".repeat(64),
          vocabularyVersion: stagingFp,
          genre: "cyberpunk",
          knownCues: ["netrunner"],
          demographicCues: ["female"],
          observationCount: 12,
        },
      ],
      truncated: false,
    });
    vi.spyOn(service2, "reviews").mockResolvedValue({ reviews: {} });
    const { container } = render(ArtworkCuration, {
      props: { service: service2, token: "admin", vocabularyService: vocab2 },
    });

    const scope = within(container);
    await scope.findByText(/No proposals/);
    expect(forRelease).toHaveBeenCalledWith("admin", prodFp);

    const switcher = scope.getByRole("group", { name: "Vocabulary release" });
    await fireEvent.click(
      within(switcher).getByRole("button", { name: "Staging" }),
    );
    await vi.waitFor(() =>
      expect(forRelease).toHaveBeenCalledWith("admin", stagingFp),
    );
    const proposal = (await scope.findAllByTestId("artwork-proposal"))[0];
    expect(proposal.textContent).toContain("npc · cyberpunk · netrunner");
    expect((await scope.findByRole("status")).textContent).toContain(
      "staging vocabulary release",
    );

    await fireEvent.click(
      within(switcher).getByRole("button", { name: "Prod" }),
    );
    expect(await scope.findByText(/No proposals/)).toBeTruthy();
  });

  it("falls back to built-in tags with a note when staging release cannot be read", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(stagingOnlyDraft());
    vi.spyOn(vocabularyService, "vocabularyFor").mockRejectedValue(
      new AdminConsoleError("Snapshot missing."),
    );
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [demandRow()],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    render(ArtworkCuration, {
      props: { service, token: "admin", vocabularyService },
    });
    expect(
      (await screen.findAllByTestId("artwork-proposal")).length,
    ).toBeGreaterThan(0);
    expect((await screen.findByRole("status")).textContent).toContain(
      "built-in tags",
    );
  });

  it("ignores a slow vocabulary switch superseded by a reload", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    const stagingVocab = cyberpunkStagingVocab();
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(bothDraft());
    let resolveStaging!: (
      value: ReturnType<typeof cyberpunkStagingVocab>,
    ) => void;
    let firstStaging = true;
    vi.spyOn(vocabularyService, "vocabularyFor").mockImplementation(
      async (_token, fp) => {
        if (fp === stagingFp && firstStaging) {
          firstStaging = false;
          return new Promise((resolve) => (resolveStaging = resolve));
        }
        return fp === stagingFp ? stagingVocab : getBundledArtworkVocabulary();
      },
    );
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(
      new Map([[stagingFp, stagingVocab]]),
    );
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [
        {
          ...demandRow(),
          signature: "f".repeat(64),
          vocabularyVersion: stagingFp,
          genre: "cyberpunk",
          knownCues: ["netrunner"],
          demographicCues: ["female"],
          observationCount: 12,
        },
      ],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    render(ArtworkCuration, {
      props: { service, token: "admin", vocabularyService },
    });

    await screen.findByText(/No proposals/);
    const switcher = screen.getByRole("group", { name: "Vocabulary release" });
    await fireEvent.click(
      within(switcher).getByRole("button", { name: "Staging" }),
    );
    // Reload before staging finishes; draft now reports prod-only or returns immediately.
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(
      makeDraft({
        environments: [
          {
            environment: "staging",
            fingerprint: null,
            release: null,
            bundled: true,
            recent: [],
            healthy: true,
          },
          {
            environment: "prod",
            fingerprint: prodFp,
            release: 3,
            bundled: false,
            recent: [],
            healthy: true,
          },
        ],
      }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await vi.waitFor(() =>
      expect(
        screen.queryByRole("group", { name: "Vocabulary release" }),
      ).toBeNull(),
    );
    // Now resolve the slow staging response; it must not overwrite the reloaded prod view.
    resolveStaging(stagingVocab);
    await tick();
    expect(screen.queryAllByTestId("artwork-proposal")).toHaveLength(0);
    expect(screen.getByText(/No proposals/)).toBeTruthy();
  });

  it("does not leave vocabulary buttons disabled when reload interrupts a switch", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    const stagingVocab = cyberpunkStagingVocab();
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(bothDraft());
    let resolveStaging!: (
      value: ReturnType<typeof cyberpunkStagingVocab>,
    ) => void;
    let first = true;
    vi.spyOn(vocabularyService, "vocabularyFor").mockImplementation(
      async (_token, fp) => {
        if (fp === stagingFp && first) {
          first = false;
          return new Promise((resolve) => (resolveStaging = resolve));
        }
        return fp === stagingFp ? stagingVocab : getBundledArtworkVocabulary();
      },
    );
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    render(ArtworkCuration, {
      props: { service, token: "admin", vocabularyService },
    });

    await screen.findByText(/No proposals/);
    const switcher = screen.getByRole("group", { name: "Vocabulary release" });
    await fireEvent.click(
      within(switcher).getByRole("button", { name: "Staging" }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    resolveStaging(stagingVocab);
    await vi.waitFor(() =>
      expect(
        (
          within(switcher).getByRole("button", {
            name: "Prod",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
  });

  it("drops a superseded in-flight rebuild so stale snapshot data never overwrites the latest report", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    const stagingVocab = cyberpunkStagingVocab();
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(bothDraft());
    vi.spyOn(vocabularyService, "vocabularyFor").mockImplementation(
      async (_token, fp) =>
        fp === stagingFp ? stagingVocab : getBundledArtworkVocabulary(),
    );
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(
      new Map([[stagingFp, stagingVocab]]),
    );
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [
        {
          ...demandRow(),
          signature: "f".repeat(64),
          vocabularyVersion: stagingFp,
          genre: "cyberpunk",
          knownCues: ["netrunner"],
          demographicCues: ["female"],
          observationCount: 12,
        },
      ],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });

    const originalDigest = globalThis.crypto.subtle.digest.bind(
      globalThis.crypto.subtle,
    );
    let digestCalls = 0;
    let releaseSecondDigest!: (value: ArrayBuffer) => void;
    const digestSpy = vi
      .spyOn(globalThis.crypto.subtle, "digest")
      .mockImplementation(async (algorithm, data) => {
        digestCalls += 1;
        if (digestCalls === 2) {
          return new Promise<ArrayBuffer>(
            (resolve) => (releaseSecondDigest = resolve),
          );
        }
        return originalDigest(algorithm, data);
      });

    try {
      render(ArtworkCuration, {
        props: { service, token: "admin", vocabularyService },
      });

      await screen.findByText(/No proposals/);
      const switcher = screen.getByRole("group", {
        name: "Vocabulary release",
      });
      // Starts a Staging switch whose rebuild() pauses inside readyArtworkCatalogue().
      await fireEvent.click(
        within(switcher).getByRole("button", { name: "Staging" }),
      );
      await vi.waitFor(() => expect(digestCalls).toBe(2));

      // Before the Staging rebuild resolves, Reload returns a prod-only draft and finishes fast.
      vi.spyOn(vocabularyService, "draft").mockResolvedValue(
        makeDraft({
          environments: [
            {
              environment: "staging",
              fingerprint: null,
              release: null,
              bundled: true,
              recent: [],
              healthy: true,
            },
            {
              environment: "prod",
              fingerprint: prodFp,
              release: 3,
              bundled: false,
              recent: [],
              healthy: true,
            },
          ],
        }),
      );
      await fireEvent.click(screen.getByRole("button", { name: "Reload" }));
      await vi.waitFor(() =>
        expect(
          screen.queryByRole("group", { name: "Vocabulary release" }),
        ).toBeNull(),
      );

      // Resolving the superseded Staging rebuild must NOT overwrite the reloaded Prod report.
      releaseSecondDigest(new Uint8Array(32).buffer);
      await tick();
      expect(screen.queryAllByTestId("artwork-proposal")).toHaveLength(0);
      expect(screen.getByText(/No proposals/)).toBeTruthy();
    } finally {
      digestSpy.mockRestore();
    }
  });
});

describe("artwork curation: demand transparency and matcher filtering", () => {
  function setupDemand(payload: {
    items: unknown[];
    truncated: boolean;
    unmetTruncated?: boolean;
    totals?: {
      generated: number;
      encountered: number;
      unknown: number;
      attributed: number;
      delivered?: number;
    };
  }) {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(makeDraft());
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    vi.spyOn(service, "demand").mockResolvedValue(payload);
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    render(ArtworkCuration, {
      props: { service, token: "admin", vocabularyService },
    });
  }

  it("distinguishes exact-row truncation from unmet-row truncation and excludes notices from role='status'", async () => {
    setupDemand({
      items: [demandRow()],
      truncated: true,
      unmetTruncated: false,
    });
    await screen.findAllByTestId("artwork-proposal");
    const notice = screen.getByTestId("demand-truncation-notice");
    expect(notice.textContent).toContain("All unmet demand rows are included");
    expect(notice.textContent).toContain("exact-match rows were truncated");
    expect(notice.getAttribute("role")).toBeNull();
    expect(screen.queryAllByRole("status")).toHaveLength(0);

    await fireEvent.click(screen.getByRole("button", { name: "Unmet demand" }));
    const priorityNotice = await screen.findByTestId(
      "demand-truncation-notice",
    );
    expect(priorityNotice.textContent).toContain(
      "All unmet demand rows are ranked",
    );
    expect(priorityNotice.textContent).toContain(
      "totals below cover every row",
    );
  });

  it("surfaces unmet-row truncation when unmet rows themselves exceed 5,000", async () => {
    setupDemand({
      items: [demandRow()],
      truncated: true,
      unmetTruncated: true,
    });
    await screen.findAllByTestId("artwork-proposal");
    const notice = screen.getByTestId("demand-truncation-notice");
    expect(notice.textContent).toContain("Unmet demand rows exceed 5,000");
    expect(notice.textContent).toContain("5,000 most observed unmet demand");

    await fireEvent.click(screen.getByRole("button", { name: "Unmet demand" }));
    const priorityNotice = await screen.findByTestId(
      "demand-truncation-notice",
    );
    expect(priorityNotice.textContent).toContain(
      "Unmet demand rows exceed 5,000",
    );
    expect(priorityNotice.textContent).toContain(
      "totals below cover every row",
    );
  });

  it("shows a generic truncation notice when an older Worker omits unmetTruncated", async () => {
    setupDemand({
      items: [demandRow()],
      truncated: true,
    });
    await screen.findAllByTestId("artwork-proposal");
    const notice = screen.getByTestId("demand-truncation-notice");
    expect(notice.textContent).toContain(
      "Only the 5,000 most observed demand rows are included.",
    );
    expect(notice.textContent).not.toContain("All unmet demand rows");

    await fireEvent.click(screen.getByRole("button", { name: "Unmet demand" }));
    const priorityNotice = await screen.findByTestId(
      "demand-truncation-notice",
    );
    expect(priorityNotice.textContent).toContain(
      "Only the 5,000 most observed demand rows are ranked",
    );
    expect(priorityNotice.textContent).not.toContain("All unmet demand rows");
  });

  it("explains stale-matcher and legacy exclusions on Proposals and zero-proposals state when all unmet demand is from older matchers", async () => {
    const olderRow = {
      ...demandRow(),
      signature: "b".repeat(64),
      matcherVersion: ARTWORK_MATCHER_VERSION - 1,
      origin: "public-generator",
      signalKind: "generated",
      requestedGenre: "pirate",
      matchedGenre: null,
      observationCount: 12,
    };
    const legacyRow = {
      ...demandRow(),
      signature: "c".repeat(64),
      catalogueVersion: null,
      matcherVersion: null,
      resolutionStatus: "legacy",
      outcome: "unclassified",
      gap: null,
      candidateQuality: null,
      selectionSource: null,
      displayStatus: null,
      observationCount: 9,
    };
    setupDemand({
      items: [olderRow, legacyRow],
      truncated: false,
      unmetTruncated: false,
    });

    const emptyNotice = await screen.findByTestId(
      "proposals-empty-stale-matcher",
    );
    expect(emptyNotice.textContent).toContain(
      `no unmet demand from matcher v${ARTWORK_MATCHER_VERSION}`,
    );
    expect(emptyNotice.textContent).toContain("1 rows / 12 observations");
    expect(emptyNotice.textContent).toContain("Unmet demand");

    const matcherNotice = screen.getByTestId("proposals-matcher-notice");
    expect(matcherNotice.textContent).toContain(
      `1 rows (12 observations) from older matcher versions (v${ARTWORK_MATCHER_VERSION - 1})`,
    );
    expect(matcherNotice.textContent).toContain(
      "1 legacy unclassified rows (9 observations)",
    );
    expect(matcherNotice.getAttribute("role")).toBeNull();
  });

  it("notes cross-version evaluation on Unmet demand and filters by Matcher version without changing totals", async () => {
    const currentRow = {
      ...demandRow(),
      signature: "a".repeat(64),
      matcherVersion: ARTWORK_MATCHER_VERSION,
      origin: "public-generator",
      signalKind: "generated",
      requestedGenre: "pirate",
      matchedGenre: null,
      observationCount: 20,
    };
    const olderRow = {
      ...demandRow(),
      signature: "b".repeat(64),
      knownCues: ["human", "merchant"],
      matcherVersion: ARTWORK_MATCHER_VERSION - 1,
      origin: "adventure",
      signalKind: "encountered",
      requestedGenre: "pirate",
      matchedGenre: null,
      observationCount: 5,
    };
    setupDemand({
      items: [currentRow, olderRow],
      truncated: false,
      unmetTruncated: false,
      totals: {
        generated: 20,
        encountered: 5,
        unknown: 0,
        attributed: 25,
        delivered: 3,
      },
    });

    await fireEvent.click(
      await screen.findByRole("button", { name: "Unmet demand" }),
    );
    const notice = await screen.findByTestId("priority-matcher-notice");
    expect(notice.textContent).toContain(
      `1 rows (20 observations) on v${ARTWORK_MATCHER_VERSION}`,
    );
    expect(notice.textContent).toContain(
      `1 rows (5 observations) on older versions (v${ARTWORK_MATCHER_VERSION - 1})`,
    );
    expect(notice.textContent).toContain(
      "Proposals excludes older matcher versions",
    );

    const select = screen.getByLabelText(
      "Matcher version",
    ) as HTMLSelectElement;
    expect(select.value).toBe("");
    expect(
      [...select.options].map((option) => option.textContent?.trim()),
    ).toEqual([
      "All versions",
      `v${ARTWORK_MATCHER_VERSION} (current)`,
      `v${ARTWORK_MATCHER_VERSION - 1}`,
    ]);
    const summaryText = () =>
      screen.getByTestId("priority-summary").textContent!.replace(/\s+/g, " ");
    expect(summaryText()).toContain("20 generated · 5 encountered");

    await fireEvent.change(select, {
      target: { value: String(ARTWORK_MATCHER_VERSION) },
    });
    expect(summaryText()).toContain("20 generated · 0 encountered");
    expect(
      screen.getByTestId("demand-totals").textContent!.replace(/\s+/g, " "),
    ).toContain("20 generated and 5 encountered");

    await fireEvent.change(select, {
      target: { value: String(ARTWORK_MATCHER_VERSION - 1) },
    });
    expect(summaryText()).toContain("0 generated · 5 encountered");
  });

  it("uses vocabulary.catalogue and release fingerprint for #5924 full-catalogue releases", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    const guard = structuredClone(
      parseCatalogue(seedArtwork).find((a) => a.id === "npc-fantasy-guard-01")!,
    );
    const { document } = await buildArtworkRelease({
      bundled: BUNDLED_ARTWORK_VOCABULARY,
      words: [
        {
          word: "netrunner",
          facets: ["specific-role"],
          synonyms: [],
          status: "active",
          origin: "admin",
          seq: 1,
        },
      ],
      tags: [],
      seed: seedArtwork,
      catalogue: [guard],
      release: 4,
    });
    const fullVocab = compileArtworkVocabulary(document);
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(
      makeDraft({
        seedImported: true,
        environments: [
          {
            environment: "staging",
            fingerprint: null,
            release: null,
            bundled: true,
            recent: [],
            healthy: true,
          },
          {
            environment: "prod",
            fingerprint: fullVocab.fingerprint,
            release: 4,
            bundled: false,
            recent: [],
            healthy: true,
          },
        ],
      }),
    );
    const forRelease = vi
      .spyOn(vocabularyService, "vocabularyFor")
      .mockResolvedValue(fullVocab);
    const vocabulariesFor = vi
      .spyOn(vocabularyService, "vocabulariesFor")
      .mockResolvedValue(new Map([[fullVocab.fingerprint, fullVocab]]));
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [
        {
          ...demandRow(),
          signature: "e".repeat(64),
          vocabularyVersion: fullVocab.fingerprint,
          catalogueVersion: fullVocab.fingerprint,
          genre: "cyberpunk",
          knownCues: ["netrunner"],
          demographicCues: ["female"],
          observationCount: 15,
        },
      ],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });

    render(ArtworkCuration, {
      props: { service, token: "admin", vocabularyService },
    });

    const card = (await screen.findAllByTestId("artwork-proposal"))[0];
    expect(card.textContent).toContain("npc · cyberpunk · netrunner");
    expect(forRelease).toHaveBeenCalledWith("admin", fullVocab.fingerprint);
    expect(vocabulariesFor).toHaveBeenCalledWith("admin", [
      fullVocab.fingerprint,
    ]);
  });
});

describe("artwork curation: one-click publish to prod", () => {
  const aheadDraft = (overrides: Partial<ReturnType<typeof makeDraft>> = {}) =>
    makeDraft({
      draftRevision: 4,
      fingerprint: "d".repeat(64),
      environments: [
        {
          environment: "staging",
          fingerprint: "s".repeat(64),
          release: 2,
          bundled: false,
          recent: [],
          healthy: true,
        },
        {
          environment: "prod",
          fingerprint: "p".repeat(64),
          release: 1,
          bundled: false,
          recent: [],
          healthy: true,
        },
      ],
      ...overrides,
    });

  const upToDateDraft = () =>
    makeDraft({
      draftRevision: 4,
      fingerprint: "d".repeat(64),
      environments: [
        {
          environment: "staging",
          fingerprint: "d".repeat(64),
          release: 3,
          bundled: false,
          recent: [],
          healthy: true,
        },
        {
          environment: "prod",
          fingerprint: "d".repeat(64),
          release: 3,
          bundled: false,
          recent: [],
          healthy: true,
        },
      ],
    });

  it("shows the banner when draft is ahead of production across tabs and hides it when production is up to date", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    const draftSpy = vi
      .spyOn(vocabularyService, "draft")
      .mockResolvedValue(aheadDraft());
    vi.spyOn(vocabularyService, "vocabularyFor").mockResolvedValue(
      getBundledArtworkVocabulary(),
    );
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [demandRow()],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    vi.spyOn(service, "candidates").mockResolvedValue({
      items: [],
      threshold: { minDays: 1, minRuns: 1 },
      truncated: false,
    });

    render(ArtworkCuration, {
      props: {
        service,
        token: "admin",
        vocabularyService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
      },
    });

    const banner = await screen.findByTestId("artwork-publish-banner");
    expect(banner.textContent).toContain("revision 4");
    expect(banner.textContent).toContain("Production is on release 1");
    expect(
      within(banner).getByRole("button", { name: "Publish to Prod" }),
    ).toBeTruthy();

    // Remains visible across Unmet demand, Candidate words, and Vocabulary tabs.
    await fireEvent.click(screen.getByRole("button", { name: "Unmet demand" }));
    expect(screen.getByTestId("artwork-publish-banner")).toBeTruthy();
    await fireEvent.click(
      screen.getByRole("button", { name: "Candidate words" }),
    );
    expect(screen.getByTestId("artwork-publish-banner")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Vocabulary" }));
    expect(screen.getByTestId("artwork-publish-banner")).toBeTruthy();

    // Hides when production matches the draft.
    draftSpy.mockResolvedValue(upToDateDraft());
    await fireEvent.click(
      await screen.findByRole("button", { name: "Reload draft" }),
    );
    await vi.waitFor(() => {
      expect(screen.queryByTestId("artwork-publish-banner")).toBeNull();
    });

    // Also stays hidden on an untouched draft with no production release yet.
    draftSpy.mockResolvedValue(makeDraft({ draftRevision: 0 }));
    await fireEvent.click(
      await screen.findByRole("button", { name: "Reload draft" }),
    );
    await tick();
    expect(screen.queryByTestId("artwork-publish-banner")).toBeNull();
  });

  it("publishes staging then production with progress labels, refreshes state, and hides the banner", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    const initialDraft = aheadDraft();
    const publishedDraft = upToDateDraft();
    const draftSpy = vi
      .spyOn(vocabularyService, "draft")
      .mockResolvedValueOnce(initialDraft)
      .mockResolvedValue(publishedDraft);
    const forRelease = vi
      .spyOn(vocabularyService, "vocabularyFor")
      .mockResolvedValue(getBundledArtworkVocabulary());
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [demandRow()],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });

    let resolveStaging!: (value: {
      environment: "staging";
      release: number;
      fingerprint: string;
    }) => void;
    let resolveProd!: (value: {
      environment: "prod";
      release: number;
      fingerprint: string;
    }) => void;

    const publishSpy = vi
      .spyOn(vocabularyService, "publish")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveStaging = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveProd = resolve;
          }),
      );

    render(ArtworkCuration, {
      props: {
        service,
        token: "admin",
        vocabularyService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
      },
    });

    const banner = await screen.findByTestId("artwork-publish-banner");
    const button = within(banner).getByRole("button", {
      name: "Publish to Prod",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);

    await fireEvent.click(button);

    // Progress label during staging publish, button disabled.
    const stagingBtn = within(banner).getByRole("button", {
      name: "Publishing to staging…",
    }) as HTMLButtonElement;
    expect(stagingBtn.disabled).toBe(true);
    expect(publishSpy).toHaveBeenCalledTimes(1);
    expect(publishSpy).toHaveBeenNthCalledWith(1, "admin", {
      environment: "staging",
      source: "draft",
      expectedPointer: "s".repeat(64),
      expectedDraftRevision: 4,
      reviewer: "Mira",
    });

    resolveStaging({
      environment: "staging",
      release: 3,
      fingerprint: "d".repeat(64),
    });

    // Progress label advances to production publish.
    await vi.waitFor(() => {
      const prodBtn = within(banner).getByRole("button", {
        name: "Publishing to production…",
      }) as HTMLButtonElement;
      expect(prodBtn.disabled).toBe(true);
    });
    expect(publishSpy).toHaveBeenCalledTimes(2);
    expect(publishSpy).toHaveBeenNthCalledWith(2, "admin", {
      environment: "prod",
      source: 3,
      expectedPointer: "p".repeat(64),
      reviewer: "Mira",
    });

    resolveProd({
      environment: "prod",
      release: 3,
      fingerprint: "d".repeat(64),
    });

    await vi.waitFor(() => {
      expect(screen.queryByTestId("artwork-publish-banner")).toBeNull();
    });
    expect(draftSpy).toHaveBeenCalledTimes(2);
    expect(forRelease).toHaveBeenLastCalledWith("admin", "d".repeat(64));
  });

  it("disables Publish to Prod with guidance when reviewer name is missing and unlocks once entered", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(aheadDraft());
    vi.spyOn(vocabularyService, "vocabularyFor").mockResolvedValue(
      getBundledArtworkVocabulary(),
    );
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [demandRow()],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    const publishSpy = vi.spyOn(vocabularyService, "publish");

    const storage = memoryStorage();
    render(ArtworkCuration, {
      props: { service, token: "admin", vocabularyService, storage },
    });

    const banner = await screen.findByTestId("artwork-publish-banner");
    expect(banner.textContent).toContain(
      "Enter your reviewer name to publish.",
    );
    const button = within(banner).getByRole("button", {
      name: "Publish to Prod",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(publishSpy).not.toHaveBeenCalled();

    // Reviewer input is accessible right from the current tab.
    const nameInput = screen.getByLabelText("Your name") as HTMLInputElement;
    await fireEvent.input(nameInput, { target: { value: "Mira" } });
    await fireEvent.change(nameInput);
    expect(button.disabled).toBe(false);
    expect(storage.store.get("codex-admin-reviewer-name")).toBe("Mira");
  });

  it("does not call production publish and surfaces an alert when staging publish fails", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(aheadDraft());
    vi.spyOn(vocabularyService, "vocabularyFor").mockResolvedValue(
      getBundledArtworkVocabulary(),
    );
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [demandRow()],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    const publishSpy = vi
      .spyOn(vocabularyService, "publish")
      .mockRejectedValue(
        new AdminConsoleError(
          "Someone else changed this. Reload the draft and try again.",
          409,
        ),
      );

    render(ArtworkCuration, {
      props: {
        service,
        token: "admin",
        vocabularyService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
      },
    });

    const banner = await screen.findByTestId("artwork-publish-banner");
    await fireEvent.click(
      within(banner).getByRole("button", { name: "Publish to Prod" }),
    );

    const alert = await within(banner).findByRole("alert");
    expect(alert.textContent).toContain("Someone else changed this.");
    expect(publishSpy).toHaveBeenCalledTimes(1);
    expect(publishSpy).toHaveBeenCalledWith(
      "admin",
      expect.objectContaining({ environment: "staging" }),
    );
    expect(
      (
        within(banner).getByRole("button", {
          name: "Publish to Prod",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it("surfaces production publish errors and uses the updated staging pointer on retry", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    const draftSpy = vi
      .spyOn(vocabularyService, "draft")
      .mockResolvedValueOnce(aheadDraft())
      .mockResolvedValue(upToDateDraft());
    vi.spyOn(vocabularyService, "vocabularyFor").mockResolvedValue(
      getBundledArtworkVocabulary(),
    );
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [demandRow()],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });

    const publishSpy = vi
      .spyOn(vocabularyService, "publish")
      .mockResolvedValueOnce({
        environment: "staging",
        release: 3,
        fingerprint: "d".repeat(64),
      })
      .mockRejectedValueOnce(
        new AdminConsoleError("Production pointer busy", 409),
      )
      .mockResolvedValueOnce({
        environment: "staging",
        release: 3,
        fingerprint: "d".repeat(64),
        unchanged: true,
      })
      .mockResolvedValueOnce({
        environment: "prod",
        release: 3,
        fingerprint: "d".repeat(64),
      });

    render(ArtworkCuration, {
      props: {
        service,
        token: "admin",
        vocabularyService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
      },
    });

    const banner = await screen.findByTestId("artwork-publish-banner");
    await fireEvent.click(
      within(banner).getByRole("button", { name: "Publish to Prod" }),
    );

    const alert = await within(banner).findByRole("alert");
    expect(alert.textContent).toContain("Production pointer busy");
    expect(publishSpy).toHaveBeenCalledTimes(2);

    // Retry sends the updated staging pointer so staging does not 409.
    await fireEvent.click(
      within(banner).getByRole("button", { name: "Publish to Prod" }),
    );

    await vi.waitFor(() => {
      expect(screen.queryByTestId("artwork-publish-banner")).toBeNull();
    });
    expect(publishSpy).toHaveBeenNthCalledWith(3, "admin", {
      environment: "staging",
      source: "draft",
      expectedPointer: "d".repeat(64),
      expectedDraftRevision: 4,
      reviewer: "Mira",
    });
    expect(publishSpy).toHaveBeenNthCalledWith(4, "admin", {
      environment: "prod",
      source: 3,
      expectedPointer: "p".repeat(64),
      reviewer: "Mira",
    });
    expect(draftSpy).toHaveBeenCalledTimes(2);
  });

  it("disables Publish to Prod with validation guidance when the draft has errors", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(
      aheadDraft({
        valid: false,
        issues: [
          {
            code: "synonym-is-word",
            message: 'Synonym "forest" is also a word',
            target: "forest",
            severity: "error",
          },
        ],
      }),
    );
    vi.spyOn(vocabularyService, "vocabularyFor").mockResolvedValue(
      getBundledArtworkVocabulary(),
    );
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [demandRow()],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });

    render(ArtworkCuration, {
      props: {
        service,
        token: "admin",
        vocabularyService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
      },
    });

    const banner = await screen.findByTestId("artwork-publish-banner");
    expect(banner.textContent).toContain("Fix draft validation errors");
    expect(banner.textContent).toContain('Synonym "forest" is also a word');
    expect(
      (
        within(banner).getByRole("button", {
          name: "Publish to Prod",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("refreshes the Vocabulary tab release view when publishing from the top banner", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    const initialDraft = aheadDraft();
    const publishedDraft = upToDateDraft();
    vi.spyOn(vocabularyService, "draft")
      .mockResolvedValueOnce(initialDraft)
      .mockResolvedValueOnce(initialDraft)
      .mockResolvedValue(publishedDraft);
    vi.spyOn(vocabularyService, "vocabularyFor").mockResolvedValue(
      getBundledArtworkVocabulary(),
    );
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [demandRow()],
      truncated: false,
    });
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    vi.spyOn(vocabularyService, "publish")
      .mockResolvedValueOnce({
        environment: "staging",
        release: 3,
        fingerprint: "d".repeat(64),
      })
      .mockResolvedValueOnce({
        environment: "prod",
        release: 3,
        fingerprint: "d".repeat(64),
      });

    render(ArtworkCuration, {
      props: {
        service,
        token: "admin",
        vocabularyService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
      },
    });

    await fireEvent.click(
      await screen.findByRole("button", { name: "Vocabulary" }),
    );
    await fireEvent.click(
      await screen.findByRole("button", { name: "Release" }),
    );
    expect(
      (await screen.findByTestId("environment-prod")).textContent,
    ).toContain("Release 1");

    const banner = screen.getByTestId("artwork-publish-banner");
    await fireEvent.click(
      within(banner).getByRole("button", { name: "Publish to Prod" }),
    );

    await vi.waitFor(() => {
      expect(screen.queryByTestId("artwork-publish-banner")).toBeNull();
      expect(screen.getByTestId("environment-prod").textContent).toContain(
        "Release 3",
      );
    });
  });
});

describe("artwork curation: identity-aware backlog & demand priority (#5961)", () => {
  it("surfaces requested identity proposals, origin/thresholds, suppressed aggregate counts, and Open-in-Studio without leaking suppressed values", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(makeDraft());
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [
        {
          ...demandRow(),
          genre: "cyberpunk",
          requestedGenre: "cyberpunk",
          origin: "public-generator",
          signalKind: "generated",
          knownCues: ["human", "official"],
          demographicCues: ["adult", "female"],
          observationCount: 10,
        },
      ],
      truncated: false,
      identityDemand: {
        protocolVersion: 1,
        countUnit: "facet-observations",
        coverageCountUnit: "observations",
        thresholds: { minObservations: 5, minDays: 2 },
        retentionDays: 180,
        coverage: {
          explicit: 7,
          unspecified: 3,
          ambiguous: 1,
          contradictory: 0,
          historicalUnknown: 4,
        },
        items: [
          {
            requestedGenre: "cyberpunk",
            roleCue: "official",
            facet: "nationality",
            value: "filipino",
            outcomeBucket: "missing",
            observationCount: 7,
            distinctDays: 3,
          },
        ],
        coarseItems: [
          {
            facet: "complexion",
            value: "medium-brown",
            observationCount: 6,
            distinctDays: 2,
          },
        ],
        statusSummary: [
          {
            facet: "nationality",
            resolution: "ambiguous",
            observationCount: 5,
            distinctDays: 2,
          },
        ],
        suppressed: { cells: 3, observations: 8 },
        truncated: false,
      },
    });

    render(ArtworkCuration, {
      props: {
        service,
        token: "admin",
        vocabularyService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
      },
    });

    const proposals = await screen.findAllByTestId("artwork-proposal");
    const requestedCard = proposals.find((card) =>
      card.textContent?.includes("Requested identity variant"),
    );
    const representativeCard = proposals.find((card) =>
      card.textContent?.includes("Representative diversity"),
    );
    expect(requestedCard).toBeDefined();
    expect(representativeCard).toBeDefined();
    expect(requestedCard!.textContent).toContain("7 facet-observations");
    expect(requestedCard!.textContent).toContain("3+ days");
    expect(requestedCard!.textContent).toContain("origin: public-generator");
    expect(requestedCard!.textContent).toContain("nationality: filipino");
    expect(representativeCard!.textContent).toContain(
      "Nationality & cultural heritage remain unknown (never invented)",
    );

    // Switch to Unmet demand tab to inspect ArtworkIdentityDemandPanel
    await fireEvent.click(
      await screen.findByRole("button", { name: "Unmet demand" }),
    );
    const panel = await screen.findByTestId("identity-demand-panel");
    expect(panel.textContent).toContain("7 explicit");
    expect(panel.textContent).toContain("3 unspecified");
    expect(panel.textContent).toContain("4 historical-unknown");
    expect(panel.textContent).toContain("Origin: public-generator only");
    expect(panel.textContent).toContain(
      ">= 5 observations across >= 2 UTC days",
    );
    expect(panel.textContent!.replace(/\s+/g, " ")).toContain(
      "3 cells (8 facet-observations",
    );
    expect(panel.textContent).toContain("complexion: medium-brown");
    expect(panel.textContent).toContain("nationality (ambiguous): 5");

    const gapRow = await screen.findByTestId("identity-gap-row");
    expect(gapRow.textContent).toContain("cyberpunk · official");
    expect(gapRow.textContent).toContain("nationality: filipino");

    // Open in Studio from the identity gap row
    await fireEvent.click(
      within(gapRow).getByRole("button", { name: /Open in Studio/ }),
    );
    expect(await screen.findByTestId("artwork-studio")).toBeTruthy();

    // Filtering Origin to Adventure hides public-generator identity gaps and explains why
    const originSelect = screen.getByLabelText("Origin");
    await fireEvent.change(originSelect, { target: { value: "adventure" } });
    expect(
      (await screen.findByTestId("identity-adventure-notice")).textContent,
    ).toContain("Adventure and in-app generators never emit cultural identity");
    expect(screen.queryByTestId("identity-gap-row")).toBeNull();
  });

  it("displays a clear notice when identityDemand is malformed without breaking v4 priority", async () => {
    const service = new ArtworkCurationService(vi.fn(), "https://w.test");
    const vocabularyService = new ArtworkVocabularyService(
      vi.fn(),
      "https://w.test",
    );
    vi.spyOn(vocabularyService, "draft").mockResolvedValue(makeDraft());
    vi.spyOn(vocabularyService, "vocabulariesFor").mockResolvedValue(new Map());
    vi.spyOn(service, "reviews").mockResolvedValue({ reviews: {} });
    vi.spyOn(service, "demand").mockResolvedValue({
      items: [
        {
          ...demandRow(),
          origin: "public-generator",
          signalKind: "generated",
          requestedGenre: "pirate",
        },
      ],
      truncated: false,
      identityDemand: { protocolVersion: 99 } as never,
    });

    render(ArtworkCuration, {
      props: {
        service,
        token: "admin",
        vocabularyService,
        storage: memoryStorage({ "codex-admin-reviewer-name": "Mira" }),
      },
    });

    await fireEvent.click(
      await screen.findByRole("button", { name: "Unmet demand" }),
    );
    expect(
      (await screen.findByTestId("identity-demand-rejected")).textContent,
    ).toContain("failed validation and was ignored safely");
    expect(await screen.findAllByTestId("opportunity")).toHaveLength(2);
  });
});
