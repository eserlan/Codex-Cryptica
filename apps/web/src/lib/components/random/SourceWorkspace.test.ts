/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import type { RandomSource } from "random-source-engine";
import type { EditorContext } from "./source-workspace";
import SourceWorkspace from "./SourceWorkspace.svelte";

const { mockTables, mockRandomSources } = vi.hoisted(() => {
  const initialTables: RandomSource[] = [
    {
      id: "table-1",
      name: "Wilderness Encounters",
      kind: "table",
      labels: ["travel"],
      selection: { mode: "weighted" },
      entries: [{ id: "e-1", text: "Goblin ambush", weight: 1 }],
    },
    {
      id: "table-2",
      name: "Dungeon Hazards",
      kind: "table",
      labels: ["dungeon"],
      selection: { mode: "weighted" },
      entries: [{ id: "e-2", text: "Pit trap", weight: 1 }],
    },
  ];

  const store = {
    tables: [...initialTables],
    decks: [],
    names: ["Wilderness Encounters", "Dungeon Hazards"],
    findById: vi.fn((id: string) => store.tables.find((t) => t.id === id)),
    findByName: vi.fn((name: string) =>
      store.tables.find((t) => t.name === name),
    ),
    create: vi.fn((kind: "table" | "deck", name: string) => ({
      id: "new-table-id",
      name,
      kind,
      labels: [],
      entries: [],
      selection: { mode: "weighted" },
    })),
    save: vi.fn(async () => []),
    rename: vi.fn(async () => []),
    remove: vi.fn(async () => {}),
    validate: vi.fn(() => []),
    impactOf: vi.fn((_source: RandomSource) => ({
      safe: true,
      referencedBy: [],
    })),
  };

  return { mockTables: initialTables, mockRandomSources: store };
});

