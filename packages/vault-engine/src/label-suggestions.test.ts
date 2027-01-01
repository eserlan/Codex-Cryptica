import { describe, expect, it } from "vitest";
import type { Entity } from "schema";
import {
  buildLabelEvidence,
  localLabelSuggestions,
  evidenceFingerprint,
  buildLabelAIInput,
  parseLabelSuggestions,
  mergeLabelSuggestions,
} from "./label-suggestions";

const entry = (patch: Partial<Entity> = {}): Entity => ({
  id: "borbala",
  type: "character",
  title: "Borbála",
  content:
    "A retired mercenary who smuggles goods along the desert trade route.",
  lore: "She is a veteran.",
  labels: [" Mercenary "],
  aliases: [],
  connections: [],
  status: "active",
  ...patch,
});
const vocabulary = [
  "mercenary",
  "veteran",
  "trade-route",
  "character",
  "hidden",
  "trade",
  "route",
];

describe("local label proposals", () => {
  it("reuses existing labels from explicit words and phrases, excluding applied and control labels", () => {
    const evidence = buildLabelEvidence(entry());
    const result = localLabelSuggestions(evidence, vocabulary, entry().labels);
    expect(result.map((p) => p.label)).toContain("trade-route");
    expect(result.map((p) => p.label)).toContain("veteran");
    expect(result.map((p) => p.label)).not.toContain("mercenary");
    expect(result.map((p) => p.label)).not.toContain("character");
    expect(result.every((p) => p.existing)).toBe(true);
  });

  it("matches structured text properties even without a long description", () => {
    const entity = entry({
      content: "",
      lore: "",
      statSheet: {
        fields: [
          { id: "job", label: "Occupation", type: "text", value: "Smuggler" },
        ],
      },
    });
    expect(
      localLabelSuggestions(buildLabelEvidence(entity), ["smuggler"], []).map(
        (p) => p.label,
      ),
    ).toEqual(["smuggler"]);
  });

  it.each([
    "",
    "Merchant?",
    "Not a merchant",
    "She is not a merchant.",
    "She owns a merchantship.",
  ])(
    "does not invent labels from sparse, negated, or partial evidence: %s",
    (content) => {
      expect(
        localLabelSuggestions(
          buildLabelEvidence(entry({ content, lore: "" })),
          ["merchant"],
          [],
        ),
      ).toEqual([]);
    },
  );

  it.each([{ hidden: true }, { gmOnly: true }])(
    "does not match hidden connections or metadata-only control labels (%j)",
    (flag) => {
      const entity = entry({
        title: "Hidden important note",
        content: "This is an important hidden note.",
        lore: "",
        connections: [
          {
            target: "secret",
            type: "knows",
            label: "cultist",
            strength: 1,
            ...flag,
          },
        ],
      });
      expect(
        localLabelSuggestions(
          buildLabelEvidence(entity),
          ["hidden", "important", "cultist", "frontpage"],
          [],
        ),
      ).toEqual([]);
    },
  );

  it("deduplicates separator variants and caps results on a large vocabulary", () => {
    const evidence = buildLabelEvidence(
      entry({
        content:
          "A desert trade route with a market, caravan, veteran, smuggler and scout.",
      }),
    );
    const result = localLabelSuggestions(
      evidence,
      [
        "trade-route",
        "trade route",
        "market",
        "caravan",
        "veteran",
        "smuggler",
        "scout",
        ...Array.from({ length: 1000 }, (_, i) => "unused" + i),
      ],
      [],
    );
    expect(result).toHaveLength(5);
    expect(result.filter((p) => p.label.startsWith("trade"))).toHaveLength(1);
  });

  it("ignores cosmetic whitespace and existing label edits in the dismissal fingerprint, but not evidence edits", () => {
    const original = evidenceFingerprint(buildLabelEvidence(entry()));
    expect(
      evidenceFingerprint(
        buildLabelEvidence(
          entry({
            content: entry().content.replace("retired ", "retired  "),
            labels: ["new"],
          }),
        ),
      ),
    ).toBe(original);
    expect(
      evidenceFingerprint(
        buildLabelEvidence(entry({ content: "A merchant living nearby." })),
      ),
    ).not.toBe(original);
  });
});

