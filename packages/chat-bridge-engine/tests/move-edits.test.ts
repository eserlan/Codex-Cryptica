import { describe, expect, it, vi } from "vitest";
import { addRevision } from "../src/edits";
import {
  canonicalMoveEditPayload,
  isSubdirectoryBacked,
  NoteMoves,
  parseMoveEdit,
  wouldCreateCycle,
  type CommitMove,
} from "../src/move-edits";

const baseNote = {
  id: "crooked-copper",
  type: "location",
  title: "The Crooked Copper",
  text: "Harbour tavern.",
  gmOnlyLore: "Smuggler cellar below.",
  labels: ["tavern"],
  parentId: "ashford",
};

async function setup(initialParent: string | null = "ashford") {
  const live = {
    id: "crooked-copper",
    type: "location",
    title: "The Crooked Copper",
    aliases: [],
    labels: ["tavern"],
    parentId: initialParent,
    content: "Harbour tavern.",
    lore: "Smuggler cellar below.",
    hidden: false,
  };
  const commit = vi.fn<CommitMove>(async (before, edit) => {
    if (live.parentId !== before.parentId) {
      return { status: "conflict", reason: "stale_revision" };
    }
    const oldParentId = live.parentId;
    live.parentId = edit.newParentId;
    return {
      status: "saved",
      id: live.id,
      oldParentId,
      newParentId: edit.newParentId,
    };
  });
  const moves = new NoteMoves(commit, {
    readNote: async (id) => (id === live.id ? { ...live } : null),
  });
  const { revision } = JSON.parse(
    await addRevision(JSON.stringify({ ...baseNote, parentId: initialParent })),
  );
  const request = {
    id: "crooked-copper",
    newParentId: "winebridge",
    revision,
    requestId: "move-1",
  };
  return { commit, moves, request, live };
}

describe("parseMoveEdit", () => {
  it("accepts a valid move to a normalised parent ID or null", () => {
    expect(
      parseMoveEdit(
        JSON.stringify({
          id: "crooked-copper",
          newParentId: "winebridge",
          revision: "rev-1",
          requestId: "req-1",
        }),
      ),
    ).toEqual({
      id: "crooked-copper",
      newParentId: "winebridge",
      revision: "rev-1",
      requestId: "req-1",
    });

    expect(
      parseMoveEdit(
        JSON.stringify({
          id: "Ashford",
          newParentId: null,
          revision: "rev-1",
          requestId: "req-2",
        }),
      ),
    ).toEqual({
      id: "Ashford",
      newParentId: null,
      revision: "rev-1",
      requestId: "req-2",
    });
  });

  it("rejects missing fields, extra properties, bad keys, non-normalised newParentId, and self-parenting", () => {
    const base = {
      id: "crooked-copper",
      newParentId: "winebridge",
      revision: "rev-1",
      requestId: "req-1",
    };
    const invalidInputs: unknown[] = [
      "not json",
      null,
      [],
      { id: "crooked-copper", revision: "rev-1", requestId: "req-1" },
      { ...base, vault: "other" },
      { ...base, id: "" },
      { ...base, id: " padded " },
      { ...base, id: "bad\nid" },
      { ...base, revision: "x".repeat(301) },
      { ...base, requestId: "bad\0req" },
      { ...base, newParentId: "" },
      { ...base, newParentId: "  winebridge  " },
      { ...base, newParentId: "Winebridge" },
      { ...base, newParentId: "wine\nbridge" },
      { ...base, newParentId: "wine bridge" },
      { ...base, newParentId: 123 },
      { ...base, newParentId: undefined },
      { ...base, newParentId: "crooked-copper" },
      { ...base, id: "Ashford", newParentId: "ashford" },
    ];
    for (const input of invalidInputs) {
      const raw = typeof input === "string" ? input : JSON.stringify(input);
      expect(parseMoveEdit(raw)).toBeNull();
    }
  });
});

describe("canonicalMoveEditPayload", () => {
  it("normalises key order for idempotency", () => {
    const a = parseMoveEdit(
      JSON.stringify({
        requestId: "1",
        newParentId: "winebridge",
        revision: "r",
        id: "crooked-copper",
      }),
    )!;
    const b = parseMoveEdit(
      JSON.stringify({
        id: "crooked-copper",
        newParentId: "winebridge",
        revision: "r",
        requestId: "1",
      }),
    )!;
    expect(canonicalMoveEditPayload(a)).toBe(canonicalMoveEditPayload(b));
  });
});

describe("isSubdirectoryBacked", () => {
  it("identifies subdirectory-backed entries and allows root files", () => {
    expect(isSubdirectoryBacked({ _path: ["ashford", "copper.md"] })).toBe(
      true,
    );
    expect(isSubdirectoryBacked({ filePath: "ashford/copper.md" })).toBe(true);
    expect(isSubdirectoryBacked({ _path: "ashford/copper.md" })).toBe(true);
    expect(
      isSubdirectoryBacked({ _path: ["copper.md"], filePath: "copper.md" }),
    ).toBe(false);
    expect(isSubdirectoryBacked({})).toBe(false);
  });
});

