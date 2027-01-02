/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Entity } from "schema";
import DetailImageGallery from "./DetailImageGallery.svelte";
import { vault } from "#lib/stores/vault.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    activeVaultId: "vault-1",
    isGuest: false,
    defaultVisibility: "visible",
    resolveImageUrl: vi.fn(async (path: string) => `blob:${path}`),
    releaseImageUrl: vi.fn(),
    resolveThumbnailUrl: vi.fn(async (path: string) => `blob:${path}`),
    releaseThumbnailUrl: vi.fn(),
    saveImageToVault: vi.fn(async (_blob: Blob, _entityId: string) => ({
      image: "images/uploaded_gallery.webp",
      thumbnail: "images/uploaded_gallery_thumb.webp",
      sha256: "f".repeat(64),
      mimeType: "image/webp" as const,
      width: 1024,
      height: 768,
    })),
    updateEntity: vi.fn().mockResolvedValue(true),
    getActiveVaultHandle: vi.fn(async () => ({ name: "vault-1" })),
  },
}));

// jsdom never loads images, so the real reader would not settle.
vi.mock("#lib/utils/image-processing.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getImageDimensions: vi.fn(async () => ({ width: 1024, height: 768 })),
}));

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: { activeTheme: { id: "fantasy" } },
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    openLightbox: vi.fn(),
  },
}));

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: {
    notify: vi.fn(),
  },
}));

vi.mock("#lib/stores/debug.svelte.js", () => ({
  debugStore: {
    log: vi.fn(),
    error: vi.fn(),
  },
}));

function makeTavernEntity(overrides: Partial<Entity> = {}): Entity {
  return {
    id: "crooked-copper",
    type: "place",
    title: "The Crooked Copper",
    labels: [],
    aliases: [],
    connections: [],
    content: "A warm dockside tavern.",
    status: "active",
    ...overrides,
  };
}

const multiImageTavern = (): Entity =>
  makeTavernEntity({
    image: "images/tavern_ext.webp",
    thumbnail: "images/tavern_ext_thumb.webp",
    imageFocus: "center",
    images: [
      {
        id: "img_ext",
        image: "images/tavern_ext.webp",
        thumbnail: "images/tavern_ext_thumb.webp",
        role: "exterior",
        label: "Tavern Exterior",
        caption: "Rain-slicked frontage at dusk",
        alt: "Timber tavern with a copper sign",
        visibility: "visible",
        width: 1600,
        height: 1000,
        mimeType: "image/webp",
        sha256: "1".repeat(64),
        provenance: {
          kind: "commissioned",
          creator: "A. Artist",
          sourceLabel: "Commissioned Sketchbook",
          sourceUrl: "https://example.com/art",
          license: "All rights reserved",
          attribution: "Art by A. Artist",
          seed: "gm-seed-42",
          sourceSha256: "2".repeat(64),
          internalNotes: "GM secret note: cellar trapdoor under barrel",
        },
        createdAt: 1000,
        updatedAt: 1000,
      },
      {
        id: "img_ground",
        image: "images/floor_ground.webp",
        thumbnail: "images/floor_ground_thumb.webp",
        role: "floorplan",
        label: "Ground Floor",
        caption: "Taproom and kitchen",
        visibility: "visible",
        provenance: {
          kind: "external",
          sourceLabel: "Watabou One Page Dungeon",
        },
        createdAt: 2000,
        updatedAt: 2000,
      },
      {
        id: "img_cellar",
        image: "images/floor_cellar.webp",
        thumbnail: "images/floor_cellar_thumb.webp",
        role: "floorplan",
        label: "Smuggler Cellar",
        visibility: "hidden",
        provenance: {
          kind: "external",
          sourceLabel: "GM Private Map",
          internalNotes: "Hidden tunnel to docks",
        },
        createdAt: 3000,
        updatedAt: 3000,
      },
    ],
  });

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
  (vault as any).isGuest = false;
  (vault as any).defaultVisibility = "visible";
});

