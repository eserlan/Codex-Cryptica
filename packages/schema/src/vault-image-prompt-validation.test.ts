import { describe, expect, it } from "vitest";
import {
  stripGmOnlySections,
  stripGmOnlySectionsWithSecrets,
  validateAuthoredVaultPrompt,
} from "./vault-image-prompt-validation";

const VALID_MATILDA_PROMPT =
  "A woman coach driver in her thirties with dark curls tucked under a battered broad-brimmed hat, wearing a patched waterproof coat over practical travel gear, resting one gloved hand on a leather rein while casting an assessing glance toward harnessed horses beside a rain-slicked coaching yard, full-length shot with headroom, 85mm lens, natural overcast light.";

describe("validateAuthoredVaultPrompt", () => {
  it("accepts a cohesive grounded prompt covering all anchors", () => {
    const result = validateAuthoredVaultPrompt({
      response: {
        prompt: VALID_MATILDA_PROMPT,
        anchors: [
          "dark curls",
          "battered broad-brimmed hat",
          "patched waterproof coat",
          "assessing glance toward harnessed horses",
        ],
        stature: "mundane",
        resolvedStyle: "period realistic illustration in muted overcast tones",
      },
      forbiddenNames: ["Matilda Pencarrow", "The Crooked Copper"],
      forbiddenTerms: ["secretly smuggles silver", "Crimson Dagger"],
      shotSize: "full",
    });

    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.normalized?.stature).toBe("mundane");
    expect(result.normalized?.anchors).toHaveLength(4);
  });

  it("rejects omission meta-filler like Matilda's legacy prompt", () => {
    const result = validateAuthoredVaultPrompt({
      response: {
        prompt:
          "A woman coach driver, with no further physical features specified; she faces a stranger in a tavern corridor wearing practical layers.",
        anchors: ["woman coach driver"],
        stature: "mundane",
      },
    });

    expect(result.valid).toBe(false);
    expect(result.issues.join(" ")).toMatch(/omission meta-filler/i);
  });

  it("rejects proper-name leaks including split name tokens", () => {
    const result = validateAuthoredVaultPrompt({
      response: {
        prompt: VALID_MATILDA_PROMPT.replace(
          "A woman coach driver",
          "Matilda Pencarrow, a coach driver",
        ),
        anchors: ["dark curls", "patched waterproof coat"],
        stature: "mundane",
      },
      forbiddenNames: ["Matilda Pencarrow"],
    });

    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => /proper name/i.test(i))).toBe(true);
  });

  it("allows ordinary words that also appear in a linked title", () => {
    const response = {
      prompt: VALID_MATILDA_PROMPT.replace("dark curls", "iron-grey curls"),
      anchors: ["iron-grey curls", "patched waterproof coat"],
      stature: "mundane",
    };
    const forbiddenNames = ["Iron Merchants of Ashford", "The Coaching House"];

    expect(
      validateAuthoredVaultPrompt({ response, forbiddenNames }).issues,
    ).toEqual([]);

    const named = validateAuthoredVaultPrompt({
      response: {
        ...response,
        prompt: `${response.prompt} A road sign points to Ashford.`,
      },
      forbiddenNames,
    });
    expect(named.issues).toEqual(["Prompt leaks proper name (Ashford)"]);
  });

  it("accepts a prompt that opens with an ordinary word from the title", () => {
    const prompt =
      "Two buyers face each other across a wagon of oat sacks in a muddy inn yard, each holding out a folded paper receipt. Receipts flutter while the driver looks on, overcast light.";
    const input = {
      response: { prompt, anchors: ["two buyers", "paper receipt"] },
      forbiddenNames: ["One Load, Two Receipts"],
      forbiddenTerms: ["Two Buyers"],
    };

    expect(
      validateAuthoredVaultPrompt({
        ...input,
        publicText: "Two buyers want the same load. Both receipts look real.",
      }).issues,
    ).toEqual([]);
    expect(validateAuthoredVaultPrompt(input).issues).toEqual([
      "Prompt leaks proper name (Receipts)",
    ]);
  });

  it("drops uncovered anchors only when asked, and still needs one", () => {
    const check = (anchors: string[]) =>
      validateAuthoredVaultPrompt({
        response: { prompt: VALID_MATILDA_PROMPT, anchors },
        dropUncoveredAnchors: true,
      });

    expect(
      check(["dark curls", "brass pocket telescope"]).normalized?.anchors,
    ).toEqual(["dark curls"]);
    expect(check(["brass pocket telescope"]).valid).toBe(false);
  });

  it("rejects tight-crop contradictions with full-body or boots/feet", () => {
    const result = validateAuthoredVaultPrompt({
      response: {
        prompt:
          "Medium close-up from the chest up of a woman coach driver in her thirties with dark curls, battered broad-brimmed hat, and muddy leather boots planted on cobblestones.",
        anchors: [
          "dark curls",
          "battered broad-brimmed hat",
          "muddy leather boots",
        ],
        stature: "mundane",
      },
      shotSize: "medium-close",
    });

    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => /out-of-frame|full-body/i.test(i))).toBe(
      true,
    );
  });

  it("rejects missing anchor coverage", () => {
    const result = validateAuthoredVaultPrompt({
      response: {
        prompt: VALID_MATILDA_PROMPT,
        anchors: ["dark curls", "brass pocket telescope"],
        stature: "mundane",
      },
    });

    expect(result.valid).toBe(false);
    expect(result.issues).toContain(
      'Visual anchor "brass pocket telescope" is missing from the prompt',
    );
  });

  it("rejects in-memory secret leaks without echoing the secret phrase in issues", () => {
    const secretPhrase = "secretly poisons the magistrate";
    const result = validateAuthoredVaultPrompt({
      response: {
        prompt: `${VALID_MATILDA_PROMPT} She secretly poisons the magistrate before dawn.`,
        anchors: ["dark curls", "patched waterproof coat"],
        stature: "mundane",
      },
      forbiddenTerms: [secretPhrase],
    });

    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => /secret|gm-only/i.test(i))).toBe(true);
    expect(result.issues.join("\n")).not.toContain(secretPhrase);
    expect(result.issues.join("\n")).not.toContain("magistrate");
  });

  it("rejects invalid stature values, short prompts, and non-object payloads", () => {
    expect(
      validateAuthoredVaultPrompt({ response: "not-an-object" }).valid,
    ).toBe(false);

    const badStature = validateAuthoredVaultPrompt({
      response: {
        prompt: "Short text",
        anchors: [],
        stature: "demigod-tier",
      },
    });
    expect(badStature.valid).toBe(false);
    expect(badStature.issues.some((i) => /too short/i.test(i))).toBe(true);
    expect(
      badStature.issues.some((i) => /Missing visual anchors/i.test(i)),
    ).toBe(true);
    expect(badStature.issues.some((i) => /Invalid stature/i.test(i))).toBe(
      true,
    );
  });

  it("accepts non-character categories with framing-appropriate cues", () => {
    const location = validateAuthoredVaultPrompt({
      response: {
        prompt:
          "Rain-washed stone coaching inn courtyard at dusk with timber eaves, iron carriage lanterns glowing amber beside cobbled stables, wide establishing shot with deep depth of field.",
        anchors: ["stone coaching inn courtyard", "iron carriage lanterns"],
        stature: "mundane",
      },
      shotSize: "wide",
    });
    expect(location.valid).toBe(true);
  });
});

