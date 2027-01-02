/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import VaultSwitcherModal from "./VaultSwitcherModal.svelte";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";

const {
  backgroundVaultDeletedMock,
  checkGateMock,
  countPendingMock,
  confirmMock,
  createVaultMock,
  deleteVaultMock,
  importFromFolderMock,
  loadFilesMock,
  pickFolderFilesFallbackMock,
  writeFolderFilesToVaultMock,
  vaultRegistryMock,
} = vi.hoisted(() => ({
  backgroundVaultDeletedMock: vi.fn(async (_vaultId: string) => undefined),
  checkGateMock: vi.fn(async (_vaultId: string) => ({
    remaining: 0,
    needsConfirmation: false,
  })),
  countPendingMock: vi.fn(async (_vaultId: string) => 0),
  confirmMock: vi.fn(async () => false),
  createVaultMock: vi.fn(async () => "vault-1"),
  deleteVaultMock: vi.fn(async () => undefined),
  importFromFolderMock: vi.fn(async () => true),
  loadFilesMock: vi.fn(async () => undefined),
  pickFolderFilesFallbackMock: vi.fn<
    (confirmEmptySelection?: () => boolean | Promise<boolean>) => Promise<{
      folderName: string;
      files: Array<{ path: string[]; file: File }>;
    } | null>
  >(async () => null),
  writeFolderFilesToVaultMock: vi.fn(async () => 0),
  vaultRegistryMock: {
    availableVaults: [] as Array<{
      id: string;
      name: string;
      createdAt?: number;
      lastOpenedAt: number;
      entityCount: number;
    }>,
    activeVaultId: null as string | null,
    renameVault: vi.fn(async () => undefined),
    deleteVault: vi.fn(async () => undefined),
  },
}));

vi.mock("#lib/services/chat-bridge-background.js", () => ({
  ChatBridgeBackground: class {
    vaultDeleted = backgroundVaultDeletedMock;
  },
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    createVault: createVaultMock,
    deleteVault: deleteVaultMock,
    importFromFolder: importFromFolderMock,
    switchVault: vi.fn(async () => undefined),
    loadFiles: loadFilesMock,
    loadFromFolder: vi.fn(async () => undefined),
    saveToFolder: vi.fn(async () => undefined),
    hasFolderHandle: false,
    isDirty: false,
    status: "idle",
    errorMessage: "",
  },
}));

vi.mock("#lib/utils/fs.js", async () => {
  const actual =
    await vi.importActual<typeof import("#lib/utils/fs.js")>(
      "#lib/utils/fs.js",
    );
  return {
    ...actual,
    pickFolderFilesFallback: pickFolderFilesFallbackMock,
  };
});

vi.mock("#lib/utils/vault-archive.js", async () => {
  const actual = await vi.importActual<
    typeof import("#lib/utils/vault-archive.js")
  >("#lib/utils/vault-archive.js");
  return {
    ...actual,
    writeFolderFilesToVault: writeFolderFilesToVaultMock,
  };
});

vi.mock("#lib/stores/vault-registry.svelte.js", () => ({
  vaultRegistry: vaultRegistryMock,
}));

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: {
    confirm: confirmMock,
    notify: vi.fn(),
  },
}));

vi.mock("#lib/stores/pending-changes-gate.js", async () => {
  const actual = await vi.importActual<
    typeof import("#lib/stores/pending-changes-gate.js")
  >("#lib/stores/pending-changes-gate.js");
  return {
    ...actual,
    checkPendingChangesBeforeAction: checkGateMock,
    countPendingChangesForVault: countPendingMock,
  };
});

vi.mock("#lib/stores/ui/modal-ui.svelte.js", async () => {
  const actual = await vi.importActual<
    typeof import("#lib/stores/ui/modal-ui.svelte.js")
  >("#lib/stores/ui/modal-ui.svelte.js");
  return { modalUIStore: actual.modalUIStore };
});

