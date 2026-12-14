import { describe, expect, it } from "vitest";
import { auditGeneratorVocab } from "@codex/adventure-artwork-engine/generator-vocab-drift";
import {
  buildGeneratorVocabAuditInput,
  KNOWN_UNMAPPED_GENERATOR_VOCAB,
} from "./public-npc-vocab-baseline";

describe("public-npc-constants artwork vocabulary coverage", () => {
  it("has no new unmapped generator roles or ancestries outside the baseline ratchet", () => {
    const input = buildGeneratorVocabAuditInput();
    const report = auditGeneratorVocab(input, {
      acknowledged: KNOWN_UNMAPPED_GENERATOR_VOCAB,
    });

    expect(report.unacknowledgedMissing).toEqual([]);
    expect(report.staleAcknowledged).toEqual([]);
    expect(report.aliasNeeded.map((item) => item.normalized)).toEqual([
      "cybernetic-collective-escapee",
      "human-(united-earth)",
      "comp/con-handler",
      "manipulator-/-infiltrator",
    ]);
  });

  it("flags any newly introduced unmapped role or ancestry immediately", () => {
    const base = buildGeneratorVocabAuditInput();
    const report = auditGeneratorVocab(
      {
        ...base,
        roles: {
          ...base.roles,
          "Classic Fantasy": [
            ...(base.roles["Classic Fantasy"] ?? []),
            "Guild Auditor",
          ],
        },
      },
      { acknowledged: KNOWN_UNMAPPED_GENERATOR_VOCAB },
    );

    expect(report.unacknowledgedMissing.map((item) => item.normalized)).toEqual(
      ["guild-auditor"],
    );
  });
});