describe("stripGmOnlySections", () => {
  it("strips GM-only headings, nested subheadings, and secret HTML comments", () => {
    const markdown = [
      "## Appearance",
      "Dark curls beneath a battered broad-brimmed hat.",
      "",
      "<!-- gm-only -->",
      "Carries a forged seal inside her boot.",
      "<!-- /gm-only -->",
      "",
      "<!-- secret: actually an undercover agent -->",
      "",
      "## Deep Lore & Secrets",
      "### Hidden Allegiance",
      "Works for the Obsidian Directorate.",
      "",
      "## Public Notes",
      "Drives the northern mail coach.",
    ].join("\n");

    const { publicMarkdown, omittedBlocks } =
      stripGmOnlySectionsWithSecrets(markdown);

    expect(publicMarkdown).toContain(
      "Dark curls beneath a battered broad-brimmed hat.",
    );
    expect(publicMarkdown).toContain("Drives the northern mail coach.");
    expect(publicMarkdown).not.toContain("forged seal");
    expect(publicMarkdown).not.toContain("undercover agent");
    expect(publicMarkdown).not.toContain("Obsidian Directorate");
    expect(omittedBlocks.join("\n")).toContain("forged seal");
    expect(omittedBlocks.join("\n")).toContain("Obsidian Directorate");
    expect(stripGmOnlySections(markdown)).toBe(publicMarkdown);
  });
});