describe("wouldCreateCycle", () => {
  it("detects self, direct, deep, mixed-case, and pre-existing loops while allowing root and external escapes", () => {
    const graph = new Map<string, { parent?: string | null }>([
      ["ashford", {}],
      ["winebridge", { parent: "Ashford" }],
      ["crooked-copper", { parent: "winebridge" }],
      ["tavern-cellar", { parent: "crooked-copper" }],
      ["loop-a", { parent: "loop-b" }],
      ["loop-b", { parent: "loop-a" }],
      ["external", {}],
    ]);

    // Root move never creates a cycle, even for a node in a pre-existing loop.
    expect(wouldCreateCycle("crooked-copper", null, graph)).toBe(false);
    expect(wouldCreateCycle("loop-a", null, graph)).toBe(false);

    // Self and direct/deep cycles.
    expect(wouldCreateCycle("Ashford", "ashford", graph)).toBe(true);
    expect(wouldCreateCycle("ashford", "winebridge", graph)).toBe(true);
    expect(wouldCreateCycle("ashford", "tavern-cellar", graph)).toBe(true);
    expect(wouldCreateCycle("crooked-copper", "tavern-cellar", graph)).toBe(
      true,
    );

    // Valid non-cyclic moves.
    expect(wouldCreateCycle("tavern-cellar", "ashford", graph)).toBe(false);
    expect(wouldCreateCycle("crooked-copper", "external", graph)).toBe(false);

    // Pre-existing loop terminates cleanly and permits escaping to external parent.
    expect(wouldCreateCycle("loop-a", "loop-b", graph)).toBe(true);
    expect(wouldCreateCycle("crooked-copper", "loop-a", graph)).toBe(true);
    expect(wouldCreateCycle("loop-a", "external", graph)).toBe(false);
  });

  it("checks deep 450-entity mixed-case chains without quadratic rescans", () => {
    const deep: Record<string, { parent?: string | null }> = {
      Node_0: {},
    };
    for (let i = 1; i < 450; i++) {
      deep[`Node_${i}`] = { parent: `node-${i - 1}` };
    }
    const startedAt = performance.now();
    expect(wouldCreateCycle("Node_0", "node-449", deep)).toBe(true);
    expect(wouldCreateCycle("Node_449", "node-0", deep)).toBe(false);
    expect(performance.now() - startedAt).toBeLessThan(100);
  });
});

describe("NoteMoves", () => {
  it("binds a single-use revision and replays identical payloads across key order", async () => {
    const { commit, moves, request } = await setup();
    const first = moves.apply(JSON.stringify(request), () => true);
    const second = moves.apply(
      JSON.stringify({
        requestId: request.requestId,
        revision: request.revision,
        newParentId: request.newParentId,
        id: request.id,
      }),
      () => true,
    );
    expect(await Promise.all([first, second])).toEqual([
      JSON.stringify({
        status: "saved",
        id: "crooked-copper",
        oldParentId: "ashford",
        newParentId: "winebridge",
      }),
      JSON.stringify({
        status: "saved",
        id: "crooked-copper",
        oldParentId: "ashford",
        newParentId: "winebridge",
      }),
    ]);
    expect(commit).toHaveBeenCalledTimes(1);

    // Same requestId with different payload conflicts.
    expect(
      JSON.parse(
        await moves.apply(
          JSON.stringify({ ...request, newParentId: null }),
          () => true,
        ),
      ),
    ).toEqual({ status: "conflict" });

    // New requestId with stale revision conflicts.
    expect(
      JSON.parse(
        await moves.apply(
          JSON.stringify({
            ...request,
            requestId: "move-2",
            newParentId: null,
          }),
          () => true,
        ),
      ),
    ).toEqual({ status: "conflict", reason: "stale_revision" });
  });

  it("handles no-op moves, self-parent refusal, missing entity, retryable outcomes, revocation, and thrown errors", async () => {
    const { commit, moves, request, live } = await setup();
    expect(
      JSON.parse(await moves.apply(JSON.stringify(request), () => false)),
    ).toEqual({ status: "unavailable" });
    expect(
      JSON.parse(
        await moves.apply(
          JSON.stringify({ ...request, newParentId: "crooked-copper" }),
          () => true,
        ),
      ),
    ).toEqual({ status: "invalid", reason: "self_parent" });
    expect(
      JSON.parse(
        await moves.apply(
          JSON.stringify({ ...request, newParentId: "Winebridge" }),
          () => true,
        ),
      ),
    ).toEqual({ status: "invalid" });
    expect(commit).not.toHaveBeenCalled();

    // Missing entity.
    expect(
      JSON.parse(
        await moves.apply(
          JSON.stringify({ ...request, id: "missing", requestId: "m-miss" }),
          () => true,
        ),
      ),
    ).toEqual({ status: "invalid", reason: "missing_entity" });

    // Retryable editing outcome is forgotten from Receipts.
    commit.mockResolvedValueOnce({ status: "editing" });
    expect(
      JSON.parse(await moves.apply(JSON.stringify(request), () => true)),
    ).toEqual({ status: "editing" });

    // No-op move (moving to current parent) succeeds cleanly.
    expect(
      JSON.parse(
        await moves.apply(
          JSON.stringify({ ...request, newParentId: "ashford" }),
          () => true,
        ),
      ),
    ).toEqual({
      status: "saved",
      id: "crooked-copper",
      oldParentId: "ashford",
      newParentId: "ashford",
    });

    // Thrown error returns unknown and is retained in Receipts.
    const broken = await setup();
    broken.commit.mockRejectedValueOnce(new Error("disk"));
    expect(
      JSON.parse(
        await broken.moves.apply(JSON.stringify(broken.request), () => true),
      ),
    ).toEqual({ status: "unknown" });
    expect(
      JSON.parse(
        await broken.moves.apply(JSON.stringify(broken.request), () => true),
      ),
    ).toEqual({ status: "unknown" });
    expect(broken.commit).toHaveBeenCalledOnce();

    // Parent drift on live note conflicts before commit.
    const drifted = await setup();
    drifted.live.parentId = "other";
    expect(
      JSON.parse(
        await drifted.moves.apply(JSON.stringify(drifted.request), () => true),
      ),
    ).toEqual({ status: "conflict", reason: "stale_revision" });
    expect(drifted.commit).not.toHaveBeenCalled();
    expect(live.id).toBe("crooked-copper");
  });
});
