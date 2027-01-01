/** @vitest-environment jsdom */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import DetailStatusTab from "./DetailStatusTab.svelte";
import { vault } from "#lib/stores/vault.svelte.js";

// Mock Svelte client runtime

// Mock stores
vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    isGuest: false,
    defaultVisibility: "public",
    allEntities: [
      { id: "target-1", title: "Target 1" },
      { id: "source-1", title: "Source 1" },
      { id: "parent-entity", title: "Parent Entity" },
      { id: "child-entity", title: "Child Entity", parent: "entity-1" },
    ],
    entities: {
      "target-1": { id: "target-1", title: "Target 1" },
      "source-1": { id: "source-1", title: "Source 1" },
      "parent-entity": { id: "parent-entity", title: "Parent Entity" },
      "child-entity": {
        id: "child-entity",
        title: "Child Entity",
        parent: "entity-1",
      },
    },
    inboundConnections: {
      "entity-1": [
        {
          sourceId: "source-1",
          connection: { target: "entity-1", type: "enemy", label: "Enemy of" },
        },
      ],
    },
    removeConnection: vi.fn(),
    setConnectionHidden: vi.fn().mockResolvedValue(true),
    addConnection: vi.fn().mockResolvedValue(true),
    updateEntity: vi.fn().mockResolvedValue(true),
    loadTranscriptsForCharacter: vi.fn().mockResolvedValue([]),
    saveTranscript: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: {
    activeTheme: { id: "fantasy" },
    jargon: {
      connections_header: "Connections",
    },
  },
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    openGeneratorWorkflowForEntity: vi.fn(),
  },
}));

vi.mock("#lib/stores/oracle.svelte.js", () => ({
  oracle: {
    effectiveApiKey: "test-key",
    modelName: "test-model",
    textGeneration: {
      generateResponse: vi.fn(
        async (_apiKey, _prompt, _history, _context, _model, onPartial) => {
          onPartial("- Speaks softly and avoids direct promises.");
        },
      ),
    },
  },
}));

vi.mock("./generate-personality", () => ({
  generatePersonality: vi.fn(),
}));

vi.mock("#lib/cloud-bridge/oracle-bridge.js", () => ({
  oracleBridge: {
    isReady: false,
  },
}));

vi.mock("comlink", () => ({
  proxy: vi.fn((fn) => fn),
}));

// Mock sub-components to simplify testing
vi.mock("#lib/components/MarkdownEditor.svelte", () => ({
  default: vi.fn(),
}));
vi.mock("#lib/components/timeline/TemporalEditor.svelte", () => ({
  default: vi.fn(),
}));
vi.mock("#lib/components/connections/ConnectionEditor.svelte", () => ({
  default: vi.fn(),
}));
vi.mock("./proposals/DetailProposals.svelte", () => ({
  default: vi.fn(),
}));

vi.mock("#lib/components/ui/Autocomplete.svelte", async () => {
  const mod = await import("./MockAutocomplete.svelte");
  return {
    default: mod.default,
  };
});

