/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import {
  setRelationshipRevealConfirmed,
  type CCImportSession,
} from "@codex/importer";
import CCImportReview from "./CCImportReview.svelte";
import ImportItemPrivacy from "./ImportItemPrivacy.svelte";
import ImportLinkPrivacy from "./ImportLinkPrivacy.svelte";

const baseSession: CCImportSession = {
  id: "session-1",
  sourceSystem: "scabard",
  sourceLabel: "Scabard Campaign 42",
  items: [
    {
      draft: {
        sourceId: "hero-1",
        title: "Valeria",
        content: "Content",
        labels: ["assassin"],
      },
      resolvedType: "note",
      typeFallback: true,
      sourceRef: "scabard:item:hero-1",
      match: { entityId: "existing-1" },
      decision: "include",
      matchDecision: "skip",
    },
    {
      draft: {
        sourceId: "town-1",
        title: "Moon Harbor",
        content: "Harbor",
        sourceType: "place",
        labels: ["port"],
      },
      resolvedType: "location",
      typeFallback: false,
      sourceRef: "scabard:place:town-1",
      match: null,
      decision: "include",
    },
  ],
  relationships: [
    {
      draft: {
        fromRef: "hero-1",
        toRef: "town-1",
        type: "located_in",
        label: "Located In",
      },
      status: "unresolved",
      reason: "Checked on import",
    },
  ],
  assets: [
    {
      draft: {
        id: "asset-1",
        originalName: "map.png",
        mimeType: "image/png",
        placementRef: "map.png",
      },
      eligible: false,
      skipReason: "No bytes provided",
    },
  ],
  warnings: [
    {
      code: "TYPE_FALLBACK",
      message: "Used default type",
      ref: "scabard:item:hero-1",
    },
  ],
};