vi.mock("$app/state", () => ({
  page: {
    url: new URL("http://localhost/tables"),
  },
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("#lib/features/random/index.js", () => ({
  randomSources: mockRandomSources,
  ensureRandomSourcesLoaded: vi.fn(async () => {}),
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    activeVaultId: "vault-1",
  },
}));

describe("SourceWorkspace Organization and Actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRandomSources.tables = [...mockTables];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders table items with visible action trigger buttons", () => {
    render(SourceWorkspace, {
      props: {
        kind: "table",
        heading: "Random Tables",
        icon: "icon-[lucide--list-tree]",
        emptyBody: "No table open",
        editor: vi.fn(),
        player: vi.fn(),
      } as never,
    });

    expect(screen.getByText("Wilderness Encounters")).toBeDefined();
    expect(screen.getByTestId("item-actions-table-1")).toBeDefined();
    expect(screen.getByTestId("item-actions-table-2")).toBeDefined();
  });

  it("opens context menu when clicking the action trigger button", async () => {
    render(SourceWorkspace, {
      props: {
        kind: "table",
        heading: "Random Tables",
        icon: "icon-[lucide--list-tree]",
        emptyBody: "No table open",
        editor: vi.fn(),
        player: vi.fn(),
      } as never,
    });

    const actionBtn = screen.getByTestId("item-actions-table-1");
    await fireEvent.click(actionBtn);

    expect(screen.getByTestId("ctx-open")).toBeDefined();
    expect(screen.getByTestId("ctx-rename")).toBeDefined();
    expect(screen.getByTestId("ctx-duplicate")).toBeDefined();
    expect(screen.getByTestId("ctx-export")).toBeDefined();
    expect(screen.getByTestId("ctx-delete")).toBeDefined();
  });

  it("opens context menu on mobile long-press", async () => {
    vi.useFakeTimers();
    render(SourceWorkspace, {
      props: {
        kind: "table",
        heading: "Random Tables",
        icon: "icon-[lucide--list-tree]",
        emptyBody: "No table open",
        editor: vi.fn(),
        player: vi.fn(),
      } as never,
    });

    const item = screen.getByText("Wilderness Encounters").closest("li")!;
    await fireEvent.touchStart(item, {
      touches: [{ clientX: 100, clientY: 150 }],
    });

    await vi.advanceTimersByTimeAsync(500);

    expect(screen.getByTestId("ctx-open")).toBeDefined();
    expect(screen.getByTestId("ctx-delete")).toBeDefined();
  });

  it("opens delete modal verification and confirms deletion", async () => {
    render(SourceWorkspace, {
      props: {
        kind: "table",
        heading: "Random Tables",
        icon: "icon-[lucide--list-tree]",
        emptyBody: "No table open",
        editor: vi.fn(),
        player: vi.fn(),
      } as never,
    });

    const actionBtn = screen.getByTestId("item-actions-table-1");
    await fireEvent.click(actionBtn);

    const deleteBtn = screen.getByTestId("ctx-delete");
    await fireEvent.click(deleteBtn);

    expect(screen.getByTestId("modal-delete-confirm")).toBeDefined();

    await fireEvent.click(screen.getByTestId("modal-delete-confirm"));
    expect(mockRandomSources.remove).toHaveBeenCalledWith(
      expect.objectContaining({ id: "table-1" }),
    );
  });

  it("keeps the selected source open when deleting another source", async () => {
    render(SourceWorkspace, {
      props: {
        kind: "table",
        heading: "Random Tables",
        icon: "icon-[lucide--list-tree]",
        emptyBody: "No table open",
        editor: vi.fn(),
        player: vi.fn(),
      } as never,
    });

    await fireEvent.click(screen.getByTestId("item-actions-table-2"));
    await fireEvent.click(screen.getByTestId("ctx-open"));

    await fireEvent.click(screen.getByTestId("item-actions-table-1"));
    await fireEvent.click(screen.getByTestId("ctx-delete"));
    await fireEvent.click(screen.getByTestId("modal-delete-confirm"));

    await fireEvent.click(screen.getByTestId("open-export"));
    expect(screen.getByTestId("export-dialog").textContent).toContain(
      "Dungeon Hazards",
    );
  });

  it("selects a context-menu export target before opening the export dialog", async () => {
    render(SourceWorkspace, {
      props: {
        kind: "table",
        heading: "Random Tables",
        icon: "icon-[lucide--list-tree]",
        emptyBody: "No table open",
        editor: vi.fn(),
        player: vi.fn(),
      } as never,
    });

    await fireEvent.click(screen.getByTestId("item-actions-table-1"));
    await fireEvent.click(screen.getByTestId("ctx-export"));

    expect(screen.getByTestId("export-dialog").textContent).toContain(
      "Wilderness Encounters",
    );
  });

  it("dismisses the rename and delete modals with Escape", async () => {
    render(SourceWorkspace, {
      props: {
        kind: "table",
        heading: "Random Tables",
        icon: "icon-[lucide--list-tree]",
        emptyBody: "No table open",
        editor: vi.fn(),
        player: vi.fn(),
      } as never,
    });

    await fireEvent.click(screen.getByTestId("item-actions-table-1"));
    await fireEvent.click(screen.getByTestId("ctx-delete"));
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("modal-delete-confirm")).toBeNull();

    await fireEvent.click(screen.getByTestId("item-actions-table-1"));
    await fireEvent.click(screen.getByTestId("ctx-rename"));
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("modal-rename-confirm")).toBeNull();
  });

  it("returns focus to the header rename button after Escape from the input", async () => {
    render(SourceWorkspace, {
      props: {
        kind: "table",
        heading: "Random Tables",
        icon: "icon-[lucide--list-tree]",
        emptyBody: "No table open",
        editor: vi.fn(),
        player: vi.fn(),
      } as never,
    });

    const sourceButton = screen
      .getByText("Wilderness Encounters")
      .closest("button");
    expect(sourceButton).not.toBeNull();
    await fireEvent.click(sourceButton!);
    const renameButton = screen.getByTestId("header-rename-table");
    renameButton.focus();
    await fireEvent.click(renameButton);

    const input = screen.getByTestId("modal-rename-input");
    await waitFor(() => expect(document.activeElement).toBe(input));
    await fireEvent.keyDown(input, { key: "Escape" });

    await waitFor(() =>
      expect(screen.queryByTestId("modal-rename-confirm")).toBeNull(),
    );
    await waitFor(() => expect(document.activeElement).toBe(renameButton));
  });

  it("opens rename modal and executes rename with unique name", async () => {
    render(SourceWorkspace, {
      props: {
        kind: "table",
        heading: "Random Tables",
        icon: "icon-[lucide--list-tree]",
        emptyBody: "No table open",
        editor: vi.fn(),
        player: vi.fn(),
      } as never,
    });

    const actionBtn = screen.getByTestId("item-actions-table-1");
    await fireEvent.click(actionBtn);

    const renameBtn = screen.getByTestId("ctx-rename");
    await fireEvent.click(renameBtn);

    expect(screen.getByTestId("modal-rename-confirm")).toBeDefined();
    const input = screen.getByTestId("modal-rename-input");
    await fireEvent.input(input, {
      target: { value: "Wilderness Encounters v2" },
    });

    await fireEvent.click(screen.getByTestId("modal-rename-confirm"));
    await waitFor(() =>
      expect(mockRandomSources.rename).toHaveBeenCalledWith(
        expect.objectContaining({ id: "table-1" }),
        "Wilderness Encounters v2",
      ),
    );
    await waitFor(() => expect(document.activeElement).toBe(actionBtn));
  });

  it("duplicates a table with a unique copy name", async () => {
    render(SourceWorkspace, {
      props: {
        kind: "table",
        heading: "Random Tables",
        icon: "icon-[lucide--list-tree]",
        emptyBody: "No table open",
        editor: vi.fn(),
        player: vi.fn(),
      } as never,
    });

    const actionBtn = screen.getByTestId("item-actions-table-1");
    await fireEvent.click(actionBtn);

    const duplicateBtn = screen.getByTestId("ctx-duplicate");
    await fireEvent.click(duplicateBtn);

    await waitFor(() =>
      expect(mockRandomSources.save).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Wilderness Encounters (Copy)",
        }),
      ),
    );
  });

  it("preserves draft name when child editor calls onChange with a stale name prop", async () => {
    vi.useFakeTimers();
    let capturedContext: any = null;

    render(SourceWorkspace, {
      props: {
        kind: "table",
        heading: "Random Tables",
        icon: "icon-[lucide--list-tree]",
        emptyBody: "No table open",
        editor: ((...args: any[]) => {
          const raw = args[1] ?? args[0];
          capturedContext = typeof raw === "function" ? raw() : raw;
        }) as never,
        player: vi.fn(),
      } as never,
    });

    // Create a new table
    await fireEvent.click(screen.getByTestId("new-table"));

    expect(capturedContext).not.toBeNull();
    // Simulate rename committing to "Encounter"
    capturedContext.onRename("Encounter");

    // Child editor calls onChange with a stale snapshot (source.name still "New table")
    capturedContext.onChange({
      ...capturedContext.source,
      name: "New table",
      entries: [{ id: "e-1", text: "Dragon", weight: 1 }],
    });

    // Advance debounced save timer
    await vi.advanceTimersByTimeAsync(500);

    // Save must be called with "Encounter", not reverted to "New table"
    expect(mockRandomSources.save).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Encounter",
        entries: [expect.objectContaining({ text: "Dragon" })],
      }),
    );
  });
});

