/** @vitest-environment jsdom */
import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ZenSidebar from "./ZenSidebar.svelte";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";

const { mockVault } = vi.hoisted(() => ({
  mockVault: {
    isGuest: false,
    defaultVisibility: "visible",
    allEntities: [],
    entities: {},
    inboundConnections: {},
    labelIndex: [],
    saveImageToVault: vi
      .fn()
      .mockResolvedValue({ image: "images/entity.png", thumbnail: "" }),
    updateEntity: vi.fn().mockResolvedValue(undefined),
  },
}));

// jsdom does not decode images.
vi.mock("#lib/utils/image-processing.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getImageDimensions: vi.fn(async () => ({ width: 1024, height: 768 })),
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({ vault: mockVault }));
vi.mock("#lib/stores/oracle.svelte.js", () => ({
  oracle: {
    messages: [],
    apiKey: null,
    activeStyleTitle: null,
    isVisualizingEntity: vi.fn().mockReturnValue(false),
    drawEntity: vi.fn(),
  },
}));
vi.mock("#lib/services/RevisionService.svelte.js", () => ({
  revisionService: { isRevising: false },
}));
vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: { activeTheme: { id: "fantasy" } },
}));
vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    openRevisionDialog: vi.fn(),
    openSilhouettePicker: vi.fn(),
    openPortraitPicker: vi.fn(),
  },
}));
const { policy } = vi.hoisted(() => ({ policy: { aiDisabled: false } }));
vi.mock("#lib/stores/ui/discovery-policy.svelte.js", () => ({
  discoveryPolicyStore: policy,
}));
vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { notify: vi.fn() },
}));
vi.mock("#lib/stores/debug.svelte.js", () => ({
  debugStore: { log: vi.fn(), error: vi.fn() },
}));
vi.mock("#lib/stores/guest-chat.svelte.js", () => ({
  guestChatStore: { openChat: vi.fn() },
}));
vi.mock("#lib/components/labels/LabelBadge.svelte", () => ({
  default: vi.fn(),
}));
vi.mock("#lib/components/labels/LabelInput.svelte", () => ({
  default: vi.fn(),
}));
vi.mock("#lib/components/connections/ConnectionEditor.svelte", () => ({
  default: vi.fn(),
}));
vi.mock("#lib/components/connections/ConnectionCreator.svelte", () => ({
  default: vi.fn(),
}));

const baseEntity = {
  id: "entity-1",
  title: "Test Entity",
  type: "npc",
  labels: [],
  aliases: [],
  connections: [],
  artDirection: "",
};

const openImageMenu = (view: { getByTestId: (id: string) => HTMLElement }) =>
  fireEvent.click(view.getByTestId("zen-image-menu"));

function renderSidebar(image = "") {
  return render(ZenSidebar, {
    entity: { ...baseEntity, image } as any,
    editState: { isEditing: false, aliases: [] },
    resolvedImageUrl: image ? "blob:image" : "",
    onShowLightbox: () => {},
    onNavigate: () => {},
    onDelete: async () => {},
  });
}

describe("ZenSidebar image file picker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVault.isGuest = false;
  });

  it("saves an image selected from the mobile-friendly file picker", async () => {
    const view = renderSidebar();
    const input =
      view.container.querySelector<HTMLInputElement>('input[type="file"]');
    const picker = vi.spyOn(input!, "click");
    const image = new File(["image"], "portrait.png", { type: "image/png" });

    await openImageMenu(view);
    await fireEvent.click(view.getByRole("menuitem", { name: "Choose image" }));
    expect(picker).toHaveBeenCalled();
    await fireEvent.change(input!, { target: { files: [image] } });

    await waitFor(() => {
      expect(mockVault.saveImageToVault).toHaveBeenCalledWith(
        image,
        "entity-1",
      );
      expect(mockVault.updateEntity).toHaveBeenCalledWith("entity-1", {
        image: "images/entity.png",
        thumbnail: "",
      });
    });
  });

  it("shows a replacement control for an entity that already has an image", async () => {
    const view = renderSidebar("images/current.png");

    await openImageMenu(view);

    expect(view.getByRole("menuitem", { name: "Replace image" })).toBeTruthy();
  });

  it("rejects a non-image without changing the entity", async () => {
    const { container, getByRole } = renderSidebar("images/current.png");
    const input = container.querySelector('input[type="file"]');
    const file = new File(["not an image"], "notes.txt", {
      type: "text/plain",
    });

    await fireEvent.change(input!, { target: { files: [file] } });

    expect(getByRole("alert").textContent).toContain(
      "Choose an image file to upload.",
    );
    expect(mockVault.saveImageToVault).not.toHaveBeenCalled();
    expect(mockVault.updateEntity).not.toHaveBeenCalled();
  });
});

