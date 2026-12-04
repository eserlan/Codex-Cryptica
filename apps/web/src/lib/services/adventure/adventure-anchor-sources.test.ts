import { describe, expect, it, vi } from "vitest";
import { MAX_GROUNDING_RECORDS } from "@codex/adventure-engine";
import {
  resolveAnchors,
  verifyRequiredSources,
} from "./adventure-anchor-sources";
import {
  contextRecord,
  contextReference,
  contextResolver,
  contextSession,
} from "./adventure-context-fixtures";

describe("required anchor sources", () => {
  const session = contextSession({
    playerCharacter: { kind: "canonical", name: "Mara", recordId: "pc" },
    sourceRecords: [contextReference("pc")],
  });

  it("loads a canonical character once and preserves required text beyond turn limits", async () => {
    const getById = vi.fn(async () =>
      contextRecord("pc", { text: "x".repeat(9_000), lore: "required lore" }),
    );
    const resolver = contextResolver({ getById });
    const result = await resolveAnchors(resolver, session);
    expect(getById).toHaveBeenCalledExactlyOnceWith(session.vaultId, "pc");
    expect(result).toEqual([
      {
        recordId: "pc",
        displayName: "pc",
        role: "player-character",
        content: "x".repeat(9_000),
        lore: "required lore",
      },
    ]);
    await expect(
      verifyRequiredSources(resolver, session),
    ).resolves.toBeUndefined();
    expect(getById).toHaveBeenCalledTimes(2);
  });

  it("fails both resolution and verification when a required source disappears", async () => {
    const resolver = contextResolver();
    await expect(resolveAnchors(resolver, session)).rejects.toThrow(
      "required-source-unavailable",
    );
    await expect(verifyRequiredSources(resolver, session)).rejects.toThrow(
      "required-source-unavailable",
    );
    await expect(
      verifyRequiredSources(resolver, contextSession()),
    ).resolves.toBeUndefined();
  });

  it("rejects an oversized required selection before loading bodies", async () => {
    const getById = vi.fn();
    await expect(
      resolveAnchors(
        contextResolver({ getById }),
        contextSession({
          sourceRecords: Array.from(
            { length: MAX_GROUNDING_RECORDS + 1 },
            (_, i) => contextReference(`anchor-${i}`),
          ),
        }),
      ),
    ).rejects.toThrow();
    expect(getById).not.toHaveBeenCalled();
  });

  it("keeps a hidden required record in GM lore and propagates read failures", async () => {
    const result = await resolveAnchors(
      contextResolver({
        getById: async () => contextRecord("pc", { visibility: "hidden" }),
      }),
      session,
    );
    expect(result[0].content).not.toContain("pc body");
    expect(result[0].lore).toContain("pc body");
    const failure = new Error("read-failed");
    const resolver = contextResolver({
      getById: async () => {
        throw failure;
      },
    });
    await expect(resolveAnchors(resolver, session)).rejects.toBe(failure);
    await expect(verifyRequiredSources(resolver, session)).rejects.toBe(
      failure,
    );
  });
});