describe("SourceWorkspace composition lifecycle", () => {
  const workspaceProps = () => ({
    kind: "table" as const,
    heading: "Random Tables",
    icon: "icon-[lucide--list-tree]",
    emptyBody: "No table open",
    editor: vi.fn() as never,
    player: vi.fn() as never,
    storage: { getItem: () => "use", setItem: vi.fn(), removeItem: vi.fn() },
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockRandomSources.tables = [...mockTables];
  });
  afterEach(() => vi.useRealTimers());

  it("switches between import and export while keeping the chosen export format", async () => {
    render(SourceWorkspace, { ...workspaceProps(), allowImport: true });
    await fireEvent.click(
      screen.getByText("Wilderness Encounters").closest("button")!,
    );
    await fireEvent.click(screen.getByTestId("open-export"));
    const format = screen
      .getByTestId("export-format-markdown-table")
      .querySelector("input")!;
    await fireEvent.change(format, { target: { checked: true } });
    await fireEvent.click(screen.getByTestId("open-import"));
    expect(screen.getByTestId("import-wizard")).toBeDefined();
    expect(screen.queryByTestId("export-dialog")).toBeNull();
    await fireEvent.click(screen.getByTestId("open-export"));
    expect(screen.queryByTestId("import-wizard")).toBeNull();
    expect(
      screen.getByTestId("export-format-markdown-table").querySelector("input")!
        .checked,
    ).toBe(true);
    expect(mockRandomSources.save).not.toHaveBeenCalled();
  });

  it("opens new sources in build mode and restores the mobile list after deletion", async () => {
    const props = workspaceProps();
    render(SourceWorkspace, props);
    await fireEvent.click(screen.getByTestId("new-table"));
    expect(props.storage.setItem).toHaveBeenCalledWith(
      "codex-random-source-mode",
      "build",
    );
    expect(
      screen.getByTestId("toggle-source-list").getAttribute("aria-expanded"),
    ).toBe("false");
    await fireEvent.click(screen.getByTestId("delete-table"));
    await fireEvent.click(screen.getByTestId("modal-delete-confirm"));
    expect(
      screen.getByTestId("toggle-source-list").getAttribute("aria-expanded"),
    ).toBe("true");
    expect(screen.getByTestId("empty-new-table")).toBeDefined();
  });

  it.each(["pagehide", "unmount"] as const)(
    "flushes a pending editor change exactly once on %s",
    async (trigger) => {
      vi.useFakeTimers();
      let context!: EditorContext;
      const editor = (
        _anchor: unknown,
        current: EditorContext | (() => EditorContext),
      ) => {
        context = typeof current === "function" ? current() : current;
      };
      const { unmount } = render(SourceWorkspace, {
        ...workspaceProps(),
        editor: editor as never,
      });
      await fireEvent.click(screen.getByTestId("new-table"));
      await vi.advanceTimersByTimeAsync(0);
      mockRandomSources.save.mockClear();
      context.onChange({ ...context.source, description: "Last edit" });
      if (trigger === "pagehide")
        await fireEvent(window, new Event("pagehide"));
      else unmount();
      await vi.advanceTimersByTimeAsync(0);
      expect(mockRandomSources.save).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ description: "Last edit" }),
      );
      await vi.advanceTimersByTimeAsync(500);
      expect(mockRandomSources.save).toHaveBeenCalledOnce();
    },
  );
});