describe("DetailImageGallery", () => {
  it("stays collapsed without clutter on empty and legacy single-image entities until expanded", async () => {
    const emptyView = render(DetailImageGallery, {
      entity: makeTavernEntity(),
    });
    expect(emptyView.queryByTestId("gallery-list")).toBeNull();
    const expandEmpty = emptyView.getByTestId("gallery-expand-button");
    expect(expandEmpty.textContent).toContain("Add gallery image");

    await fireEvent.click(expandEmpty);
    expect(emptyView.getByTestId("gallery-empty-state")).toBeTruthy();

    cleanup();

    const legacyEntity = makeTavernEntity({
      image: "images/legacy_tavern.webp",
      thumbnail: "images/legacy_tavern_thumb.webp",
    });
    const legacyView = render(DetailImageGallery, { entity: legacyEntity });
    expect(legacyView.queryByTestId("gallery-list")).toBeNull();
    const expandLegacy = legacyView.getByTestId("gallery-expand-button");
    expect(expandLegacy.textContent).toContain("Image gallery (1)");

    await fireEvent.click(expandLegacy);
    expect(legacyView.getByTestId("gallery-card-legacy-primary")).toBeTruthy();
    expect(
      legacyView.getByTestId("gallery-primary-badge-legacy-primary"),
    ).toBeTruthy();
  });

  it("renders multi-image tavern (exterior + 2 floorplans) with badges, provenance, and lightbox", async () => {
    const entity = multiImageTavern();
    const view = render(DetailImageGallery, { entity });

    expect(view.getByText("Images (3)")).toBeTruthy();
    expect(view.getByTestId("gallery-card-img_ext")).toBeTruthy();
    expect(view.getByTestId("gallery-card-img_ground")).toBeTruthy();
    expect(view.getByTestId("gallery-card-img_cellar")).toBeTruthy();

    expect(
      view.getByTestId("gallery-role-badge-img_ext").textContent,
    ).toContain("Exterior");
    expect(
      view.getByTestId("gallery-role-badge-img_ground").textContent,
    ).toContain("Floorplan");
    expect(view.getByTestId("gallery-primary-badge-img_ext")).toBeTruthy();
    expect(view.getByTestId("gallery-hidden-badge-img_cellar")).toBeTruthy();
    expect(view.getByText("Rain-slicked frontage at dusk")).toBeTruthy();
    expect(view.getByText("Timber tavern with a copper sign")).toBeTruthy();

    // Expand provenance details
    await fireEvent.click(
      view.getByTestId("gallery-provenance-toggle-img_ext"),
    );
    const provenance = view.getByTestId("gallery-provenance-details-img_ext");
    expect(provenance.textContent).toContain("Commissioned");
    expect(provenance.textContent).toContain("A. Artist");
    expect(provenance.textContent).toContain("Commissioned Sketchbook");
    expect(provenance.textContent).toContain("All rights reserved");
    expect(provenance.textContent).toContain("Art by A. Artist");
    expect(provenance.textContent).toContain(
      "GM secret note: cellar trapdoor under barrel",
    );

    // Click image preview to open lightbox
    const previewBtn = view.getByTestId("gallery-image-preview-img_ground");
    await waitFor(() => {
      expect((previewBtn as HTMLButtonElement).disabled).toBe(false);
    });
    await fireEvent.click(previewBtn);

    await waitFor(() => {
      expect(modalUIStore.openLightbox).toHaveBeenCalledWith(
        "blob:images/floor_ground.webp",
        "The Crooked Copper — Ground Floor",
        expect.objectContaining({
          x: expect.any(Number),
          y: expect.any(Number),
        }),
        "images/floor_ground.webp",
        expect.any(Function),
      );
    });

    const releaseCallback = vi.mocked(modalUIStore.openLightbox).mock
      .calls[0][4] as (() => void) | undefined;
    expect(releaseCallback).toBeTypeOf("function");
    releaseCallback?.();
    expect(vault.releaseImageUrl).toHaveBeenCalledWith(
      "images/floor_ground.webp",
    );
  });

  it("supports visibility toggle, set-as-primary, and non-destructive detach", async () => {
    const entity = multiImageTavern();
    const onPrimaryImageChange = vi.fn();
    const view = render(DetailImageGallery, { entity, onPrimaryImageChange });

    // Visibility toggle
    await fireEvent.click(
      view.getByTestId("gallery-visibility-toggle-img_ground"),
    );
    await waitFor(() => {
      expect(vault.updateEntity).toHaveBeenCalledWith("crooked-copper", {
        images: expect.arrayContaining([
          expect.objectContaining({ id: "img_ground", visibility: "hidden" }),
        ]),
      });
    });

    vi.mocked(vault.updateEntity).mockClear();

    // Set-as-primary
    await fireEvent.click(view.getByTestId("gallery-set-primary-img_ground"));
    await waitFor(() => {
      expect(vault.updateEntity).toHaveBeenCalledWith(
        "crooked-copper",
        expect.objectContaining({
          image: "images/floor_ground.webp",
          thumbnail: "images/floor_ground_thumb.webp",
          imageArtDirection: undefined,
        }),
      );
      expect(onPrimaryImageChange).toHaveBeenCalledWith(
        "images/floor_ground.webp",
        "crooked-copper",
      );
    });

    vi.mocked(vault.updateEntity).mockClear();

    // Non-destructive detach of non-primary attachment leaves entity.image untouched
    await fireEvent.click(view.getByTestId("gallery-detach-img_cellar"));
    await waitFor(() => {
      const lastCall = vi.mocked(vault.updateEntity).mock.calls[0];
      expect(lastCall[0]).toBe("crooked-copper");
      expect(lastCall[1].images).toHaveLength(2);
      expect(
        lastCall[1].images?.some((img: any) => img.id === "img_cellar"),
      ).toBe(false);
      expect("image" in lastCall[1]).toBe(false);
      expect("content" in lastCall[1]).toBe(false);
    });
  });

  it("uploads a local image directly to entity.images via saveImageToVault", async () => {
    const entity = multiImageTavern();
    const view = render(DetailImageGallery, { entity });

    await fireEvent.click(view.getByTestId("gallery-add-toggle-button"));
    const form = view.getByTestId("gallery-add-form");
    const roleSelect = form.querySelector("select") as HTMLSelectElement;
    await fireEvent.change(roleSelect, { target: { value: "handout" } });

    const labelInput = view.getByLabelText("Label") as HTMLInputElement;
    await fireEvent.input(labelInput, { target: { value: "Tavern Menu" } });

    const fileInput = view.getByTestId(
      "gallery-add-file-input",
    ) as HTMLInputElement;
    const file = new File(["img"], "menu.png", { type: "image/png" });
    await fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(vault.saveImageToVault).toHaveBeenCalledWith(
        file,
        "crooked-copper",
        "menu.png",
        {
          uniqueSuffix: expect.stringMatching(/^img_/),
          includeMetadata: true,
          vaultHandle: { name: "vault-1" },
        },
      );
      expect(vault.updateEntity).toHaveBeenCalledWith(
        "crooked-copper",
        expect.objectContaining({
          images: expect.arrayContaining([
            expect.objectContaining({
              image: "images/uploaded_gallery.webp",
              role: "handout",
              label: "Tavern Menu",
              width: 1024,
              height: 768,
            }),
          ]),
        }),
      );
    });
  });

  it("hides hidden attachments, GM provenance, and edit controls in guest view", async () => {
    (vault as any).isGuest = true;
    const entity = multiImageTavern();
    const view = render(DetailImageGallery, { entity });

    expect(view.getByText("Images (2)")).toBeTruthy();
    expect(view.getByTestId("gallery-card-img_ext")).toBeTruthy();
    expect(view.getByTestId("gallery-card-img_ground")).toBeTruthy();
    expect(view.queryByTestId("gallery-card-img_cellar")).toBeNull();
    expect(view.queryByTestId("gallery-add-toggle-button")).toBeNull();
    expect(view.queryByTestId("gallery-visibility-toggle-img_ext")).toBeNull();
    expect(view.queryByTestId("gallery-set-primary-img_ground")).toBeNull();
    expect(view.queryByTestId("gallery-detach-img_ext")).toBeNull();

    // Provenance in guest view strips internalNotes, seed, sourceSha256
    await fireEvent.click(
      view.getByTestId("gallery-provenance-toggle-img_ext"),
    );
    const provenance = view.getByTestId("gallery-provenance-details-img_ext");
    expect(provenance.textContent).toContain("A. Artist");
    expect(provenance.textContent).not.toContain("gm-seed-42");
    expect(provenance.textContent).not.toContain("GM secret note");
  });

  it("renders nothing for guests on empty or legacy single-image entities", () => {
    (vault as any).isGuest = true;

    const emptyView = render(DetailImageGallery, {
      entity: makeTavernEntity(),
    });
    expect(emptyView.queryByTestId("entity-image-gallery")).toBeNull();
    cleanup();

    const legacyView = render(DetailImageGallery, {
      entity: makeTavernEntity({ image: "images/legacy.webp" }),
    });
    expect(legacyView.queryByTestId("entity-image-gallery")).toBeNull();
  });

  it("releases resolved preview URLs on unmount and late-resolved URLs after unmount", async () => {
    let resolveLate!: (value: string) => void;
    vi.mocked(vault.resolveThumbnailUrl)
      .mockResolvedValueOnce("blob:images/tavern_ext_thumb.webp")
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            resolveLate = resolve;
          }),
      );

    const entity = makeTavernEntity({
      images: [
        {
          id: "img_1",
          image: "images/tavern_ext.webp",
          thumbnail: "images/tavern_ext_thumb.webp",
          role: "exterior",
          visibility: "visible",
          createdAt: 1000,
          updatedAt: 1000,
        },
        {
          id: "img_2",
          image: "images/floor_ground.webp",
          thumbnail: "images/floor_ground_thumb.webp",
          role: "floorplan",
          visibility: "visible",
          createdAt: 2000,
          updatedAt: 2000,
        },
      ],
    });

    const view = render(DetailImageGallery, { entity });

    await waitFor(() => {
      expect(vault.resolveThumbnailUrl).toHaveBeenCalledTimes(2);
    });

    view.unmount();

    expect(vault.releaseThumbnailUrl).toHaveBeenCalledWith(
      "images/tavern_ext_thumb.webp",
    );

    resolveLate("blob:images/floor_ground_thumb.webp");
    await waitFor(() => {
      expect(vault.releaseThumbnailUrl).toHaveBeenCalledWith(
        "images/floor_ground_thumb.webp",
      );
    });
  });

  it("keeps hidden upload input out of tab order and uses theme-text heading contrast", async () => {
    const view = render(DetailImageGallery, { entity: multiImageTavern() });
    const heading = view.getByRole("heading", { name: "Images (3)" });
    expect(heading.className).toContain("text-theme-text");
    expect(heading.getAttribute("style") ?? "").not.toContain(
      "--theme-section-title",
    );

    await fireEvent.click(view.getByTestId("gallery-add-toggle-button"));
    const fileInput = view.getByTestId("gallery-add-file-input");
    expect(fileInput.getAttribute("aria-hidden")).toBe("true");
    expect(fileInput.getAttribute("tabindex")).toBe("-1");
  });

  it("passes the originating entity ID to onPrimaryImageChange when entity changes mid-request", async () => {
    let resolveUpdate!: (value: boolean) => void;
    vi.mocked(vault.updateEntity).mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveUpdate = resolve;
        }),
    );

    const entityA = multiImageTavern();
    const entityB = makeTavernEntity({
      id: "other-entity",
      title: "Other Entity",
    });
    const onPrimaryImageChange = vi.fn();

    const view = render(DetailImageGallery, {
      entity: entityA,
      onPrimaryImageChange,
    });

    await fireEvent.click(view.getByTestId("gallery-set-primary-img_ground"));
    await view.rerender({ entity: entityB, onPrimaryImageChange });

    resolveUpdate(true);
    await waitFor(() => {
      expect(onPrimaryImageChange).toHaveBeenCalledWith(
        "images/floor_ground.webp",
        "crooked-copper",
      );
    });
  });

  it("keeps external attachment URLs inert until explicitly loaded and releases them on unmount", async () => {
    const entity = makeTavernEntity({
      images: [
        {
          id: "img_remote",
          image: "https://remote.example/secret-track.png",
          role: "handout",
          label: "Remote Handout",
          visibility: "visible",
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
    });

    const view = render(DetailImageGallery, { entity });
    await waitFor(() => {
      expect(view.getByTestId("gallery-card-img_remote")).toBeTruthy();
    });

    expect(vault.resolveImageUrl).not.toHaveBeenCalled();
    expect(vault.resolveThumbnailUrl).not.toHaveBeenCalled();
    const previewBtn = view.getByTestId(
      "gallery-image-preview-img_remote",
    ) as HTMLButtonElement;
    expect(previewBtn.disabled).toBe(true);
    expect(previewBtn.querySelector("img")).toBeNull();

    await fireEvent.click(view.getByTestId("gallery-load-external-img_remote"));
    await waitFor(() => {
      expect(vault.resolveImageUrl).toHaveBeenCalledWith(
        "https://remote.example/secret-track.png",
      );
      expect(previewBtn.disabled).toBe(false);
    });

    view.unmount();
    expect(vault.releaseImageUrl).toHaveBeenCalledWith(
      "https://remote.example/secret-track.png",
    );
  });

  it.each([
    ["removed", []],
    ["replaced", [{ image: "https://remote.example/new.png" }]],
  ])(
    "releases an external image that was %s while it loaded",
    async (_case, after) => {
      let resolveLoad!: (value: string) => void;
      vi.mocked(vault.resolveImageUrl).mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            resolveLoad = resolve;
          }),
      );
      const remote = {
        id: "img_remote",
        image: "https://remote.example/old.png",
        thumbnail: "https://remote.example/old_thumb.png",
        role: "handout" as const,
        visibility: "visible" as const,
        createdAt: 1000,
        updatedAt: 1000,
      };
      vi.mocked(vault.resolveThumbnailUrl).mockResolvedValueOnce("");
      const view = render(DetailImageGallery, {
        entity: makeTavernEntity({ images: [remote] }),
        initialExpanded: true,
      });
      await fireEvent.click(
        view.getByTestId("gallery-load-external-img_remote"),
      );
      await waitFor(() => expect(vault.resolveImageUrl).toHaveBeenCalled());
      await view.rerender({
        entity: makeTavernEntity({
          images: after.map((change) => ({ ...remote, ...change })),
        }),
      });

      resolveLoad("blob:old");
      await waitFor(() => {
        expect(vault.releaseImageUrl).toHaveBeenCalledWith(remote.image);
      });
      expect(view.container.querySelector('img[src="blob:old"]')).toBeNull();
    },
  );

  it("discards and releases stale lightbox resolution if entity changes mid-request", async () => {
    let resolveFull!: (value: string) => void;
    vi.mocked(vault.resolveImageUrl).mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          resolveFull = resolve;
        }),
    );

    const entityA = multiImageTavern();
    const entityB = makeTavernEntity({
      id: "other-entity",
      title: "Other Entity",
    });

    const view = render(DetailImageGallery, { entity: entityA });
    const previewBtn = view.getByTestId(
      "gallery-image-preview-img_ground",
    ) as HTMLButtonElement;
    await waitFor(() => {
      expect(previewBtn.disabled).toBe(false);
    });

    await fireEvent.click(previewBtn);
    await view.rerender({ entity: entityB });

    resolveFull("blob:images/floor_ground.webp");
    await waitFor(() => {
      expect(vault.releaseImageUrl).toHaveBeenCalledWith(
        "images/floor_ground.webp",
      );
    });
    expect(modalUIStore.openLightbox).not.toHaveBeenCalled();
  });
});