describe("ZenSidebar silhouette picker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVault.isGuest = false;
  });

  it("opens the picker from the image controls", async () => {
    // Zen is the entire entity view on a phone, so this is the only route to
    // the picker there.
    const view = renderSidebar();

    await openImageMenu(view);
    await fireEvent.click(view.getByTestId("zen-silhouette-button"));

    expect(modalUIStore.openSilhouettePicker).toHaveBeenCalledWith(
      expect.objectContaining({ id: "entity-1" }),
    );
  });

  it("opens the picker from the placeholder shown in place of an image", async () => {
    const { getByTestId } = renderSidebar();

    await fireEvent.click(getByTestId("zen-silhouette-placeholder"));

    expect(modalUIStore.openSilhouettePicker).toHaveBeenCalledWith(
      expect.objectContaining({ id: "entity-1" }),
    );
  });

  it("disables the control while no entity is loaded, rather than offering a dead button", async () => {
    const { getByTestId } = render(ZenSidebar, {
      entity: null,
      editState: { isEditing: false, aliases: [] },
      resolvedImageUrl: "",
      onShowLightbox: () => {},
      onNavigate: () => {},
      onDelete: async () => {},
    });

    await fireEvent.click(getByTestId("zen-image-menu"));
    const button = getByTestId("zen-silhouette-button") as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    await fireEvent.click(button);
    expect(modalUIStore.openSilhouettePicker).not.toHaveBeenCalled();
  });

  it("offers no picker to a guest, who cannot edit the entity", () => {
    mockVault.isGuest = true;

    const { queryByTestId } = renderSidebar();

    expect(queryByTestId("zen-silhouette-button")).toBeNull();
    expect(queryByTestId("zen-image-menu")).toBeNull();
  });
});

describe("ZenSidebar overview order and image states (#5820)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVault.isGuest = false;
    policy.aiDisabled = false;
  });

  const follows = (a: Node, b: Node) =>
    !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("keeps the image actions in one closed menu after the portrait", () => {
    const { getByRole, getByTestId, queryByRole } =
      renderSidebar("images/current.png");

    const portrait = getByRole("button", { name: "View full size image" });
    const trigger = getByRole("button", { name: "Edit image" });
    expect(follows(portrait, trigger)).toBe(true);
    expect(getByTestId("zen-image-menu-menu").hidden).toBe(true);
    expect(queryByRole("menuitem")).toBeNull();
  });

  it("offers upload, silhouette and drawing, and no text revision", async () => {
    const view = renderSidebar();

    await openImageMenu(view);

    const names = view
      .getAllByRole("menuitem")
      .map((item) => item.textContent?.trim());
    expect(names).toEqual([
      "Choose image",
      "Pick portrait",
      "Choose artwork",
      "Generate image prompt",
    ]);
  });

  it("closes the menu on Escape and returns focus to its button", async () => {
    const view = renderSidebar();

    await openImageMenu(view);
    await fireEvent.keyDown(view.getByTestId("zen-image-menu"), {
      key: "Escape",
    });

    expect(view.getByTestId("zen-image-menu-menu").hidden).toBe(true);
    expect(document.activeElement).toBe(view.getByTestId("zen-image-menu"));
  });

  it("offers a copy action instead of AI actions when AI is turned off", async () => {
    policy.aiDisabled = true;
    const view = renderSidebar();

    await openImageMenu(view);

    const names = view
      .getAllByRole("menuitem")
      .map((item) => item.textContent?.trim());
    expect(names).toEqual([
      "Choose image",
      "Pick portrait",
      "Choose artwork",
      "Copy image prompt",
    ]);
    await fireEvent.click(view.getByTestId("zen-pick-portrait-button"));
    expect(modalUIStore.openPortraitPicker).toHaveBeenCalledWith(
      expect.objectContaining({ id: "entity-1" }),
    );
  });

  it("shows a guest no placeholder or image actions without artwork", () => {
    mockVault.isGuest = true;

    const { queryByTestId, queryByRole, queryByText } = renderSidebar();

    expect(queryByTestId("zen-silhouette-placeholder")).toBeNull();
    expect(queryByText("No image")).toBeNull();
    expect(queryByRole("button", { name: /image/i })).toBeNull();
  });
});