describe("DetailStatusTab", () => {
  const mockEntity = {
    id: "entity-1",
    title: "Entity 1",
    connections: [{ target: "target-1", type: "friendly", label: "Friend of" }],
    content: "",
    lore: "",
    type: "npc",
    tags: [],
  } as any;

  beforeEach(() => {
    vi.clearAllMocks();
    (vault as any).isGuest = false;
  });

  const renderStatus = (entity: any, isEditing = false) =>
    render(DetailStatusTab, {
      entity,
      isEditing,
      editType: "npc",
      editContent: "",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });

  it("reads text, then Connections, then GM notes, then tools", () => {
    renderStatus({ ...mockEntity, lore: "Secret plans." });
    const text = screen.getByTestId("entity-main-text");
    const gmNotes = screen.getByTestId("entity-gm-notes");
    const heading = screen.getByRole("heading", { name: "Connections" });
    const tools = screen.getByTestId("entity-overview-tools");
    const follows = (a: Node, b: Node) =>
      !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(text, heading)).toBe(true);
    expect(follows(heading, gmNotes)).toBe(true);
    expect(follows(gmNotes, tools)).toBe(true);
  });

  it("shows no GM notes for an owner without lore", () => {
    renderStatus(mockEntity);
    expect(screen.queryByTestId("entity-gm-notes")).toBeNull();
  });

  it("shows GM notes while an owner edits an entity without lore", () => {
    renderStatus(mockEntity, true);
    expect(screen.getByTestId("entity-gm-notes")).toBeTruthy();
  });

  it("shows no GM notes to a guest, even with lore", () => {
    (vault as any).isGuest = true;
    renderStatus({ ...mockEntity, lore: "Secret plans." });
    expect(screen.queryByTestId("entity-gm-notes")).toBeNull();
  });

  it("shows a guest no tools group", () => {
    (vault as any).isGuest = true;
    render(DetailStatusTab, {
      entity: mockEntity,
      isEditing: false,
      editType: "npc",
      editContent: "",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });
    expect(screen.queryByTestId("entity-overview-tools")).toBeNull();
  });

  it("renders outbound and inbound connections with delete buttons", () => {
    render(DetailStatusTab, {
      entity: mockEntity,
      isEditing: false,
      editType: "npc",
      editContent: "## Summary\nHe is a blacksmith.",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });

    expect(screen.getByText("Target 1")).toBeTruthy();
    expect(screen.getByText("Source 1")).toBeTruthy();

    const deleteButtons = screen.getAllByLabelText(/^Delete connection to /);
    expect(deleteButtons).toHaveLength(3);
  });

  it("calls vault.removeConnection when deleting an outbound connection", async () => {
    render(DetailStatusTab, {
      entity: mockEntity,
      isEditing: false,
      editType: "npc",
      editContent: "",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });

    // Each row's action is named after its target, so the test can address a
    // specific connection instead of relying on list order.
    await fireEvent.click(
      screen.getByLabelText("Delete connection to Target 1"),
    );

    expect(vault.removeConnection).toHaveBeenCalledWith(
      "entity-1",
      "target-1",
      "friendly",
      "Friend of",
    );
  });

  it("calls vault.removeConnection when deleting an inbound connection", async () => {
    render(DetailStatusTab, {
      entity: mockEntity,
      isEditing: false,
      editType: "npc",
      editContent: "",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });

    await fireEvent.click(
      screen.getByLabelText("Delete connection to Source 1"),
    );

    expect(vault.removeConnection).toHaveBeenCalledWith(
      "source-1",
      "entity-1",
      "enemy",
      "Enemy of",
    );
  });

  it("hides delete buttons when in guest mode", () => {
    (vault as any).isGuest = true;

    render(DetailStatusTab, {
      entity: mockEntity,
      isEditing: false,
      editType: "npc",
      editContent: "",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });

    expect(screen.queryByLabelText(/^Delete connection to /)).toBeNull();
  });

  it("renders child connection successfully but not parent in connection list", () => {
    const testEntity = {
      ...mockEntity,
      parent: "parent-entity",
    };

    render(DetailStatusTab, {
      entity: testEntity,
      isEditing: false,
      editType: "npc",
      editContent: "",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });

    expect(screen.queryByText("Parent Entity")).toBeNull();
    expect(screen.getByText("Child Entity")).toBeTruthy();
    expect(screen.queryByText("Parent")).toBeNull();
    expect(screen.getByText("Child")).toBeTruthy();
  });

  it("states each connection's direction in text, not only by icon and colour", () => {
    render(DetailStatusTab, {
      entity: mockEntity,
      isEditing: false,
      editType: "npc",
      editContent: "",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });

    expect(screen.getByText("Outgoing connection:")).toBeTruthy();
    expect(screen.getByText("Incoming connection:")).toBeTruthy();
  });

  it("spells out the past-label asterisk, which has no visible legend", () => {
    (vault as any).entities["target-1"] = {
      id: "target-1",
      title: "Target 1",
      labels: ["past"],
    };

    render(DetailStatusTab, {
      entity: mockEntity,
      isEditing: false,
      editType: "npc",
      editContent: "",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });

    expect(screen.getByText("(past)")).toBeTruthy();

    (vault as any).entities["target-1"] = { id: "target-1", title: "Target 1" };
  });

  it("toggles inline connection form and can cancel or connect", async () => {
    render(DetailStatusTab, {
      entity: mockEntity,
      isEditing: false,
      editType: "npc",
      editContent: "",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });

    // Toggle form on
    const addBtn = screen.getByLabelText("Add new connection");
    await fireEvent.click(addBtn);

    // Verify form fields
    expect(screen.getByRole("button", { name: /^connect$/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^cancel$/i })).toBeTruthy();

    // Fill in target using our MockAutocomplete
    const autocompleteInput = screen.getByTestId("mock-autocomplete");
    await fireEvent.input(autocompleteInput, { target: { value: "Target 1" } });

    // Fill custom label
    const customLabelInput = screen.getByPlaceholderText(
      "e.g. Ally, Rivalling, Secret",
    );
    await fireEvent.input(customLabelInput, {
      target: { value: "Special Friend" },
    });

    // Submit
    const connectBtn = screen.getByRole("button", { name: /^connect$/i });
    await fireEvent.click(connectBtn);

    expect(vault.addConnection).toHaveBeenCalledWith(
      "entity-1",
      "target-1",
      "related_to",
      "Special Friend",
    );
  });

  it("does not render duplicate child connections if already connected directly", () => {
    const testEntity = {
      ...mockEntity,
      connections: [
        { target: "child-entity", type: "friendly", label: "Friend of" },
      ],
    };

    render(DetailStatusTab, {
      entity: testEntity,
      isEditing: false,
      editType: "npc",
      editContent: "",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });

    expect(screen.getByText("Child Entity")).toBeTruthy();
    expect(screen.queryByText("Child")).toBeNull();
  });

  it("clicks establish custom connection button on child row to pre-populate form and connect", async () => {
    const testEntity = {
      ...mockEntity,
    };

    render(DetailStatusTab, {
      entity: testEntity,
      isEditing: false,
      editType: "npc",
      editContent: "",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });

    const establishButtons = screen.getAllByLabelText(
      /^Establish custom connection to /,
    );
    expect(establishButtons.length).toBeGreaterThan(0);

    await fireEvent.click(establishButtons[0]);

    // Verify the connection form is open and has target pre-filled
    expect(screen.getByRole("button", { name: /^connect$/i })).toBeTruthy();
    const autocompleteInput = screen.getByTestId(
      "mock-autocomplete",
    ) as HTMLInputElement;
    expect(autocompleteInput.value).toBe("Child Entity");

    // Submit and assert that vault.addConnection was called with pre-populated child entity ID
    const connectBtn = screen.getByRole("button", { name: /^connect$/i });
    await fireEvent.click(connectBtn);

    expect(vault.addConnection).toHaveBeenCalledWith(
      "entity-1",
      "child-entity",
      "related_to",
      undefined,
    );
  });

  it("renders 'Generate related' button and triggers modal open when clicked", async () => {
    const { modalUIStore } = await import("#lib/stores/ui/modal-ui.svelte.js");
    render(DetailStatusTab, {
      entity: mockEntity,
      isEditing: false,
      editType: "npc",
      editContent: "",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });

    const generateBtn = screen.getByText("Generate related");
    expect(generateBtn).toBeDefined();

    await fireEvent.click(generateBtn);
    expect(modalUIStore.openGeneratorWorkflowForEntity).toHaveBeenCalledWith(
      "entity-1",
    );
  });

  it("hides the 'Generate related' button for guest sessions", async () => {
    const { modalUIStore } = await import("#lib/stores/ui/modal-ui.svelte.js");
    (vault as any).isGuest = true;

    render(DetailStatusTab, {
      entity: mockEntity,
      isEditing: false,
      editType: "npc",
      editContent: "",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });

    expect(screen.queryByText("Generate related")).toBeNull();
    expect(modalUIStore.openGeneratorWorkflowForEntity).not.toHaveBeenCalled();
  });

  it("does not render Guest Character Chat settings in the status tab", () => {
    render(DetailStatusTab, {
      entity: mockEntity,
      isEditing: false,
      editType: "npc",
      editContent: "",
      editLore: "",
      editStartDate: undefined as any,
      editEndDate: undefined as any,
    });

    expect(screen.queryByText("Guest Character Chat")).toBeNull();
  });

  describe("hiding connections", () => {
    const renderTab = (entity = mockEntity) =>
      render(DetailStatusTab, {
        entity,
        isEditing: false,
        editType: "npc",
        editContent: "",
        editLore: "",
        editStartDate: undefined as any,
        editEndDate: undefined as any,
      });

    it("hides an outgoing connection by writing to this entity", async () => {
      renderTab();

      await fireEvent.click(
        screen.getByLabelText("Hide connection to Target 1"),
      );

      expect(vault.setConnectionHidden).toHaveBeenCalledWith(
        "entity-1",
        "target-1",
        "friendly",
        true,
      );
      expect(vault.removeConnection).not.toHaveBeenCalled();
    });

    it("hides an incoming connection by writing to the other entity", async () => {
      renderTab();

      await fireEvent.click(
        screen.getByLabelText("Hide connection to Source 1"),
      );

      expect(vault.setConnectionHidden).toHaveBeenCalledWith(
        "source-1",
        "entity-1",
        "enemy",
        true,
      );
    });

    it("keeps a hidden connection listed, dimmed, with a way to show it", async () => {
      renderTab({
        ...mockEntity,
        connections: [
          {
            target: "target-1",
            type: "friendly",
            label: "Friend of",
            hidden: true,
          },
        ],
      });

      expect(screen.getByText("Target 1")).toBeTruthy();
      expect(screen.queryByLabelText("Hide connection to Target 1")).toBeNull();
      expect(
        screen
          .getByTestId("hidden-connections-bar")
          .textContent?.replace(/\s+/g, " "),
      ).toContain("1 connection is hidden");

      await fireEvent.click(
        screen.getByLabelText("Show connection to Target 1"),
      );
      expect(vault.setConnectionHidden).toHaveBeenCalledWith(
        "entity-1",
        "target-1",
        "friendly",
        false,
      );
    });

    it("shows every hidden connection again from one button", async () => {
      renderTab({
        ...mockEntity,
        connections: [
          { target: "target-1", type: "friendly", hidden: true },
          { target: "target-1", type: "rival", hidden: true },
        ],
      });

      await fireEvent.click(
        screen.getByRole("button", { name: "Show all connections" }),
      );

      expect(vault.setConnectionHidden).toHaveBeenCalledTimes(2);
      expect(vault.setConnectionHidden).toHaveBeenCalledWith(
        "entity-1",
        "target-1",
        "rival",
        false,
      );
    });

    it("shows no hidden notice when nothing is hidden (negative)", () => {
      renderTab();
      expect(screen.queryByTestId("hidden-connections-bar")).toBeNull();
    });

    it("offers no hide or show controls to guests (negative)", () => {
      (vault as any).isGuest = true;
      renderTab({
        ...mockEntity,
        connections: [{ target: "target-1", type: "friendly", hidden: true }],
      });

      expect(screen.queryByLabelText(/^(Hide|Show) connection to /)).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Show all connections" }),
      ).toBeNull();
    });
  });
});