describe("CCImportReview", () => {
  it("renders session summary and row content", () => {
    render(CCImportReview, {
      session: baseSession,
      onItemDecisionChange: vi.fn(),
      onMatchDecisionChange: vi.fn(),
      onItemTypeChange: vi.fn(),
      onCommit: vi.fn(),
      onCancel: vi.fn(),
    });

    expect(screen.getByText("Scabard Campaign 42")).toBeTruthy();
    expect(screen.getByText("Found entities")).toBeTruthy();
    expect(screen.getByText("Found links")).toBeTruthy();
    expect(screen.getByText("Valeria")).toBeTruthy();
    expect(screen.getByText("Moon Harbor")).toBeTruthy();
    expect(screen.getByText("1 relationship found.")).toBeTruthy();
    expect(screen.getByText(/Type fallback/)).toBeTruthy();
    expect(screen.getByText("No bytes provided")).toBeTruthy();
  });

  it("renders repeated CIF warnings for the same entity without duplicate Svelte keys", () => {
    const session: CCImportSession = {
      ...baseSession,
      sourceSystem: "cif",
      warnings: [
        {
          code: "cif.asset-extra-image-ref",
          ref: "notes/session-01",
          message: "Image B was skipped",
        },
        {
          code: "cif.asset-extra-image-ref",
          ref: "notes/session-01",
          message: "Image C was skipped",
        },
        {
          code: "cif.asset-extra-image-ref",
          ref: "notes/session-01",
          message: "Image C was skipped",
        },
      ],
    };

    render(CCImportReview, {
      session,
      onItemDecisionChange: vi.fn(),
      onMatchDecisionChange: vi.fn(),
      onItemTypeChange: vi.fn(),
      onCommit: vi.fn(),
      onCancel: vi.fn(),
    });

    expect(screen.getByText("Image B was skipped")).toBeTruthy();
    expect(screen.getAllByText("Image C was skipped")).toHaveLength(2);
  });

  it("emits include or ignore decisions", async () => {
    const onItemDecisionChange = vi.fn();

    render(CCImportReview, {
      session: baseSession,
      onItemDecisionChange,
      onMatchDecisionChange: vi.fn(),
      onItemTypeChange: vi.fn(),
      onCommit: vi.fn(),
      onCancel: vi.fn(),
    });

    await fireEvent.click(screen.getByLabelText("Include Valeria"));

    expect(onItemDecisionChange).toHaveBeenCalledWith("hero-1", "ignore");
  });

  it("emits match decision changes", async () => {
    const onMatchDecisionChange = vi.fn();

    render(CCImportReview, {
      session: baseSession,
      onItemDecisionChange: vi.fn(),
      onMatchDecisionChange,
      onItemTypeChange: vi.fn(),
      onCommit: vi.fn(),
      onCancel: vi.fn(),
    });

    await fireEvent.click(screen.getByRole("button", { name: "update" }));

    expect(onMatchDecisionChange).toHaveBeenCalledWith("hero-1", "update");
  });

  it("emits a type change when the user picks a different category", async () => {
    const onItemTypeChange = vi.fn();

    render(CCImportReview, {
      session: baseSession,
      onItemDecisionChange: vi.fn(),
      onMatchDecisionChange: vi.fn(),
      onItemTypeChange,
      onCommit: vi.fn(),
      onCancel: vi.fn(),
    });

    const select = screen.getByLabelText("Type for Valeria");
    await fireEvent.change(select, { target: { value: "character" } });

    expect(onItemTypeChange).toHaveBeenCalledWith("hero-1", "character");
  });

  it("doesn't offer links that start from a skipped entry", () => {
    const setup = (matchDecision: "skip" | "update") => {
      const item = {
        ...baseSession.items[0],
        decision: "include" as const,
        match: { entityId: "existing" },
        matchDecision,
      };
      return render(CCImportReview, {
        session: {
          ...baseSession,
          items: [item],
          relationships: [
            {
              status: "resolved" as const,
              draft: { fromRef: item.sourceRef, toRef: "x", type: "knows" },
            },
          ],
          assets: [],
        },
        onItemDecisionChange: vi.fn(),
        onMatchDecisionChange: vi.fn(),
        onItemTypeChange: vi.fn(),
        onCommit: vi.fn(),
        onCancel: vi.fn(),
      });
    };
    const { unmount } = setup("skip");
    expect(screen.getByText(/new ones won't be added/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Import Links/i })).toBeNull();
    unmount();
    setup("update");
    expect(screen.queryByText(/new ones won't be added/)).toBeNull();
    expect(screen.getByRole("button", { name: /Import 1/i })).toHaveProperty(
      "disabled",
      false,
    );
  });

  it("disables commit when nothing actionable remains", () => {
    const session: CCImportSession = {
      ...baseSession,
      items: [
        {
          ...baseSession.items[0],
          decision: "ignore",
          matchDecision: "skip",
        },
      ],
      relationships: [],
      assets: [],
    };

    render(CCImportReview, {
      session,
      onItemDecisionChange: vi.fn(),
      onMatchDecisionChange: vi.fn(),
      onItemTypeChange: vi.fn(),
      onCommit: vi.fn(),
      onCancel: vi.fn(),
    });

    expect(
      screen.getByRole("button", { name: /Import Assets/i }),
    ).toHaveProperty("disabled", true);
  });
});

describe("CCImportReview — matched-item field diff (T021/FR-015)", () => {
  it("renders a current-vs-package diff only for changed fields, from PreviewItem.existing", () => {
    const session: CCImportSession = {
      ...baseSession,
      items: [
        {
          draft: {
            sourceId: "hero-1",
            title: "Valeria the Bold",
            content: "New summary",
            labels: [],
          },
          resolvedType: "character",
          typeFallback: false,
          sourceRef: "cif:entity:tool:world:hero-1",
          match: { entityId: "existing-1" },
          decision: "include",
          matchDecision: "update",
          existing: {
            title: "Valeria",
            content: "Old summary",
            type: "character",
          },
        },
      ],
      relationships: [],
      assets: [],
      warnings: [],
    };

    render(CCImportReview, {
      session,
      onItemDecisionChange: vi.fn(),
      onMatchDecisionChange: vi.fn(),
      onItemTypeChange: vi.fn(),
      onCommit: vi.fn(),
      onCancel: vi.fn(),
    });

    expect(
      document.querySelector(
        '[data-testid="cif-review-diff-cif:entity:tool:world:hero-1"]',
      ),
    ).toBeTruthy();
    expect(screen.getByText("Valeria")).toBeTruthy();
    expect(screen.getByText("Old summary")).toBeTruthy();
    expect(screen.getByText("New summary")).toBeTruthy();
  });

  it("renders no diff block for a matched item with no field changes", () => {
    const session: CCImportSession = {
      ...baseSession,
      items: [
        {
          draft: {
            sourceId: "hero-1",
            title: "Valeria",
            content: "Same",
            labels: [],
          },
          resolvedType: "character",
          typeFallback: false,
          sourceRef: "cif:entity:tool:world:hero-1",
          match: { entityId: "existing-1" },
          decision: "include",
          matchDecision: "skip",
          existing: {
            title: "Valeria",
            content: "Same",
            type: "character",
          },
        },
      ],
      relationships: [],
      assets: [],
      warnings: [],
    };

    render(CCImportReview, {
      session,
      onItemDecisionChange: vi.fn(),
      onMatchDecisionChange: vi.fn(),
      onItemTypeChange: vi.fn(),
      onCommit: vi.fn(),
      onCancel: vi.fn(),
    });

    expect(
      document.querySelector(
        '[data-testid="cif-review-diff-cif:entity:tool:world:hero-1"]',
      ),
    ).toBeNull();
  });
});

describe("CCImportReview privacy (#6679)", () => {
  const ref = "scabard:item:hero-1";
  const [hero, town] = baseSession.items;

  function setup(
    matchDecision: "skip" | "update" | "create",
    extra: Record<string, unknown> = {},
  ) {
    const handlers = {
      onItemDecisionChange: vi.fn(),
      onMatchDecisionChange: vi.fn(),
      onItemTypeChange: vi.fn(),
      onPrivacyChangeConfirm: vi.fn(),
      onLinkRevealConfirm: vi.fn(),
      onCommit: vi.fn(),
      onCancel: vi.fn(),
    };
    const session: CCImportSession = {
      ...baseSession,
      items: [
        {
          ...hero,
          matchDecision,
          existing: {
            title: "Valeria",
            content: "Content",
            type: "note",
            labels: ["assassin"],
            lore: "My notes",
          },
          privacyChanges: ["reveal", "replace-gm-notes"],
        },
        {
          ...town,
          draft: { ...town.draft, visibility: "hidden", lore: "Smugglers" },
        },
      ],
      relationships: [
        {
          draft: {
            fromRef: ref,
            toRef: town.sourceRef,
            type: "knows",
            label: "Old debt",
            visibility: "visible",
          },
          status: "unresolved",
          reveals: true,
        },
      ],
    };
    render(CCImportReview, { session, ...handlers, ...extra });
    return handlers;
  }

  it("marks hidden entries and GM Notes", () => {
    setup("skip");
    expect(screen.getByText("Hidden from players")).toBeTruthy();
    // The new entry's notes, and the ones the skipped entry already has.
    expect(screen.getAllByText("Has GM Notes")).toHaveLength(2);
  });

  it.each([
    ["update", 1],
    ["skip", 1],
    ["create", 0],
  ] as const)(
    "marks private content the vault keeps on %s",
    (matchDecision, count) => {
      const { visibility: _v, lore: _l, ...draft } = hero.draft;
      const existing = {
        title: "Valeria",
        content: "",
        type: "character",
        lore: "Secret",
        visibility: "hidden" as const,
      };
      const item = {
        ...hero,
        draft: { ...draft, labels: [] },
        match: { entityId: "existing" },
        matchDecision,
        existing,
      };
      render(ImportItemPrivacy, { item });
      expect(screen.queryAllByText("Hidden from players")).toHaveLength(count);
      expect(screen.queryAllByText("Has GM Notes")).toHaveLength(count);
    },
  );

  it.each<[string, { labels?: string[]; tags?: string[] }]>([
    ["stored hidden label", { labels: ["hidden"] }],
    ["stored legacy hidden tag", { tags: ["hidden"] }],
  ])("marks entry as hidden when update retains %s", (_what, retained) => {
    const { visibility: _v, lore: _l, ...draft } = hero.draft;
    const baseItem = {
      ...hero,
      draft: { ...draft, labels: [] },
      match: { entityId: "existing" },
      existing: {
        title: "Valeria",
        content: "",
        type: "character",
        ...retained,
      },
    };
    const { unmount } = render(ImportItemPrivacy, {
      item: { ...baseItem, matchDecision: "update" },
    });
    expect(screen.getByText("Hidden from players")).toBeTruthy();
    unmount();

    render(ImportItemPrivacy, {
      item: { ...baseItem, matchDecision: "create" },
    });
    expect(screen.queryByText("Hidden from players")).toBeNull();
  });

  it("keeps retained hidden and GM Notes markers until their changes are confirmed", () => {
    const item = {
      ...hero,
      draft: {
        ...hero.draft,
        visibility: "visible" as const,
        lore: "",
        labels: [],
      },
      match: { entityId: "existing" },
      matchDecision: "update" as const,
      existing: {
        title: "Valeria",
        content: "",
        type: "character",
        visibility: "hidden" as const,
        labels: ["hidden"],
        lore: "Secret",
      },
      privacyChanges: ["reveal", "clear-gm-notes"] as (
        | "reveal"
        | "clear-gm-notes"
      )[],
    };

    const { unmount } = render(ImportItemPrivacy, { item });
    expect(screen.getByText("Hidden from players")).toBeTruthy();
    expect(screen.getByText("Has GM Notes")).toBeTruthy();
    unmount();

    render(ImportItemPrivacy, {
      item: { ...item, confirmedPrivacyChanges: ["reveal", "clear-gm-notes"] },
    });
    expect(screen.queryByText("Hidden from players")).toBeNull();
    expect(screen.queryByText("Has GM Notes")).toBeNull();
  });

  it("counts stored hidden links even when the file omits link visibility or reveal is unconfirmed", async () => {
    const relationships = [
      {
        draft: { fromRef: ref, toRef: town.sourceRef, type: "knows" },
        status: "unresolved" as const,
        stored: "same" as const,
        storedHidden: true,
      },
      {
        draft: {
          fromRef: ref,
          toRef: town.sourceRef,
          type: "parent_of",
          visibility: "visible" as const,
        },
        status: "unresolved" as const,
        stored: "differs" as const,
        reveals: true,
        storedHidden: true,
      },
    ];
    const base = {
      ...baseSession,
      items: [{ ...hero, matchDecision: "update" as const }, town],
      relationships,
    };

    const { rerender } = render(ImportLinkPrivacy, { session: base });
    expect(screen.getByText("2 hidden from players.")).toBeTruthy();

    await rerender({
      session: setRelationshipRevealConfirmed(base, 1, true),
    });
    expect(screen.getByText("1 hidden from players.")).toBeTruthy();

    await rerender({
      session: {
        ...base,
        items: [{ ...hero, matchDecision: "create" as const }, town],
      },
    });
    expect(screen.queryByText(/hidden from players\./)).toBeNull();
  });

  it("describes a skipped entry as it is in the vault, not as in the file", () => {
    const item = {
      ...hero,
      match: { entityId: "existing" },
      matchDecision: "skip" as const,
    };
    const vault = { title: "Valeria", content: "", type: "character" };
    const secret = { visibility: "hidden" as const, lore: "Secret" };
    const open = { visibility: "visible" as const, lore: "" };
    const { unmount } = render(ImportItemPrivacy, {
      item: {
        ...item,
        draft: { ...hero.draft, labels: [], ...open },
        existing: { ...vault, ...secret },
      },
    });
    expect(screen.getByText("Hidden from players")).toBeTruthy();
    expect(screen.getByText("Has GM Notes")).toBeTruthy();
    unmount();

    render(ImportItemPrivacy, {
      item: {
        ...item,
        draft: { ...hero.draft, labels: [], ...secret },
        existing: { ...vault, ...open },
      },
    });
    expect(screen.queryByText("Hidden from players")).toBeNull();
    expect(screen.queryByText("Has GM Notes")).toBeNull();
  });

  it("counts a skipped entry's links as they are in the vault", () => {
    const link = (type: string, extra: object) => ({
      draft: { fromRef: ref, toRef: "t:1", type, ...extra },
      status: "unresolved" as const,
    });
    const session: CCImportSession = {
      ...baseSession,
      items: [{ ...hero, matchDecision: "skip" as const }],
      relationships: [
        link("not in the vault", { visibility: "hidden" }),
        { ...link("shown by the file", {}), storedHidden: true, reveals: true },
      ],
    };
    render(ImportLinkPrivacy, { session });
    expect(screen.getByText("1 hidden from players.")).toBeTruthy();
  });

  it("doesn't go through every link again when one is ticked", async () => {
    const total = 5000;
    let reads = 0;
    const relationships = Array.from({ length: total }, (_, i) => ({
      get draft() {
        reads++;
        return {
          fromRef: ref,
          toRef: `t:${i}`,
          type: "knows",
          visibility: "visible" as const,
        };
      },
      status: "unresolved" as const,
      reveals: true,
      storedHidden: true,
    }));
    const session: CCImportSession = {
      ...baseSession,
      items: [{ ...hero, matchDecision: "update" as const }],
      relationships,
    };
    const { rerender } = render(ImportLinkPrivacy, { session });
    expect(screen.getByText("5000 hidden from players.")).toBeTruthy();

    reads = 0;
    await rerender({
      session: setRelationshipRevealConfirmed(session, 7, true),
    });
    expect(screen.getByText("4999 hidden from players.")).toBeTruthy();
    expect(reads).toBeLessThan(500);
  });

  it("asks for each private change, unticked, when updating", async () => {
    const handlers = setup("update");
    const reveal = screen.getByLabelText<HTMLInputElement>(
      "Show this entry to players: Valeria",
    );
    expect(reveal.checked).toBe(false);
    await fireEvent.click(reveal);
    expect(handlers.onPrivacyChangeConfirm).toHaveBeenCalledWith(
      ref,
      "reveal",
      true,
    );

    const link = "Valeria → Moon Harbor (Old debt)";
    await fireEvent.click(screen.getByLabelText(link));
    expect(handlers.onLinkRevealConfirm).toHaveBeenCalledWith(0, true);
  });

  it("pages many hidden links and keeps every one reachable", async () => {
    const total = 1050;
    const relationships = Array.from({ length: total }, (_, i) => ({
      draft: { fromRef: ref, toRef: `t:${i}`, type: `link ${i}` },
      status: "unresolved" as const,
      reveals: true,
    }));
    const session: CCImportSession = {
      ...baseSession,
      items: [{ ...hero, matchDecision: "update" as const }],
      relationships,
    };
    let current = session;
    const onConfirm = async (index: number, confirmed: boolean) => {
      current = setRelationshipRevealConfirmed(current, index, confirmed);
      await rerender({ session: current });
    };
    const { rerender } = render(ImportLinkPrivacy, { session, onConfirm });
    const boxes = () => screen.queryAllByRole("checkbox");
    const button = (name: string) =>
      screen.getByRole<HTMLButtonElement>("button", { name });
    expect(boxes()).toHaveLength(100);
    expect(button("Previous").disabled).toBe(true);

    while (!button("Next").disabled) {
      await fireEvent.click(button("Next"));
      expect(boxes().length).toBeLessThanOrEqual(100);
    }
    expect(screen.getByText("1001–1050 of 1050")).toBeTruthy();
    await fireEvent.click(boxes().at(-1)!);
    expect(current.confirmedReveals).toEqual(new Set([total - 1]));
    expect(current.relationships).toBe(relationships);

    await fireEvent.click(button("Previous"));
    await fireEvent.click(button("Next"));
    expect((boxes().at(-1) as HTMLInputElement).checked).toBe(true);
    await fireEvent.click(boxes().at(-1)!);
    expect(current.confirmedReveals).toEqual(new Set());

    await rerender({
      session: { ...session, relationships: relationships.slice(0, 150) },
    });
    expect(screen.getByText("101–150 of 150")).toBeTruthy();
  });

  it("offers a link that starts from an entry outside the file", () => {
    const relationships = [
      {
        draft: { fromRef: "t:old", toRef: ref, type: "knows" },
        status: "unresolved" as const,
        reveals: true,
      },
    ];
    render(ImportLinkPrivacy, {
      session: { ...baseSession, items: [hero], relationships },
    });
    expect(screen.getByLabelText("t:old → Valeria (knows)")).toBeTruthy();
  });

  it("asks about hidden links when creating a second copy", async () => {
    const handlers = setup("create");
    const link = screen.getByLabelText("Valeria → Moon Harbor (Old debt)");
    await fireEvent.click(link);
    expect(handlers.onLinkRevealConfirm).toHaveBeenCalledWith(0, true);
  });

  it.each(["include", "ignore"] as const)(
    "only offers a link when its other entry is imported (%s)",
    (decision) => {
      const relationships = [
        {
          draft: { fromRef: ref, toRef: town.sourceRef, type: "knows" },
          status: "unresolved" as const,
          reveals: true,
        },
      ];
      const items = [
        { ...hero, matchDecision: "update" as const },
        { ...town, decision },
      ];
      render(ImportLinkPrivacy, {
        session: { ...baseSession, items, relationships },
      });
      expect(screen.queryAllByRole("checkbox")).toHaveLength(
        decision === "include" ? 1 : 0,
      );
    },
  );

  it("asks nothing for an entry that is skipped", () => {
    setup("skip");
    expect(screen.queryByText(/Confirm changes/)).toBeNull();
    expect(screen.queryByText(/Show hidden links/)).toBeNull();
  });

  it("doesn't claim GM Notes will be emptied when the file has none", () => {
    setup("update");
    expect(screen.queryByText("GM Notes:")).toBeNull();
  });

  it("explains that a vault hiding by default still hides", () => {
    render(CCImportReview, {
      session: {
        ...baseSession,
        items: [{ ...hero, draft: { ...hero.draft, visibility: "visible" } }],
      },
      hiddenByDefault: true,
      onItemDecisionChange: vi.fn(),
      onMatchDecisionChange: vi.fn(),
      onItemTypeChange: vi.fn(),
      onCommit: vi.fn(),
      onCancel: vi.fn(),
    });
    expect(screen.getByText(/hides entries from players/)).toBeTruthy();
  });
});