describe("ZenSidebar artwork on phones (#6663)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVault.isGuest = false;
    policy.aiDisabled = false;
  });

  async function loadArtwork(
    view: ReturnType<typeof renderSidebar>,
    width: number,
    height: number,
  ) {
    const img = view.getByAltText("Test Entity");
    Object.defineProperty(img, "naturalWidth", { value: width });
    Object.defineProperty(img, "naturalHeight", { value: height });
    await fireEvent.load(img);
    return view.getByTestId("zen-artwork");
  }

  it("runs landscape artwork edge to edge at its own shape", async () => {
    const view = renderSidebar("images/current.png");

    const artwork = await loadArtwork(view, 1536, 1024);

    expect(artwork.style.getPropertyValue("--artwork-ratio")).toBe("1.5");
    expect(artwork.className).toContain("max-md:-mx-4");
  });

  it.each([
    ["portrait", 768, 1024, "0.75"],
    ["square", 1024, 1024, "1"],
  ])(
    "frames %s artwork at its own shape, up to half the screen",
    async (_name, width, height, ratio) => {
      const view = renderSidebar("images/current.png");

      const artwork = await loadArtwork(view, width, height);

      expect(artwork.style.getPropertyValue("--artwork-ratio")).toBe(ratio);
      expect(artwork.style.getPropertyValue("--artwork-width")).toBe(
        `calc(50svh * ${ratio})`,
      );
      expect(artwork.className).not.toContain("max-md:-mx-4");
    },
  );

  it("keeps the small square frame for artwork without a size", async () => {
    const view = renderSidebar("images/current.png");

    const artwork = await loadArtwork(view, 0, 0);

    expect(artwork.style.getPropertyValue("--artwork-ratio")).toBe("");
    expect(artwork.className).toContain("max-w-64");
  });

  it("forgets the shape when another picture is shown", async () => {
    const view = renderSidebar("images/current.png");
    const artwork = await loadArtwork(view, 1536, 1024);

    await view.rerender({ resolvedImageUrl: "blob:next" });

    expect(artwork.style.getPropertyValue("--artwork-ratio")).toBe("");
  });

  it("hides only the text of the edit button over a picture", () => {
    const view = renderSidebar("images/current.png");

    const trigger = view.getByRole("button", { name: "Edit image" });

    expect(trigger.title).toBe("Edit image");
    expect(view.getByText("Edit image").className).toContain("max-md:sr-only");
  });

  it("keeps the labelled button when there is no picture", () => {
    const view = renderSidebar();

    expect(view.getByText("Edit image").className).not.toContain("sr-only");
  });

  it("shows a guest the artwork without the edit button", async () => {
    mockVault.isGuest = true;
    const view = renderSidebar("images/current.png");

    const artwork = await loadArtwork(view, 1536, 1024);

    expect(artwork.className).toContain("max-md:-mx-4");
    expect(view.queryByRole("button", { name: "Edit image" })).toBeNull();
  });
});