describe("AI label contract", () => {
  it("only projects visible descriptive data and visible label names", () => {
    const input = buildLabelAIInput(
      entry(),
      [
        entry({ labels: ["smuggler"] }),
        entry({ id: "secret", labels: ["hidden", "secret cult"] }),
        entry({
          id: "private",
          visibility: "hidden",
          labels: ["private label"],
        }),
        entry({ id: "draft", status: "draft", labels: ["draft label"] }),
        entry({ id: "report", kind: "report", labels: ["report-only"] }),
      ],
      "visible",
    );
    expect(input).toEqual({
      title: "Borbála",
      type: "character",
      description: entry().content,
      existingLabels: ["smuggler"],
    });
    expect(
      buildLabelAIInput(entry({ labels: ["hidden"] }), [], "visible"),
    ).toBeNull();
    expect(buildLabelAIInput(entry(), [], "hidden")).toBeNull();
    expect(buildLabelAIInput(entry({ content: "" }), [], "visible")).toBeNull();
    expect(
      buildLabelAIInput(entry({ kind: "report" }), [entry()], "visible"),
    ).toBeNull();
    expect(
      buildLabelAIInput(
        entry(),
        [entry({ kind: "report", labels: ["report-only"] })],
        "visible",
      )?.existingLabels,
    ).toEqual([]);
  });

  it("accepts only grounded candidates and canonicalises an existing equivalent label", () => {
    const input = buildLabelAIInput(
      entry(),
      [entry({ labels: ["trade-route"] })],
      "visible",
    )!;
    const parsed = parseLabelSuggestions(
      JSON.stringify({
        suggestions: [
          { label: "Trade Route", evidence: "desert trade route" },
          { label: "smuggler", evidence: "smuggles goods" },
          { label: "invented", evidence: "not in entry" },
          { label: "hidden", evidence: "mercenary" },
        ],
      }),
      input,
    );
    expect(parsed).toEqual([
      { label: "trade-route", existing: true, evidence: "desert trade route" },
      { label: "smuggler", existing: false, evidence: "smuggles goods" },
    ]);
  });

  it.each([
    "null",
    "[]",
    "{}",
    '{"suggestions":null}',
    '{"suggestions":[{"label":"merchant"}]}',
    '{"suggestions":[{"label":"https://evil.test","evidence":"mercenary"}]}',
    JSON.stringify({
      suggestions: Array.from({ length: 6 }, () => ({
        label: "a",
        evidence: "mercenary",
      })),
    }),
  ])("fails closed or drops malformed output: %s", (raw) => {
    const input = buildLabelAIInput(entry(), [], "visible")!;
    expect(parseLabelSuggestions(raw, input)).toEqual([]);
  });

  it("merges and filters out applied, dismissed and duplicate proposals", () => {
    expect(
      mergeLabelSuggestions(
        [{ label: "trade-route", existing: true, evidence: "trade route" }],
        [
          { label: "trade route", existing: false, evidence: "trade route" },
          { label: "veteran", existing: false, evidence: "retired" },
          { label: "smuggler", existing: false, evidence: "smuggles" },
        ],
        ["Veteran"],
        ["trade-route"],
      ),
    ).toEqual([{ label: "smuggler", existing: false, evidence: "smuggles" }]);
  });
});

describe("AI and local label proposal boundaries", () => {
  it("bounds the vocabulary to 80 entries without serialising other entries or notes", () => {
    const otherEntries = Array.from({ length: 300 }, (_, i) =>
      entry({
        id: "entry" + i,
        title: "Private title " + i,
        labels: ["role" + i],
      }),
    );
    const input = buildLabelAIInput(entry(), otherEntries, "visible")!;
    expect(input.existingLabels).toHaveLength(80);
    expect(JSON.stringify(input)).not.toContain("Private title");
    expect(JSON.stringify(input)).not.toContain(entry().lore!);
  });

  it("rejects a quote in non-asserted or third-party-only prose", () => {
    const input = buildLabelAIInput(
      entry({ content: "His brother is a wizard. She is not a merchant." }),
      [],
      "visible",
    )!;
    expect(
      parseLabelSuggestions(
        JSON.stringify({
          suggestions: [
            { label: "wizard", evidence: "brother is a wizard" },
            { label: "merchant", evidence: "not a merchant" },
          ],
        }),
        input,
      ),
    ).toEqual([]);
  });

  it("reconciles stale existing/new flags and equivalent names against the current inventory", () => {
    const identity = (label: string) =>
      label === "barkeep" ? "innkeeper" : label;
    const candidates = [
      { label: "barkeep", existing: false, evidence: "A barkeep" },
    ];
    expect(
      mergeLabelSuggestions([], candidates, [], [], {
        vocabulary: ["innkeeper"],
        identity,
      }),
    ).toEqual([{ label: "innkeeper", existing: true, evidence: "A barkeep" }]);
    expect(
      mergeLabelSuggestions([], candidates, ["innkeeper"], [], {
        vocabulary: ["innkeeper"],
        identity,
      }),
    ).toEqual([]);
    expect(
      mergeLabelSuggestions([], candidates, [], ["innkeeper"], {
        vocabulary: [],
        identity,
      }),
    ).toEqual([]);
  });
});
