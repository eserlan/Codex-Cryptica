import { describe, expect, it, vi } from "vitest";
import { addRevision } from "../src/edits";
import {
  applyLabelMutation,
  canonicalLabelEditPayload,
  MAX_LABEL_MUTATION_ITEMS,
  NoteLabelEdits,
  parseLabelEdit,
  type CommitLabels,
} from "../src/label-edits";

const note = {
  id: "voice",
  type: "note",
  title: "Voice",
  text: "Intro",
  gmOnlyLore: "Secret",
  labels: ["guide", "canon"],
};

async function setup(initialLabels: string[] = ["guide", "canon"]) {
  const live = {
    id: "voice",
    type: "note",
    title: "Voice",
    aliases: [],
    labels: [...initialLabels],
    parentId: null as string | null,
    content: "Intro",
    lore: "Secret",
    hidden: false,
  };
  const commit = vi.fn<CommitLabels>(async (before, edit) => {
    if (
      JSON.stringify(live.labels.map((l) => l.trim().toLowerCase())) !==
      JSON.stringify(before.labels)
    ) {
      return { status: "conflict" };
    }
    live.labels = applyLabelMutation(live.labels, edit);
    return { status: "saved", id: live.id, labels: live.labels };
  });
  const edits = new NoteLabelEdits(commit, {
    readNote: async (id) => (id === live.id ? { ...live } : null),
  });
  const { revision } = JSON.parse(
    await addRevision(JSON.stringify({ ...note, labels: initialLabels })),
  );
  const request = {
    id: "voice",
    revision,
    requestId: "lbl-1",
    add: ["Publishing"],
    remove: ["canon"],
  };
  return { commit, edits, request, live };
}

describe("parseLabelEdit", () => {
  it("accepts add-only, remove-only, and add+remove edits while normalising and deduplicating", () => {
    expect(
      parseLabelEdit(
        JSON.stringify({
          id: "voice",
          revision: "rev-1",
          requestId: "req-1",
          add: ["  Publishing ", "publishing", "World-Building"],
        }),
      ),
    ).toEqual({
      id: "voice",
      revision: "rev-1",
      requestId: "req-1",
      add: ["publishing", "world-building"],
    });

    expect(
      parseLabelEdit(
        JSON.stringify({
          id: "voice",
          revision: "rev-1",
          requestId: "req-2",
          add: [],
          remove: [" Old ", "old"],
        }),
      ),
    ).toEqual({
      id: "voice",
      revision: "rev-1",
      requestId: "req-2",
      remove: ["old"],
    });

    expect(
      parseLabelEdit(
        JSON.stringify({
          id: "voice",
          revision: "rev-1",
          requestId: "req-3",
          add: ["Hidden"],
          remove: ["Revealed"],
        }),
      ),
    ).toEqual({
      id: "voice",
      revision: "rev-1",
      requestId: "req-3",
      add: ["hidden"],
      remove: ["revealed"],
    });
  });

  it("rejects empty mutations, overlaps after normalisation, extra properties, and invalid labels or keys", () => {
    const base = { id: "voice", revision: "rev-1", requestId: "req-1" };
    const invalidInputs: unknown[] = [
      "not json",
      null,
      [],
      base,
      { ...base, add: [] },
      { ...base, remove: [] },
      { ...base, add: [], remove: [] },
      { ...base, add: ["Publishing"], remove: [" publishing "] },
      { ...base, add: ["ok"], vault: "other" },
      { ...base, id: "", add: ["ok"] },
      { ...base, id: " padded ", add: ["ok"] },
      { ...base, requestId: "bad\nid", add: ["ok"] },
      { ...base, revision: "x".repeat(301), add: ["ok"] },
      { ...base, add: "not-an-array" },
      { ...base, remove: null },
      { ...base, add: [""] },
      { ...base, add: ["   "] },
      { ...base, add: [123] },
      { ...base, add: ["ok", "bad\nlabel"] },
      { ...base, remove: ["bad\rlabel"] },
      { ...base, add: ["bad\0label"] },
      { ...base, add: ["x".repeat(65)] },
      {
        ...base,
        add: Array.from(
          { length: MAX_LABEL_MUTATION_ITEMS + 1 },
          (_, i) => `l-${i}`,
        ),
      },
    ];
    for (const input of invalidInputs) {
      const raw = typeof input === "string" ? input : JSON.stringify(input);
      expect(parseLabelEdit(raw)).toBeNull();
    }
  });
});

describe("applyLabelMutation", () => {
  it("preserves unrelated labels, lowercases, deduplicates, and supports hidden/revealed and no-ops", () => {
    expect(
      applyLabelMutation(["Guide", "guide", "Canon"], {
        add: ["Publishing", "guide"],
        remove: ["canon", "missing"],
      }),
    ).toEqual(["guide", "publishing"]);

    expect(
      applyLabelMutation(["guide"], {
        add: ["Hidden", "Revealed"],
      }),
    ).toEqual(["guide", "hidden", "revealed"]);

    expect(
      applyLabelMutation(["guide", "hidden"], {
        remove: ["HIDDEN"],
      }),
    ).toEqual(["guide"]);
  });
});

