import { describe, expect, it } from "vitest";
import {
  buildMagicEvaluatorAiPrompt,
  formatAiCritiqueMarkdown,
  parseMagicEvaluatorAiResponse,
} from "./ai";
import { diagnoseMagicSystem } from "./diagnostics";
import { WORKED_EXAMPLE_MAGIC_EVALUATION } from "./example";
import {
  MagicEvaluationExportSchema,
  buildMagicEvaluationExportPayload,
  buildMagicEvaluationSaveDrafts,
  renderMagicEvaluationMarkdown,
  slugifyMagicSystemFilename,
} from "./export";
import { parseMagicEvaluationDraft } from "./model";

describe("worked example preset", () => {
  it("is valid, uses original British-English content, and exercises all four statuses", () => {
    const validated = parseMagicEvaluationDraft(
      WORKED_EXAMPLE_MAGIC_EVALUATION,
    );
    expect(validated).not.toBeNull();
    expect(WORKED_EXAMPLE_MAGIC_EVALUATION.profile.name).toBe(
      "Copper-Thorn Grafting",
    );

    const statuses = new Set(
      Object.values(WORKED_EXAMPLE_MAGIC_EVALUATION.dimensions).map(
        (d) => d.status,
      ),
    );
    expect(statuses).toEqual(
      new Set(["fit", "needs-revision", "untested", "na"]),
    );

    const diagnostics = diagnoseMagicSystem(WORKED_EXAMPLE_MAGIC_EVALUATION);
    expect(diagnostics.revisionPriorities.map((p) => p.dimensionId)).toEqual([
      "exploits",
      "limits",
      "narrative-purpose",
    ]);
    expect(diagnostics.acceptedQuirksAndNa.length).toBeGreaterThanOrEqual(2);
  });
});

describe("export and Vault save drafts", () => {
  it("renders complete Markdown without scores/grades and strips untrusted images", () => {
    const draft = structuredClone(WORKED_EXAMPLE_MAGIC_EVALUATION);
    draft.profile.premiseAndRules +=
      " ![tracker](https://attacker.example/pixel.png) <img src='https://evil.example/x.jpg'>";
    draft.dimensions.cost.evidence += " ![leak](https://evil.example/a.png)";

    const diagnostics = diagnoseMagicSystem(draft);
    const md = renderMagicEvaluationMarkdown(draft, diagnostics);

    expect(md).toContain("# Copper-Thorn Grafting — Magic System Evaluation");
    expect(md).toContain("## Revision priorities");
    expect(md).toContain("## Accepted quirks & deliberate N/A choices");
    expect(md).toContain("## Ten-dimension self-assessment");
    expect(md).not.toContain("https://attacker.example");
    expect(md).not.toContain("https://evil.example");
    expect(md).not.toContain("<img");
    expect(md).not.toMatch(/\b\d+%\b/);
  });

  it("builds a valid versioned JSON export payload and safe filename", () => {
    const diagnostics = diagnoseMagicSystem(WORKED_EXAMPLE_MAGIC_EVALUATION);
    const payload = buildMagicEvaluationExportPayload(
      WORKED_EXAMPLE_MAGIC_EVALUATION,
      diagnostics,
      "2026-12-09T12:00:00.000Z",
    );
    expect(MagicEvaluationExportSchema.parse(payload).format).toBe(
      "codex-cryptica.magic-system-evaluation/v1",
    );
    expect(slugifyMagicSystemFilename("Copper-Thorn Grafting!")).toBe(
      "copper-thorn-grafting",
    );
    expect(slugifyMagicSystemFilename("   ")).toBe("magic-system-evaluation");
  });

  it("builds two linked editable Vault notes for SeoImportService and strips untrusted media", () => {
    const draft = structuredClone(WORKED_EXAMPLE_MAGIC_EVALUATION);
    draft.dimensions.exploits.openQuestions +=
      " ![spy](https://tracker.invalid/p.png)";
    const diagnostics = diagnoseMagicSystem(draft);
    const drafts = buildMagicEvaluationSaveDrafts(draft, diagnostics);

    expect(drafts).toHaveLength(2);
    const [systemNote, evalLog] = drafts;

    expect(systemNote.type).toBe("note");
    expect(systemNote.kind).toBe("magic-system");
    expect(systemNote.title).toBe("Copper-Thorn Grafting");
    expect(systemNote.parentReference).toBeUndefined();
    expect(systemNote.references).toEqual([evalLog.title]);
    expect(systemNote.relationships?.[0]).toEqual({
      title: evalLog.title,
      type: "evaluated_by",
      label: "Evaluation & Revision Log",
    });

    expect(evalLog.type).toBe("note");
    expect(evalLog.kind).toBe("magic-system-evaluation");
    expect(evalLog.title).toBe(
      "Copper-Thorn Grafting — Evaluation & Revision Log",
    );
    expect(evalLog.parentReference).toBe("Copper-Thorn Grafting");
    expect(evalLog.references).toEqual(["Copper-Thorn Grafting"]);
    expect(evalLog.content).toContain("[[Copper-Thorn Grafting]]");
    expect(systemNote.lore).not.toContain("https://tracker.invalid");
    expect(evalLog.content).not.toContain("https://tracker.invalid");
  });
});

