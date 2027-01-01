/** @vitest-environment jsdom */

import { render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$app/state", () => ({
  page: {
    url: new URL("http://localhost/"),
  },
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("$app/environment", () => ({
  browser: true,
}));

vi.mock("#lib/stores/help.svelte.js", () => ({
  helpStore: {
    activeTour: null,
  },
}));

const { oracleWindowMockState, oracleShellMock } = vi.hoisted(() => ({
  oracleWindowMockState: {
    shouldThrow: false,
    reads: 0,
  },
  oracleShellMock: {
    isOpen: false,
    loadError: null as string | null,
    loadOracle: vi.fn().mockResolvedValue({}),
    close: vi.fn(() => {
      oracleShellMock.isOpen = false;
    }),
  },
}));

vi.mock("#lib/stores/oracle/shell-facade.svelte.js", () => ({
  oracleShell: oracleShellMock,
}));

vi.mock("#lib/components/oracle/OracleWindow.svelte", async () => {
  const mod = await import("./__tests__/ModalStub.svelte");
  return {
    get default() {
      oracleWindowMockState.reads += 1;
      if (oracleWindowMockState.shouldThrow) {
        throw new Error("OracleWindow chunk failed");
      }
      return mod.default;
    },
  };
});

vi.mock("#lib/stores/search.svelte.js", () => ({
  searchStore: {
    isOpen: false,
  },
}));

vi.mock("#lib/stores/ui/onboarding.svelte.js", () => ({
  onboardingStore: {
    showChangelog: false,
  },
}));

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: {
    notify: vi.fn(),
    confirmationDialog: {
      open: false,
    },
  },
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    showSettings: false,
    statBlockImport: { open: false, entityId: null },
    mergeDialog: { open: false, sourceIds: [] },
    bulkLabelDialog: { open: false, entityIds: [] },
    soundBite: { show: false, entityId: null },
    relatedEntityDialog: { open: false, sourceEntityId: null },
    parentPickerDialog: { open: false, entityId: null },
    showVaultSwitcher: false,
    vaultThemePrompt: { open: false, vaultId: null },
    showShare: false,
    imagePromptReview: { open: false, target: null, prompt: "" },
    revisionDialog: { open: false, entityId: null, instructions: "" },
    generatorWorkflow: {
      open: false,
      launchMode: "workspace",
      sourceEntityId: null,
      generatorId: null,
    },
    lightbox: { show: false, imageUrl: "", title: "" },
    presentationEditorState: {
      open: false,
      schema: null,
      template: null,
      duplicate: false,
    },
    silhouettePickerState: {
      open: false,
      entity: null,
    },
    showCanvasSelector: false,
    showMobileCreateSheet: false,
    showZenMode: false,
    closeImagePromptReview: vi.fn(),
    closeMergeDialog: vi.fn(),
    closeBulkLabelDialog: vi.fn(),
    closeRelatedEntityDialog: vi.fn(),
    closeVaultSwitcher: vi.fn(),
    closeShare: vi.fn(),
    closeSilhouettePicker: vi.fn(),
  },
}));

const imagePromptModal = vi.hoisted(() => ({ fails: false }));
vi.mock("./ImagePromptReviewModal.svelte", async () => {
  const mod = await import("./__tests__/ModalStub.svelte");
  return {
    get default() {
      if (imagePromptModal.fails)
        throw new TypeError("Failed to fetch dynamically imported module");
      return mod.default;
    },
  };
});

vi.mock("./SilhouettePickerModal.svelte", async () => ({
  default: (await import("./__tests__/ModalStub.svelte")).default,
}));

vi.mock("./ZenModeModal.svelte", async () => ({
  default: (await import("./__tests__/ZenModeModalStub.svelte")).default,
}));

vi.mock("#lib/components/dice/DiceModal.svelte", async () => ({
  default: (await import("./__tests__/ModalStub.svelte")).default,
}));

vi.mock("#lib/components/modals/GuestChatModal.svelte", async () => ({
  default: (await import("./__tests__/ModalStub.svelte")).default,
}));

vi.mock("./MobileCreateEntitySheet.svelte", async () => ({
  default: (await import("./__tests__/MobileCreateEntitySheetStub.svelte"))
    .default,
}));

vi.mock(
  "#lib/components/help-assistant/HelpAssistantHost.svelte",
  async () => ({
    default: (await import("./__tests__/ModalStub.svelte")).default,
  }),
);

import GlobalModalProvider from "./GlobalModalProvider.svelte";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { fireEvent, waitFor } from "@testing-library/svelte";