describe("canonicalLabelEditPayload", () => {
  it("normalises order and casing for idempotency comparisons", () => {
    const a = parseLabelEdit(
      JSON.stringify({
        id: "voice",
        revision: "r",
        requestId: "1",
        add: ["Beta", "Alpha"],
        remove: ["Zeta", "Gamma"],
      }),
    )!;
    const b = parseLabelEdit(
      JSON.stringify({
        id: "voice",
        revision: "r",
        requestId: "1",
        add: ["alpha", "BETA"],
        remove: ["gamma", "zeta"],
      }),
    )!;
    expect(canonicalLabelEditPayload(a)).toBe(canonicalLabelEditPayload(b));
  });
});

describe("NoteLabelEdits", () => {
  it("binds a single-use revision and replays equivalent mixed-case/reordered requests", async () => {
    const { commit, edits, request } = await setup();
    const first = edits.apply(JSON.stringify(request), () => true);
    const second = edits.apply(
      JSON.stringify({
        ...request,
        add: [" publishing "],
        remove: ["CANON"],
      }),
      () => true,
    );
    expect(await Promise.all([first, second])).toEqual([
      JSON.stringify({
        status: "saved",
        id: "voice",
        labels: ["guide", "publishing"],
      }),
      JSON.stringify({
        status: "saved",
        id: "voice",
        labels: ["guide", "publishing"],
      }),
    ]);
    expect(commit).toHaveBeenCalledTimes(1);

    // Same requestId with different payload conflicts.
    expect(
      JSON.parse(
        await edits.apply(
          JSON.stringify({ ...request, add: ["other"] }),
          () => true,
        ),
      ),
    ).toEqual({ status: "conflict" });

    // New requestId with stale revision conflicts.
    expect(
      JSON.parse(
        await edits.apply(
          JSON.stringify({ ...request, requestId: "lbl-2", add: ["other"] }),
          () => true,
        ),
      ),
    ).toEqual({ status: "conflict" });
  });

  it("forgets retryable non-mutating outcomes, keeps unknown errors, and refuses revocation", async () => {
    const { commit, edits, request } = await setup();
    expect(
      JSON.parse(await edits.apply(JSON.stringify(request), () => false)),
    ).toEqual({ status: "unavailable" });
    expect(
      JSON.parse(
        await edits.apply(
          JSON.stringify({ ...request, add: [], remove: [] }),
          () => true,
        ),
      ),
    ).toEqual({ status: "invalid" });
    expect(commit).not.toHaveBeenCalled();

    commit.mockResolvedValueOnce({ status: "editing" });
    expect(
      JSON.parse(await edits.apply(JSON.stringify(request), () => true)),
    ).toEqual({ status: "editing" });
    expect(
      JSON.parse(await edits.apply(JSON.stringify(request), () => true)),
    ).toEqual({
      status: "saved",
      id: "voice",
      labels: ["guide", "publishing"],
    });
    expect(commit).toHaveBeenCalledTimes(2);

    const broken = await setup();
    broken.commit.mockRejectedValueOnce(new Error("disk"));
    expect(
      JSON.parse(
        await broken.edits.apply(JSON.stringify(broken.request), () => true),
      ),
    ).toEqual({ status: "unknown" });
    expect(
      JSON.parse(
        await broken.edits.apply(JSON.stringify(broken.request), () => true),
      ),
    ).toEqual({ status: "unknown" });
    expect(broken.commit).toHaveBeenCalledOnce();
  });

  it("conflicts when parentId drifts and canonicalises mixed-case legacy parentId", async () => {
    const drifted = await setup();
    drifted.live.parentId = "winebridge";
    expect(
      JSON.parse(
        await drifted.edits.apply(JSON.stringify(drifted.request), () => true),
      ),
    ).toEqual({ status: "conflict" });
    expect(drifted.commit).not.toHaveBeenCalled();

    const legacy = await setup();
    legacy.live.parentId = "Ashford";
    const { revision: childRev } = JSON.parse(
      await addRevision(
        JSON.stringify({
          ...note,
          labels: ["guide", "canon"],
          parentId: "ashford",
        }),
      ),
    );
    expect(
      JSON.parse(
        await legacy.edits.apply(
          JSON.stringify({
            ...legacy.request,
            requestId: "lbl-child",
            revision: childRev,
          }),
          () => true,
        ),
      ),
    ).toEqual({
      status: "saved",
      id: "voice",
      labels: ["guide", "publishing"],
    });
    expect(legacy.commit).toHaveBeenCalledWith(
      expect.objectContaining({ parentId: "ashford" }),
      expect.objectContaining({ id: "voice" }),
      expect.any(Function),
    );
  });
});
