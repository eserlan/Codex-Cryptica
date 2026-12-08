import { describe, expect, it } from "vitest";
import {
  CONNECTION_PROPOSER_SYSTEM_INSTRUCTION,
  CONNECTIONS_RESPONSE_SCHEMA,
  buildConnectionProposerPrompt,
  parseAndResolveProposals,
} from "../src/analysis";

describe("proposer analysis helpers", () => {
  it("defines tool-aware instructions and structured connection schema", () => {
    expect(CONNECTION_PROPOSER_SYSTEM_INSTRUCTION).toContain("get_connections");
    expect(CONNECTION_PROPOSER_SYSTEM_INSTRUCTION).toContain("get_entity");
    expect(CONNECTION_PROPOSER_SYSTEM_INSTRUCTION).toContain("search_vault");
    expect(CONNECTIONS_RESPONSE_SCHEMA.required).toEqual(["connections"]);
  });

  it("builds a prompt with source metadata, existing neighbours, and candidate targets", () => {
    const prompt = buildConnectionProposerPrompt({
      entityId: "lord-kaelen",
      entityTitle: "Lord Kaelen",
      content: 'Commander of """Silver Watch""".',
      existingConnections: [
        { id: "silver-watch", title: "Silver Watch", label: "Commands" },
      ],
      availableTargets: [{ id: "iron-citadel", name: "Iron Citadel" }],
      maxContentChars: 120,
    });

    expect(prompt).toContain("Source Entity: Lord Kaelen (ID: lord-kaelen)");
    expect(prompt).toContain(
      "Silver Watch (ID: silver-watch, relation: Commands)",
    );
    expect(prompt).toContain("- Iron Citadel (ID: iron-citadel)");
    expect(prompt).not.toContain('"""Silver Watch"""');
  });

  it("truncates oversized source content cleanly", () => {
    const sentenceContent = `${"A".repeat(80)}. ${"B".repeat(80)}`;
    const sentencePrompt = buildConnectionProposerPrompt({
      entityId: "e1",
      content: sentenceContent,
      availableTargets: [{ id: "t1", name: "Target" }],
      maxContentChars: 100,
    });

    expect(sentencePrompt).toContain(`${"A".repeat(80)}.`);
    expect(sentencePrompt).not.toContain("BBBB");

    const continuousPrompt = buildConnectionProposerPrompt({
      entityId: "e1",
      content: "X".repeat(160),
      availableTargets: [{ id: "t1", name: "Target" }],
      maxContentChars: 100,
    });

    expect(continuousPrompt).toContain(`${"X".repeat(100)}...`);
  });

  describe("parseAndResolveProposals", () => {
    const baseOptions = {
      vaultId: "vault-1",
      sourceId: "source-1",
      availableTargets: [
        { id: "target-a", name: "Iron Citadel" },
        { id: "target-b", name: "Duke Varga" },
      ],
      excludedTargetIds: new Set(["existing-1", "rejected-1"]),
      now: () => 12345,
    };

    it("parses wrapped, fenced, and prose-embedded JSON responses", () => {
      const fenced = parseAndResolveProposals(
        'Here are my findings:\n```json\n{"connections":[{"targetId":"target-a","type":"located_in","label":"Defends \\"North\\"","reason":"2-hop link","context":"garrison","confidence":0.92}]}\n```',
        baseOptions,
      );
      expect(fenced).toEqual([
        {
          id: "vault-1:source-1:target-a",
          vaultId: "vault-1",
          sourceId: "source-1",
          targetId: "target-a",
          type: "located_in",
          label: "Defends North",
          context: "garrison",
          reason: "2-hop link",
          confidence: 0.92,
          status: "pending",
          timestamp: 12345,
        },
      ]);

      const arrayPayload = parseAndResolveProposals(
        JSON.stringify([
          {
            targetId: "Iron Citadel",
            type: "ally_of",
            reason: "Allies",
            context: "oath",
            confidence: 0.8,
          },
        ]),
        baseOptions,
      );
      expect(arrayPayload).toHaveLength(1);
      expect(arrayPayload[0].targetId).toBe("target-a");
      expect(arrayPayload[0].label).toBe("Ally Of");
    });

    it.each([
      ["empty string", ""],
      ["plain prose", "No links found."],
      ["null JSON", "null"],
      ["missing connections array", '{"connections":"invalid"}'],
      ["broken JSON", "{connections:["],
    ])("returns empty list on malformed payload: %s", (_label, raw) => {
      expect(parseAndResolveProposals(raw, baseOptions)).toEqual([]);
    });

    it("filters invalid items, self-links, excluded connections, and duplicates", () => {
      const raw = JSON.stringify({
        connections: [
          null,
          "bad-item",
          [],
          { targetId: "", confidence: 0.9 },
          { targetId: "target-a", confidence: Number.NaN },
          { targetId: "target-a", confidence: 0.59 },
          { targetId: "target-a", confidence: 1.4 },
          { targetId: "source-1", confidence: 0.95 },
          { targetId: "existing-1", confidence: 0.95 },
          { targetId: "rejected-1", confidence: 0.95 },
          { targetId: "unknown-entity", confidence: 0.95 },
          {
            targetId: "Iron Citadel",
            type: "related_to",
            label: "First",
            confidence: 0.7,
          },
          {
            targetId: "iron-citadel",
            type: "ally",
            label: "Strongest Link",
            confidence: 0.91,
          },
          {
            targetId: "TARGET-B",
            type: "rival",
            label: "  ",
            confidence: 0.85,
          },
        ],
      });

      const proposals = parseAndResolveProposals(raw, baseOptions);
      expect(proposals).toHaveLength(2);
      expect(proposals.map((p) => p.targetId).sort()).toEqual([
        "target-a",
        "target-b",
      ]);
      const a = proposals.find((p) => p.targetId === "target-a")!;
      expect(a.confidence).toBe(0.91);
      expect(a.label).toBe("Strongest Link");
      const b = proposals.find((p) => p.targetId === "target-b")!;
      expect(b.label).toBe("Rival");
    });
  });
});