describe("VaultSwitcherModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    backgroundVaultDeletedMock.mockReset();
    backgroundVaultDeletedMock.mockResolvedValue(undefined);
    checkGateMock.mockReset();
    checkGateMock.mockResolvedValue({ remaining: 0, needsConfirmation: false });
    countPendingMock.mockReset();
    countPendingMock.mockResolvedValue(0);
    vaultRegistry.availableVaults = [];
    vaultRegistry.activeVaultId = null;
    modalUIStore.vaultSwitcherIntent = null;
    modalUIStore.closeQuickStartModal();
    if (!Element.prototype.animate) {
      Element.prototype.animate = vi.fn(
        () =>
          ({
            finished: Promise.resolve(),
            cancel: vi.fn(),
            play: vi.fn(),
          }) as unknown as Animation,
      );
    }
    document.body.innerHTML = "";
    delete (window as any).showDirectoryPicker;
  });

  const renderModal = () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const onClose = vi.fn();

    render(VaultSwitcherModal, {
      target,
      props: {
        onClose,
      },
    });
    return { onClose };
  };

  it("keeps the new vault flow in the original selector form and prevents footer overflow", async () => {
    renderModal();

    await fireEvent.click(screen.getByRole("button", { name: /new vault/i }));

    const input = screen.getByLabelText("New Vault Name");
    expect(input).toBeTruthy();
    expect(input.className).toContain("min-w-0");
    expect(screen.getByRole("button", { name: /^cancel$/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^create$/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /import/i })).toBeTruthy();
    expect(screen.queryByTestId("vault-theme-modal")).toBeNull();
    expect(screen.queryByText("World Theme")).toBeNull();

    const createForm = input.closest("form");
    expect(createForm?.className).toContain("flex-col");
    expect(createForm?.className).toContain("sm:flex-row");
  });

  it("uses switch-vault terminology for the dialog and its close control", () => {
    renderModal();

    expect(screen.getByRole("heading", { name: "SWITCH VAULT" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Close Switch Vault" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Close Selector" })).toBeNull();
  });

  it("prevents the default footer actions from overflowing on narrow screens", () => {
    renderModal();

    const doneButton = screen.getByRole("button", { name: /^done$/i });
    expect(doneButton.className).toContain("shrink-0");
    expect(doneButton.className).toContain("ml-auto");

    const footer = doneButton.parentElement;
    expect(footer?.className).toContain("flex-wrap");

    const actionGroup = screen.getByTestId(
      "empty-workspace-button",
    ).parentElement;
    expect(actionGroup?.className).toContain("flex-wrap");
    expect(actionGroup?.className).toContain("min-w-0");
  });

  it("closes after creating a vault without prompting for theme", async () => {
    const { onClose } = renderModal();

    await fireEvent.click(screen.getByRole("button", { name: /new vault/i }));
    await fireEvent.input(screen.getByLabelText("New Vault Name"), {
      target: { value: "My Vault" },
    });
    await fireEvent.click(screen.getByRole("button", { name: /^create$/i }));

    expect(createVaultMock).toHaveBeenCalledWith("My Vault");
    expect(screen.queryByTestId("vault-theme-modal")).toBeNull();
    expect(onClose).toHaveBeenCalled();
  });

  it("surfaces an error toast instead of silently doing nothing when vault creation fails", async () => {
    const { notificationStore } =
      await import("#lib/stores/ui/notification.svelte.js");
    createVaultMock.mockRejectedValueOnce(
      new Error("Storage access restricted by browser sandbox"),
    );
    const { onClose } = renderModal();

    await fireEvent.click(screen.getByRole("button", { name: /new vault/i }));
    await fireEvent.input(screen.getByLabelText("New Vault Name"), {
      target: { value: "My Vault" },
    });
    await fireEvent.click(screen.getByRole("button", { name: /^create$/i }));

    await waitFor(() =>
      expect(notificationStore.notify).toHaveBeenCalledWith(
        "Storage access restricted by browser sandbox",
        "error",
        true,
      ),
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes after importing a new vault without prompting for theme", async () => {
    (window as any).showDirectoryPicker = vi.fn(async () => ({}));
    const { onClose } = renderModal();

    await fireEvent.click(screen.getByRole("button", { name: /new vault/i }));
    await fireEvent.input(screen.getByLabelText("New Vault Name"), {
      target: { value: "Imported Vault" },
    });
    await fireEvent.click(screen.getByRole("button", { name: /import/i }));

    await waitFor(() => expect(importFromFolderMock).toHaveBeenCalled());
    expect(createVaultMock).toHaveBeenCalledWith("Imported Vault");
    expect(screen.queryByTestId("vault-theme-modal")).toBeNull();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("does not prompt for theme selection when opened for an old vault", async () => {
    vaultRegistry.availableVaults = [
      {
        id: "old-vault",
        name: "Old Vault",
        lastOpenedAt: Date.now(),
        createdAt: Date.now(),
        entityCount: 0,
      },
    ];
    vaultRegistry.activeVaultId = "old-vault";

    renderModal();

    expect(screen.queryByTestId("vault-theme-modal")).toBeNull();
  });

  it("names rename and delete actions for their vault", () => {
    const createdAt = Date.now();
    vaultRegistry.availableVaults = [
      {
        id: "active-vault",
        name: "Active Vault",
        createdAt,
        lastOpenedAt: createdAt,
        entityCount: 0,
      },
      {
        id: "old-vault",
        name: "Old Vault",
        createdAt,
        lastOpenedAt: createdAt,
        entityCount: 0,
      },
    ];
    vaultRegistry.activeVaultId = "active-vault";

    renderModal();

    expect(
      screen.getByRole("button", { name: "Rename Active Vault" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Rename Old Vault" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Delete Old Vault" }),
    ).toBeTruthy();
  });

  it("deletes through the vault store, so that its text and ChatGPT go too", async () => {
    vaultRegistry.availableVaults = [
      {
        id: "old-vault",
        name: "Old Vault",
        createdAt: 1,
        lastOpenedAt: 1,
        entityCount: 0,
      },
    ];
    vaultRegistry.activeVaultId = "active-vault";
    renderModal();
    const button = screen.getByRole("button", { name: "Delete Old Vault" });

    await fireEvent.click(button);
    await vi.waitFor(() => expect(confirmMock).toHaveBeenCalledOnce());
    expect(deleteVaultMock).not.toHaveBeenCalled();

    confirmMock.mockResolvedValueOnce(true);
    await fireEvent.click(button);
    await waitFor(() =>
      expect(deleteVaultMock).toHaveBeenCalledWith("old-vault"),
    );
  });

  it("warns about GM-only notes and Settings → AI Save a copy when pending changes exist", async () => {
    vaultRegistry.availableVaults = [
      {
        id: "old-vault",
        name: "Old Vault",
        createdAt: 1,
        lastOpenedAt: 1,
        entityCount: 0,
      },
    ];
    vaultRegistry.activeVaultId = "active-vault";
    checkGateMock.mockResolvedValueOnce({
      remaining: 2,
      needsConfirmation: true,
    });
    confirmMock.mockResolvedValueOnce(false);
    renderModal();

    await fireEvent.click(
      screen.getByRole("button", { name: "Delete Old Vault" }),
    );
    await waitFor(() => expect(confirmMock).toHaveBeenCalledOnce());
    const message = (
      confirmMock.mock.calls[0] as unknown as [{ message: string }]
    )[0].message;
    expect(message).toContain("2 waiting chat-app changes");
    expect(message).toContain("GM-only");
    expect(message).toContain('open "Old Vault" first');
    expect(message).toContain("Save a copy");
    expect(message).toContain("Settings → AI");
    expect(deleteVaultMock).not.toHaveBeenCalled();
  });

  it("re-prompts with the updated count when a background change arrives during delete confirmation", async () => {
    vaultRegistry.availableVaults = [
      {
        id: "old-vault",
        name: "Old Vault",
        createdAt: 1,
        lastOpenedAt: 1,
        entityCount: 0,
      },
    ];
    vaultRegistry.activeVaultId = "active-vault";
    checkGateMock.mockResolvedValueOnce({
      remaining: 0,
      needsConfirmation: false,
    });
    let liveCount = 0;
    countPendingMock.mockImplementation(async () => liveCount);
    confirmMock
      .mockImplementationOnce(async () => {
        liveCount = 1;
        return true;
      })
      .mockResolvedValueOnce(false);

    renderModal();
    const deleteButton = screen.getByRole("button", {
      name: "Delete Old Vault",
    });

    await fireEvent.click(deleteButton);
    await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(2));
    const secondMessage = (
      confirmMock.mock.calls[1] as unknown as [{ message: string }]
    )[0].message;
    expect(secondMessage).toContain("1 waiting chat-app change");
    expect(secondMessage).toContain("GM-only");
    expect(secondMessage).toContain("Save a copy");
    expect(secondMessage).toContain("Settings → AI");
    expect(deleteVaultMock).not.toHaveBeenCalled();

    checkGateMock.mockResolvedValueOnce({
      remaining: 1,
      needsConfirmation: true,
    });
    confirmMock
      .mockImplementationOnce(async () => {
        liveCount = 2;
        return true;
      })
      .mockResolvedValueOnce(true);

    await fireEvent.click(deleteButton);
    await waitFor(() =>
      expect(deleteVaultMock).toHaveBeenCalledWith("old-vault"),
    );
    expect(confirmMock).toHaveBeenCalledTimes(4);
    expect(
      (confirmMock.mock.calls[3] as unknown as [{ message: string }])[0]
        .message,
    ).toContain("2 waiting chat-app changes");
  });

  it("triggers Quick Start (mounted once, globally) via the shared modalUIStore flag instead of a local duplicate", async () => {
    const { onClose } = renderModal();

    await fireEvent.click(screen.getByTestId("quick-start-world-button"));
    expect(modalUIStore.showQuickStartModal).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes the switcher once Quick Start finishes/cancels", async () => {
    const { onClose } = renderModal();

    modalUIStore.openQuickStartModal();
    await tick();
    expect(onClose).not.toHaveBeenCalled();

    modalUIStore.closeQuickStartModal();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("opens a local folder as a new vault via fallback in browsers without showDirectoryPicker (e.g. Firefox)", async () => {
    const { notificationStore } =
      await import("#lib/stores/ui/notification.svelte.js");
    const sampleFile = new File(["# NPC"], "npc.md", { type: "text/markdown" });
    pickFolderFilesFallbackMock.mockResolvedValueOnce({
      folderName: "MyFirefoxVault",
      files: [{ path: ["entities", "npc.md"], file: sampleFile }],
    });
    writeFolderFilesToVaultMock.mockResolvedValueOnce(1);

    const { onClose } = renderModal();
    await fireEvent.click(screen.getByRole("button", { name: /open folder/i }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createVaultMock).toHaveBeenCalledWith("MyFirefoxVault");
    expect(writeFolderFilesToVaultMock).toHaveBeenCalledWith("vault-1", [
      { path: ["entities", "npc.md"], file: sampleFile },
    ]);
    expect(loadFilesMock).toHaveBeenCalledWith(false);
    expect(notificationStore.notify).toHaveBeenCalledWith(
      expect.stringContaining('Loaded "MyFirefoxVault" into browser storage'),
      "info",
    );
  });

  it("does nothing and shows no error when the fallback folder picker is cancelled", async () => {
    const { notificationStore } =
      await import("#lib/stores/ui/notification.svelte.js");
    pickFolderFilesFallbackMock.mockResolvedValueOnce(null);

    const { onClose } = renderModal();
    await fireEvent.click(screen.getByRole("button", { name: /open folder/i }));

    await waitFor(() => expect(pickFolderFilesFallbackMock).toHaveBeenCalled());
    expect(createVaultMock).not.toHaveBeenCalled();
    expect(writeFolderFilesToVaultMock).not.toHaveBeenCalled();
    expect(notificationStore.notify).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("creates an empty vault when the fallback picker selects an empty folder", async () => {
    const { notificationStore } =
      await import("#lib/stores/ui/notification.svelte.js");
    vi.mocked(notificationStore.confirm).mockResolvedValueOnce(true);
    pickFolderFilesFallbackMock.mockImplementationOnce(async (confirm) =>
      (await confirm?.()) ? { folderName: "Imported Vault", files: [] } : null,
    );
    const { onClose } = renderModal();

    await fireEvent.click(screen.getByRole("button", { name: /open folder/i }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(notificationStore.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Empty Folder Selection",
        confirmLabel: "Continue",
      }),
    );
    expect(createVaultMock).toHaveBeenCalledWith("Imported Vault");
    expect(writeFolderFilesToVaultMock).toHaveBeenCalledWith("vault-1", []);
  });

  it("reports a possibly partial failure when importing a folder into a new vault", async () => {
    const { notificationStore } =
      await import("#lib/stores/ui/notification.svelte.js");
    pickFolderFilesFallbackMock.mockResolvedValueOnce({
      folderName: "Imported Vault",
      files: [{ path: ["note.md"], file: new File(["note"], "note.md") }],
    });
    writeFolderFilesToVaultMock.mockRejectedValueOnce(
      new Error("Quota exceeded"),
    );
    renderModal();

    await fireEvent.click(screen.getByRole("button", { name: /new vault/i }));
    await fireEvent.input(screen.getByLabelText("New Vault Name"), {
      target: { value: "Imported Vault" },
    });
    await fireEvent.click(screen.getByRole("button", { name: /import/i }));

    await waitFor(() =>
      expect(notificationStore.notify).toHaveBeenCalledWith(
        expect.stringContaining("import may be partial"),
        "error",
        true,
      ),
    );
  });

  it("reports a possibly partial failure when restoring a folder into an existing vault", async () => {
    const { notificationStore } =
      await import("#lib/stores/ui/notification.svelte.js");
    vaultRegistry.availableVaults = [
      {
        id: "vault-existing",
        name: "Existing Vault",
        createdAt: Date.now(),
        lastOpenedAt: Date.now(),
        entityCount: 0,
      },
    ];
    pickFolderFilesFallbackMock.mockResolvedValueOnce({
      folderName: "Backup",
      files: [{ path: ["note.md"], file: new File(["note"], "note.md") }],
    });
    writeFolderFilesToVaultMock.mockRejectedValueOnce(
      new Error("Quota exceeded"),
    );
    renderModal();

    await fireEvent.click(screen.getByTitle("Restore from Folder"));

    await waitFor(() =>
      expect(notificationStore.notify).toHaveBeenCalledWith(
        expect.stringContaining("import may be partial"),
        "error",
        true,
      ),
    );
  });

  describe("pending-changes Web Lock on vault deletion", () => {
    const installFakeWebLocks = (opts?: { abortOnRequest?: boolean }) => {
      const held = new Set<string>();
      const requested: string[] = [];
      const originalDescriptor = Object.getOwnPropertyDescriptor(
        navigator,
        "locks",
      );

      const request = vi.fn(
        async <T>(
          name: string,
          optionsOrCallback: LockOptions | ((lock: Lock | null) => Promise<T>),
          maybeCallback?: (lock: Lock | null) => Promise<T>,
        ): Promise<T> => {
          const callback =
            typeof optionsOrCallback === "function"
              ? optionsOrCallback
              : maybeCallback!;
          requested.push(name);
          if (opts?.abortOnRequest) {
            throw new DOMException("Lock request aborted", "AbortError");
          }
          held.add(name);
          try {
            return await callback({ name, mode: "exclusive" } as Lock);
          } finally {
            held.delete(name);
          }
        },
      );

      Object.defineProperty(navigator, "locks", {
        configurable: true,
        value: { request },
      });

      const restore = () => {
        if (originalDescriptor) {
          Object.defineProperty(navigator, "locks", originalDescriptor);
        } else {
          delete (navigator as { locks?: unknown }).locks;
        }
      };

      return { held, requested, request, restore };
    };

    it("holds withPendingChangesLock(id) across final count check, deleteVault, and chat-bridge cleanup", async () => {
      const locks = installFakeWebLocks();
      try {
        vaultRegistry.availableVaults = [
          {
            id: "old-vault",
            name: "Old Vault",
            createdAt: 1,
            lastOpenedAt: 1,
            entityCount: 0,
          },
        ];
        vaultRegistry.activeVaultId = "active-vault";
        const lockKey = "codex-chat-bridge-changes:old-vault";
        const heldAtStep: Record<string, boolean> = {};

        confirmMock.mockResolvedValueOnce(true);
        countPendingMock.mockImplementationOnce(async () => {
          heldAtStep.count = locks.held.has(lockKey);
          return 0;
        });
        deleteVaultMock.mockImplementationOnce(async () => {
          heldAtStep.delete = locks.held.has(lockKey);
        });
        backgroundVaultDeletedMock.mockImplementationOnce(async () => {
          heldAtStep.cleanup = locks.held.has(lockKey);
        });

        renderModal();
        await fireEvent.click(
          screen.getByRole("button", { name: "Delete Old Vault" }),
        );

        await waitFor(() =>
          expect(backgroundVaultDeletedMock).toHaveBeenCalledWith("old-vault"),
        );
        expect(locks.requested).toEqual([lockKey]);
        expect(heldAtStep).toEqual({
          count: true,
          delete: true,
          cleanup: true,
        });
        expect(locks.held.size).toBe(0);
      } finally {
        locks.restore();
      }
    });

    it("releases withPendingChangesLock(id) before showing the re-confirmation modal when count changed", async () => {
      const locks = installFakeWebLocks();
      try {
        vaultRegistry.availableVaults = [
          {
            id: "old-vault",
            name: "Old Vault",
            createdAt: 1,
            lastOpenedAt: 1,
            entityCount: 0,
          },
        ];
        vaultRegistry.activeVaultId = "active-vault";
        const lockKey = "codex-chat-bridge-changes:old-vault";
        const lockEvents: string[] = [];

        checkGateMock.mockResolvedValueOnce({
          remaining: 0,
          needsConfirmation: false,
        });
        countPendingMock
          .mockImplementationOnce(async () => {
            lockEvents.push(`count1:${locks.held.has(lockKey)}`);
            return 1;
          })
          .mockImplementationOnce(async () => {
            lockEvents.push(`count2:${locks.held.has(lockKey)}`);
            return 1;
          });
        confirmMock
          .mockImplementationOnce(async () => {
            lockEvents.push(`confirm1:${locks.held.has(lockKey)}`);
            return true;
          })
          .mockImplementationOnce(async () => {
            lockEvents.push(`confirm2:${locks.held.has(lockKey)}`);
            return true;
          });
        deleteVaultMock.mockImplementationOnce(async () => {
          lockEvents.push(`delete:${locks.held.has(lockKey)}`);
        });

        renderModal();
        await fireEvent.click(
          screen.getByRole("button", { name: "Delete Old Vault" }),
        );

        await waitFor(() =>
          expect(deleteVaultMock).toHaveBeenCalledWith("old-vault"),
        );
        expect(lockEvents).toEqual([
          "confirm1:false",
          "count1:true",
          "confirm2:false",
          "count2:true",
          "delete:true",
        ]);
        expect(locks.requested).toEqual([lockKey, lockKey]);
        expect(locks.held.size).toBe(0);
      } finally {
        locks.restore();
      }
    });

    it("aborts deletion and shows an error toast when acquiring withPendingChangesLock times out", async () => {
      const locks = installFakeWebLocks({ abortOnRequest: true });
      const { notificationStore } =
        await import("#lib/stores/ui/notification.svelte.js");
      try {
        vaultRegistry.availableVaults = [
          {
            id: "old-vault",
            name: "Old Vault",
            createdAt: 1,
            lastOpenedAt: 1,
            entityCount: 0,
          },
        ];
        vaultRegistry.activeVaultId = "active-vault";
        confirmMock.mockResolvedValueOnce(true);

        renderModal();
        await fireEvent.click(
          screen.getByRole("button", { name: "Delete Old Vault" }),
        );

        await waitFor(() =>
          expect(notificationStore.notify).toHaveBeenCalledWith(
            expect.stringContaining("Could not delete the vault"),
            "error",
          ),
        );
        expect(countPendingMock).not.toHaveBeenCalled();
        expect(deleteVaultMock).not.toHaveBeenCalled();
        expect(backgroundVaultDeletedMock).not.toHaveBeenCalled();
      } finally {
        locks.restore();
      }
    });
  });
});
