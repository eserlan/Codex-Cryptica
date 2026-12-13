/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import ZenContent from "./ZenContent.svelte";
import { vault } from "#lib/stores/vault.svelte.js";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    isGuest: false,
    defaultVisibility: "public",
    allEntities: [],
    entities: {},
    inboundConnections: {},
    titleAndAliasIndex: [],
  },
}));

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: {
    activeTheme: { id: "fantasy" },
    jargon: {
      chronicle_header: "Chronicle of Ages",
      lore_header: "Hidden Lore",
    },
  },
}));

vi.mock("#lib/services/RevisionService.svelte.js", () => ({
  revisionService: { pendingDraft: null, isRevising: false },
}));

vi.mock("#lib/components/MarkdownEditor.svelte", () => ({
  default: vi.fn(),
}));

vi.mock(
  "#lib/components/entity-detail/proposals/DetailProposals.svelte",
  () => ({ default: vi.fn() }),
);

const { policy } = vi.hoisted(() => ({ policy: { aiDisabled: false } }));
vi.mock("#lib/stores/ui/discovery-policy.svelte.js", () => ({
  discoveryPolicyStore: policy,
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    openGeneratorWorkflowForEntity: vi.fn(),
    openRevisionDialog: vi.fn(),
  },
}));

const entity = {
  id: "entity-1",
  title: "Zen Source",
  type: "character",
  content: "Main text",
  lore: "Secret lore",
  connections: [],
} as any;

const renderZen = (isEditing = false) =>
  render(ZenContent, {
    entity,
    editState: { isEditing, content: "", lore: "" } as any,
    scrollContainer: undefined,
    onDelete: async () => {},
  });

const follows = (a: Node, b: Node) =>
  !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

afterEach(() => {
  cleanup();
  (vault as any).isGuest = false;
  policy.aiDisabled = false;
});

describe("ZenContent ordering", () => {
  it("reads text, revise, connections, GM notes, then tools", () => {
    renderZen();
    const sections = [
      screen.getByTestId("entity-main-text"),
      screen.getByRole("button", { name: "AI Revise Chronicle and Lore" }),
      screen.getByRole("heading", { name: "Connections" }),
      screen.getByTestId("entity-gm-notes"),
      screen.getByTestId("entity-overview-tools"),
    ];
    for (let i = 1; i < sections.length; i++) {
      expect(follows(sections[i - 1], sections[i])).toBe(true);
    }
  });

  it("offers no AI Revise when AI is turned off", () => {
    policy.aiDisabled = true;
    renderZen();
    expect(
      screen.queryByRole("button", { name: "AI Revise Chronicle and Lore" }),
    ).toBeNull();
    expect(screen.getByTestId("entity-main-text")).toBeTruthy();
  });

  it("puts nothing above the text and has no chronicle heading", () => {
    renderZen();
    const text = screen.getByTestId("entity-main-text");
    const aiRevise = screen.getByRole("button", {
      name: "AI Revise Chronicle and Lore",
    });
    expect(follows(text, aiRevise)).toBe(true);
    for (const heading of screen.queryAllByRole("heading")) {
      expect(heading.textContent).not.toContain("Chronicle of Ages");
    }
  });

  it("shows a guest no GM notes and no tools group", () => {
    (vault as any).isGuest = true;
    renderZen();
    expect(screen.queryByTestId("entity-gm-notes")).toBeNull();
    expect(screen.queryByTestId("entity-overview-tools")).toBeNull();
  });

  it("ends with the phone delete button while editing", () => {
    renderZen(true);
    const remove = screen.getByRole("button", { name: "DELETE ENTITY" });
    expect(follows(screen.getByTestId("entity-main-text"), remove)).toBe(true);
  });

  it("offers a guest no delete button", () => {
    (vault as any).isGuest = true;
    renderZen(true);
    expect(screen.queryByRole("button", { name: "DELETE ENTITY" })).toBeNull();
  });
});
