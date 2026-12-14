/** @vitest-environment jsdom */

import { render, screen, fireEvent, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    selectedEntityId: null,
    entities: {},
    isInitialized: true,
    activeVaultId: "vault-1",
    status: "idle",
    isGuest: false,
    createEntity: vi.fn(async () => "new-entity-1"),
  },
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    closeIntentCreateMenu: vi.fn(),
    openIntentGeneratorWorkflow: vi.fn(),
    openGeneratorWorkflowForEntity: vi.fn(),
    openGeneratorWorkflow: vi.fn(),
  },
}));

import IntentCreateModal from "./IntentCreateModal.svelte";
import { INTENT_QUICK_CREATE_STORAGE_KEY } from "./contextual-intent-helper";
import { vault } from "#lib/stores/vault.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";

describe("IntentCreateModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    (vault as any).selectedEntityId = null;
    (vault as any).entities = {};
    (vault as any).isInitialized = true;
    (vault as any).activeVaultId = "vault-1";
    (vault as any).status = "idle";
    (vault as any).isGuest = false;
    (vault as any).createEntity.mockReset();
    (vault as any).createEntity.mockResolvedValue("new-entity-1");
  });

  it("shows all six intent categories and defaults quick create toggle to OFF", () => {
    render(IntentCreateModal);
    expect(screen.getByTestId("intent-character")).toBeTruthy();
    expect(screen.getByTestId("intent-place")).toBeTruthy();
    expect(screen.getByTestId("intent-faction")).toBeTruthy();
    expect(screen.getByTestId("intent-event")).toBeTruthy();
    expect(screen.getByTestId("intent-item")).toBeTruthy();
    expect(screen.getByTestId("intent-custom")).toBeTruthy();

    const toggle = screen.getByTestId("intent-quick-create-toggle");
    expect(toggle.getAttribute("role")).toBe("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(
      screen.getByTestId("intent-prompt-input").getAttribute("placeholder"),
    ).toBe("Optional prompt, name, or keywords...");
  });

  it("opens the intent generator workflow with no source context when nothing is selected", async () => {
    render(IntentCreateModal);
    await fireEvent.click(screen.getByTestId("intent-character"));

    expect(modalUIStore.openIntentGeneratorWorkflow).toHaveBeenCalledWith(
      "npc",
      null,
      null,
    );
    expect(modalUIStore.closeIntentCreateMenu).toHaveBeenCalled();
    expect((vault as any).createEntity).not.toHaveBeenCalled();
  });

  it("infers the active entity as context when one is selected", async () => {
    (vault as any).selectedEntityId = "faction-1";
    (vault as any).entities = {
      "faction-1": {
        id: "faction-1",
        title: "Iron Syndicate",
        type: "faction",
      },
    };

    render(IntentCreateModal);
    await fireEvent.click(screen.getByTestId("intent-character"));

    expect(modalUIStore.openIntentGeneratorWorkflow).toHaveBeenCalledWith(
      "npc",
      "faction-1",
      null,
    );
  });

  it("opens the full configure form for Custom instead of auto-generating", async () => {
    (vault as any).selectedEntityId = "faction-1";
    (vault as any).entities = {
      "faction-1": {
        id: "faction-1",
        title: "Iron Syndicate",
        type: "faction",
      },
    };

    render(IntentCreateModal);
    await fireEvent.click(screen.getByTestId("intent-custom"));

    expect(modalUIStore.openIntentGeneratorWorkflow).not.toHaveBeenCalled();
    expect(modalUIStore.openGeneratorWorkflowForEntity).toHaveBeenCalledWith(
      "faction-1",
    );
  });

  it("passes typed initial prompt text to openIntentGeneratorWorkflow", async () => {
    render(IntentCreateModal);
    const input = screen.getByTestId("intent-prompt-input");
    await fireEvent.input(input, { target: { value: "  Shadow Operative  " } });
    await fireEvent.click(screen.getByTestId("intent-character"));

    expect(modalUIStore.openIntentGeneratorWorkflow).toHaveBeenCalledWith(
      "npc",
      null,
      "Shadow Operative",
    );
  });

  it("does not launch a generator while the vault is switching", async () => {
    (vault as any).status = "loading";

    render(IntentCreateModal);
    await fireEvent.click(screen.getByTestId("intent-character"));

    expect(modalUIStore.openIntentGeneratorWorkflow).not.toHaveBeenCalled();
    expect(modalUIStore.openGeneratorWorkflow).not.toHaveBeenCalled();
    expect(modalUIStore.openGeneratorWorkflowForEntity).not.toHaveBeenCalled();
    expect(modalUIStore.closeIntentCreateMenu).toHaveBeenCalled();
  });

  it("does not launch a generator before the vault is initialized", async () => {
    (vault as any).isInitialized = false;

    render(IntentCreateModal);
    await fireEvent.click(screen.getByTestId("intent-character"));

    expect(modalUIStore.openIntentGeneratorWorkflow).not.toHaveBeenCalled();
    expect(modalUIStore.openGeneratorWorkflow).not.toHaveBeenCalled();
    expect(modalUIStore.openGeneratorWorkflowForEntity).not.toHaveBeenCalled();
    expect(modalUIStore.closeIntentCreateMenu).toHaveBeenCalled();
  });

  it("persists quick create toggle state in localStorage and restores it on mount", async () => {
    const firstRender = render(IntentCreateModal);
    const toggle = screen.getByTestId("intent-quick-create-toggle");

    await fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem(INTENT_QUICK_CREATE_STORAGE_KEY)).toBe("true");
    expect(
      screen.getByTestId("intent-prompt-input").getAttribute("placeholder"),
    ).toBe("Entity title (optional)...");

    firstRender.unmount();

    render(IntentCreateModal);
    const restoredToggle = screen.getByTestId("intent-quick-create-toggle");
    expect(restoredToggle.getAttribute("aria-checked")).toBe("true");
    expect(
      screen.getByTestId("intent-prompt-input").getAttribute("placeholder"),
    ).toBe("Entity title (optional)...");
  });

  it("creates a blank entity with typed title when quick create is ON", async () => {
    (vault as any).createEntity.mockResolvedValue("place-42");

    render(IntentCreateModal);
    await fireEvent.click(screen.getByTestId("intent-quick-create-toggle"));

    const input = screen.getByTestId("intent-prompt-input");
    await fireEvent.input(input, { target: { value: "  Oakhaven  " } });
    await fireEvent.click(screen.getByTestId("intent-place"));

    await waitFor(() => {
      expect((vault as any).createEntity).toHaveBeenCalledWith(
        "location",
        "Oakhaven",
      );
      expect((vault as any).selectedEntityId).toBe("place-42");
      expect(modalUIStore.closeIntentCreateMenu).toHaveBeenCalled();
    });
    expect(modalUIStore.openIntentGeneratorWorkflow).not.toHaveBeenCalled();
  });

  it("uses untitled fallback when quick create is ON and title is blank", async () => {
    (vault as any).createEntity.mockResolvedValue("note-7");

    render(IntentCreateModal);
    await fireEvent.click(screen.getByTestId("intent-quick-create-toggle"));
    await fireEvent.click(screen.getByTestId("intent-custom"));

    await waitFor(() => {
      expect((vault as any).createEntity).toHaveBeenCalledWith(
        "note",
        "Untitled Note",
      );
      expect((vault as any).selectedEntityId).toBe("note-7");
      expect(modalUIStore.closeIntentCreateMenu).toHaveBeenCalled();
    });
    expect(modalUIStore.openGeneratorWorkflow).not.toHaveBeenCalled();
  });

  it("creates a blank character when pressing Enter in the input with quick create ON", async () => {
    (vault as any).createEntity.mockResolvedValue("char-9");

    render(IntentCreateModal);
    await fireEvent.click(screen.getByTestId("intent-quick-create-toggle"));

    const input = screen.getByTestId("intent-prompt-input");
    await fireEvent.input(input, { target: { value: "Lyra" } });
    await fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect((vault as any).createEntity).toHaveBeenCalledWith(
        "character",
        "Lyra",
      );
      expect((vault as any).selectedEntityId).toBe("char-9");
      expect(modalUIStore.closeIntentCreateMenu).toHaveBeenCalled();
    });
    expect(modalUIStore.openIntentGeneratorWorkflow).not.toHaveBeenCalled();
  });

  it("shows an inline alert, keeps modal open, and re-enables buttons and dismissal when createEntity rejects", async () => {
    (vault as any).createEntity.mockRejectedValue(new Error("Storage full"));

    render(IntentCreateModal);
    await fireEvent.click(screen.getByTestId("intent-quick-create-toggle"));
    await fireEvent.click(screen.getByTestId("intent-faction"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Storage full");
    expect(modalUIStore.closeIntentCreateMenu).not.toHaveBeenCalled();
    expect(
      (screen.getByTestId("intent-faction") as HTMLButtonElement).disabled,
    ).toBe(false);
    const closeBtn = screen.getByLabelText("Close") as HTMLButtonElement;
    expect(closeBtn.disabled).toBe(false);
    await fireEvent.click(closeBtn);
    expect(modalUIStore.closeIntentCreateMenu).toHaveBeenCalledTimes(1);
  });

  it("guards against double submission while entity creation is in flight", async () => {
    let resolveCreate!: (id: string) => void;
    (vault as any).createEntity.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveCreate = resolve;
        }),
    );

    render(IntentCreateModal);
    await fireEvent.click(screen.getByTestId("intent-quick-create-toggle"));

    const charBtn = screen.getByTestId("intent-character") as HTMLButtonElement;
    await fireEvent.click(charBtn);

    expect(charBtn.disabled).toBe(true);
    await fireEvent.click(charBtn);
    await fireEvent.click(screen.getByTestId("intent-item"));

    expect((vault as any).createEntity).toHaveBeenCalledTimes(1);

    resolveCreate("char-10");
    await waitFor(() => {
      expect(modalUIStore.closeIntentCreateMenu).toHaveBeenCalledTimes(1);
    });
  });

  it("blocks dismissal via close button, backdrop, and Escape while entity creation is pending, then selects and closes", async () => {
    let resolveCreate!: (id: string) => void;
    (vault as any).selectedEntityId = "existing-1";
    (vault as any).createEntity.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveCreate = resolve;
        }),
    );

    render(IntentCreateModal);
    await fireEvent.click(screen.getByTestId("intent-quick-create-toggle"));
    await fireEvent.click(screen.getByTestId("intent-character"));

    const closeBtn = screen.getByLabelText("Close") as HTMLButtonElement;
    expect(closeBtn.disabled).toBe(true);
    expect(screen.queryByLabelText("Close dialog")).toBeNull();
    await fireEvent.click(closeBtn);
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(modalUIStore.closeIntentCreateMenu).not.toHaveBeenCalled();

    resolveCreate("created-char-3");
    await waitFor(() => {
      expect((vault as any).selectedEntityId).toBe("created-char-3");
      expect(modalUIStore.closeIntentCreateMenu).toHaveBeenCalledTimes(1);
    });
  });

  it("does not overwrite selection or re-close if externally unmounted while entity creation is pending", async () => {
    let resolveCreate!: (id: string) => void;
    (vault as any).selectedEntityId = "existing-1";
    (vault as any).createEntity.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveCreate = resolve;
        }),
    );

    const { unmount } = render(IntentCreateModal);
    await fireEvent.click(screen.getByTestId("intent-quick-create-toggle"));
    await fireEvent.click(screen.getByTestId("intent-character"));

    (vault as any).selectedEntityId = "user-picked-2";
    unmount();

    resolveCreate("late-char-3");
    await Promise.resolve();
    await Promise.resolve();

    expect((vault as any).selectedEntityId).toBe("user-picked-2");
    expect(modalUIStore.closeIntentCreateMenu).not.toHaveBeenCalled();
  });

  it("does not select entity in a newly switched vault if creation resolves after vault switch", async () => {
    let resolveCreate!: (id: string) => void;
    (vault as any).activeVaultId = "vault-1";
    (vault as any).selectedEntityId = "v1-entity";
    (vault as any).createEntity.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveCreate = resolve;
        }),
    );

    render(IntentCreateModal);
    await fireEvent.click(screen.getByTestId("intent-quick-create-toggle"));
    await fireEvent.click(screen.getByTestId("intent-character"));

    (vault as any).activeVaultId = "vault-2";
    (vault as any).selectedEntityId = "v2-entity";

    resolveCreate("v1-created");
    await waitFor(() => {
      expect(
        (screen.getByTestId("intent-character") as HTMLButtonElement).disabled,
      ).toBe(false);
    });

    expect((vault as any).selectedEntityId).toBe("v2-entity");
    expect(modalUIStore.closeIntentCreateMenu).not.toHaveBeenCalled();
  });

  it("does not create an entity in guest mode", async () => {
    (vault as any).isGuest = true;

    render(IntentCreateModal);
    await fireEvent.click(screen.getByTestId("intent-quick-create-toggle"));
    await fireEvent.click(screen.getByTestId("intent-character"));

    expect((vault as any).createEntity).not.toHaveBeenCalled();
    expect(modalUIStore.closeIntentCreateMenu).toHaveBeenCalled();
  });
});