describe("GlobalModalProvider", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    oracleWindowMockState.shouldThrow = false;
    oracleWindowMockState.reads = 0;
    oracleShellMock.isOpen = false;
    oracleShellMock.loadError = null;
    oracleShellMock.loadOracle.mockClear();
    oracleShellMock.close.mockClear();
    modalUIStore.showCanvasSelector = false;
    modalUIStore.showMobileCreateSheet = false;
    modalUIStore.showZenMode = false;
    modalUIStore.imagePromptReview.open = false;
    imagePromptModal.fails = false;
    vi.mocked(notificationStore.notify).mockClear();
    vi.mocked(modalUIStore.closeImagePromptReview).mockClear();
  });

  it("opens the image prompt review without a message when it loads", async () => {
    modalUIStore.imagePromptReview.open = true;
    render(GlobalModalProvider);
    expect(await screen.findByTestId("modal-stub")).toBeTruthy();
    expect(notificationStore.notify).not.toHaveBeenCalled();
    expect(modalUIStore.closeImagePromptReview).not.toHaveBeenCalled();
  });

  it("says so and closes, ready for another try, when the image prompt review can't load", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    imagePromptModal.fails = true;
    modalUIStore.imagePromptReview.open = true;
    try {
      render(GlobalModalProvider);
      await waitFor(() =>
        expect(notificationStore.notify).toHaveBeenCalledExactlyOnceWith(
          expect.stringContaining("Couldn't open the image prompt"),
          "error",
          false,
          expect.objectContaining({ label: "Reload" }),
        ),
      );
      expect(modalUIStore.closeImagePromptReview).toHaveBeenCalledOnce();
      expect(screen.queryByTestId("modal-stub")).toBeNull();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("renders OracleWindow when oracleShell.isOpen is true and shows retry UI on failure", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    oracleWindowMockState.shouldThrow = true;
    oracleShellMock.isOpen = true;

    try {
      render(GlobalModalProvider);

      const errorAlert = await screen.findByTestId("oracle-window-load-error");
      expect(errorAlert.textContent).toContain("Could not open Lore Oracle.");
      expect(oracleWindowMockState.reads).toBe(1);

      oracleWindowMockState.shouldThrow = false;
      await fireEvent.click(screen.getByTestId("oracle-window-retry"));

      expect(oracleShellMock.loadOracle).toHaveBeenCalledTimes(1);
      expect(await screen.findByTestId("modal-stub")).toBeTruthy();
      expect(screen.queryByTestId("oracle-window-load-error")).toBeNull();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("allows closing the OracleWindow error notice via oracleShell.close()", async () => {
    oracleShellMock.isOpen = true;
    oracleShellMock.loadError = "chunk error";

    render(GlobalModalProvider);

    const closeBtn = await screen.findByTestId("oracle-window-close");
    await fireEvent.click(closeBtn);

    expect(oracleShellMock.close).toHaveBeenCalledTimes(1);
  });

  it("renders ZenModeModal when showZenMode is true", async () => {
    modalUIStore.showZenMode = true;

    render(GlobalModalProvider);

    expect(await screen.findByTestId("zen-mode-modal-stub")).toBeTruthy();
  });

  it("does not render ZenModeModal when showZenMode is false", () => {
    render(GlobalModalProvider);

    expect(screen.queryByTestId("zen-mode-modal-stub")).toBeNull();
  });

  it("renders Canvas Registry from the global provider when the modal state is open", async () => {
    modalUIStore.showCanvasSelector = true;

    render(GlobalModalProvider);

    expect(
      await screen.findByRole(
        "heading",
        { name: "Canvas Registry" },
        { timeout: 3000 },
      ),
    ).toBeTruthy();
  });

  it("does not render Canvas Registry content when the modal state is closed", () => {
    render(GlobalModalProvider);

    expect(
      screen.queryByRole("heading", { name: "Canvas Registry" }),
    ).toBeNull();
  });

  it("renders MobileCreateEntitySheet when showMobileCreateSheet is true", async () => {
    modalUIStore.showMobileCreateSheet = true;

    render(GlobalModalProvider);

    expect(
      await screen.findByTestId("mobile-create-entity-sheet-stub"),
    ).toBeTruthy();
  });

  it("does not render MobileCreateEntitySheet when showMobileCreateSheet is false", () => {
    render(GlobalModalProvider);

    expect(screen.queryByTestId("mobile-create-entity-sheet-stub")).toBeNull();
  });

  it("loads the help assistant only when its flag is on", async () => {
    vi.stubEnv("VITE_HELP_ASSISTANT", "true");

    render(GlobalModalProvider);

    expect(await screen.findByTestId("modal-stub")).toBeTruthy();
  });

  it("does not load the help assistant when its flag is off", async () => {
    vi.stubEnv("VITE_HELP_ASSISTANT", "");

    render(GlobalModalProvider);
    await Promise.resolve();

    expect(screen.queryByTestId("modal-stub")).toBeNull();
  });
});