describe("optional AI prompt and strict parser", () => {
  it("quotes creator content safely in JSON and validates structured responses", () => {
    const prompt = buildMagicEvaluatorAiPrompt(WORKED_EXAMPLE_MAGIC_EVALUATION);
    expect(prompt).toContain("Copper-Thorn Grafting");
    expect(prompt).toContain("never assign a score or grade");

    const parsed = parseMagicEvaluatorAiResponse(
      JSON.stringify({
        intentCheck:
          "Matches hybrid intent well: parish rules are crisp while abbey roots stay uncanny.",
        blindSpots: [
          {
            dimensionId: "limits",
            observation:
              "Salt water interference is mentioned in world notes but not yet ruled in Limits. <img src='https://x.test/p.png'>",
            suggestedQuestion: "How fast does sea spray kill a live link?",
          },
          {
            dimensionId: "limits",
            observation:
              "Salt water interference is mentioned in world notes but not yet ruled in Limits.",
            suggestedQuestion: "Duplicate observation should dedupe.",
          },
        ],
        exploitRisks: [
          "Couriers might carry spare wet-moss pouches to keep grafts alive during droughts. ![img](https://evil.test/x.png)",
        ],
        questionsForAuthor: [
          "What stops an excise house from hiring non-guild surgeons?",
        ],
      }),
    );

    expect(parsed.blindSpots).toHaveLength(1);
    expect(parsed.blindSpots[0].observation).not.toContain("<img");
    expect(parsed.exploitRisks[0]).not.toContain("https://evil.test");

    const md = formatAiCritiqueMarkdown(parsed);
    expect(md).toContain("## Optional AI Second Opinion");
  });

  it("rejects malformed, array, null, unknown dimension, and empty-question AI responses", () => {
    const badInputs = [
      "not json",
      "null",
      "[]",
      "{}",
      JSON.stringify({
        intentCheck: "Fine",
        blindSpots: [
          {
            dimensionId: "made-up",
            observation: "x",
            suggestedQuestion: "y",
          },
        ],
        exploitRisks: [],
        questionsForAuthor: ["Q1"],
      }),
      JSON.stringify({
        intentCheck: "Fine",
        blindSpots: [],
        exploitRisks: [],
        questionsForAuthor: [],
      }),
    ];

    for (const bad of badInputs) {
      expect(() => parseMagicEvaluatorAiResponse(bad)).toThrow();
    }
  });

  it("strips nested HTML/media tags, balanced-paren image URLs, and sanitises wikilink titles", () => {
    const draft = structuredClone(WORKED_EXAMPLE_MAGIC_EVALUATION);
    draft.profile.name = "Storm\n[[Bind]]";
    draft.profile.premiseAndRules =
      "Rule text ![alt](https://evil.test/a(1).png) <im<script></script>g src='https://evil.test/nest.png'> <svg onload='x'></svg>";
    const diagnostics = diagnoseMagicSystem(draft);

    const drafts = buildMagicEvaluationSaveDrafts(draft, diagnostics, {
      intentCheck: "Check ![px](https://evil.test/raw.png)",
      blindSpots: [],
      exploitRisks: ["Risk <img src='https://evil.test/r.png'>"],
      questionsForAuthor: ["Question?"],
    });

    expect(drafts[0].title).toBe("Storm Bind");
    expect(drafts[1].content).toContain("Related system: [[Storm Bind]]");
    expect(drafts[1].content).not.toContain("https://evil.test");
    expect(drafts[1].content).not.toContain("<img");
    expect(drafts[1].content).not.toContain("<svg");
    expect(drafts[0].content).not.toContain("https://evil.test");
  });
});
