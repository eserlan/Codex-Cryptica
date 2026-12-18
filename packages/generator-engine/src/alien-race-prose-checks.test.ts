import { describe, expect, it } from "vitest";
import {
  ALIEN_RACE_CONTENT_SECTIONS,
  ALIEN_RACE_LORE_SECTIONS,
  checkAlienRaceProse,
  type AlienRaceProseFinding,
} from "./alien-race-prose-checks";
import { QIRRU_CORRECTED, QIRRU_ORIGINAL } from "./alien-race-prose.fixtures";
import { ALIEN_RACE_OUTPUT_CONTRACT } from "./public-alien-race-rules";

const kinds = (findings: AlienRaceProseFinding[]) =>
  [...new Set(findings.map((f) => f.kind))].sort();

describe("checkAlienRaceProse", () => {
  it("flags the original Qirru draft on spelling, hedging, echoes and names", () => {
    const findings = checkAlienRaceProse(QIRRU_ORIGINAL);
    expect(kinds(findings)).toEqual([
      "hedging",
      "naming-examples",
      "rule-echo",
      "us-spelling",
    ]);
    const spelling = findings
      .filter((f) => f.kind === "us-spelling")
      .map((f) => f.detail)
      .join(", ");
    for (const word of ["civilization", "dishonorable", "armor", "molt"]) {
      expect(spelling).toContain(`${word} →`);
    }
    const echo = findings.filter((f) => f.kind === "rule-echo");
    expect(echo.map((f) => f.detail).join(" ")).toMatch(/defensible/i);
  });

  it("passes the hand-corrected Qirru draft with no findings", () => {
    expect(checkAlienRaceProse(QIRRU_CORRECTED)).toEqual([]);
  });

  it("reports every missing section instead of throwing on an empty draft", () => {
    const findings = checkAlienRaceProse({ content: "", lore: "" });
    const missing = findings.filter((f) => f.kind === "missing-section");
    expect(missing.map((f) => f.section)).toEqual([
      ...ALIEN_RACE_CONTENT_SECTIONS,
      ...ALIEN_RACE_LORE_SECTIONS,
    ]);
  });

  it("requires content headings in content and lore headings in lore", () => {
    const misplacedInLore = checkAlienRaceProse({
      ...QIRRU_CORRECTED,
      content: QIRRU_CORRECTED.content.replace("## Overview\n", ""),
      lore: `${QIRRU_CORRECTED.lore}\n\n## Overview\nMisplaced overview.`,
    });
    expect(misplacedInLore).toContainEqual({
      kind: "missing-section",
      section: "Overview",
      detail: 'Missing "## Overview"',
    });

    const misplacedInContent = checkAlienRaceProse({
      ...QIRRU_CORRECTED,
      content: `${QIRRU_CORRECTED.content}\n\n## Adventure Hooks\nMisplaced hooks.`,
      lore: QIRRU_CORRECTED.lore.replace("## Adventure Hooks\n", ""),
    });
    expect(misplacedInContent).toContainEqual({
      kind: "missing-section",
      section: "Adventure Hooks",
      detail: 'Missing "## Adventure Hooks"',
    });
  });

  it("names the section a finding belongs to", () => {
    const findings = checkAlienRaceProse({
      ...QIRRU_CORRECTED,
      content: QIRRU_CORRECTED.content.replace(
        "Their civilisation is rebuilding",
        "Their civilization is rebuilding",
      ),
    });
    expect(findings).toEqual([
      {
        kind: "us-spelling",
        section: "Overview",
        detail: "civilization → civilisation",
      },
    ]);
  });

  it("does not mistake ordinary -ize words for US spelling", () => {
    const content = QIRRU_CORRECTED.content.replace(
      "Most live around sixty years.",
      "Most live around sixty years and seize prizes of every size.",
    );
    expect(checkAlienRaceProse({ ...QIRRU_CORRECTED, content })).toEqual([]);
  });

  it("asks for example names when Naming Conventions has none", () => {
    const lore = QIRRU_CORRECTED.lore.replace(
      /Record-keepers write approximations[^\n]*/,
      "Record-keepers write approximations of each name.",
    );
    const findings = checkAlienRaceProse({ ...QIRRU_CORRECTED, lore });
    expect(findings).toEqual([
      expect.objectContaining({
        kind: "naming-examples",
        section: "Naming Conventions",
      }),
    ]);
  });

  it("flags a paragraph copied into another section", () => {
    const technology = QIRRU_CORRECTED.content
      .split("## Technology\n")[1]!
      .split("\n\n")[0]!;
    const lore = QIRRU_CORRECTED.lore.replace(
      "## Typical Archetypes\n",
      `## Typical Archetypes\n${technology}\n\n`,
    );
    expect(checkAlienRaceProse({ ...QIRRU_CORRECTED, lore })).toEqual([
      {
        kind: "repeated-paragraph",
        section: "Typical Archetypes",
        detail: 'Repeats a paragraph from "## Technology"',
      },
    ]);
  });

  describe("counterexample table", () => {
    /** Swap one section's body in the corrected draft and keep the rest clean. */
    const withSection = (section: string, body: string) => {
      const field = QIRRU_CORRECTED.content.includes(`## ${section}\n`)
        ? "content"
        : "lore";
      const text = QIRRU_CORRECTED[field];
      const start = text.indexOf(`## ${section}\n`) + section.length + 4;
      const end = text.indexOf("\n## ", start);
      const next = `${text.slice(0, start)}${body}${end === -1 ? "" : text.slice(end)}`;
      return { ...QIRRU_CORRECTED, [field]: next };
    };
    const kindsFor = (section: string, body: string) =>
      kinds(checkAlienRaceProse(withSection(section, body)));

    it.each([
      ["a possessive", "The civilization's oldest routes run deep."],
      ["a hyphenated compound", "They keep well-organized salvage teams."],
      ["a capitalised sentence start", "Armor is rare among them."],
      ["a curly possessive", "The colony\u2019s center holds the archive."],
      ["an -ize word off any list", "Grief remains unformalized among them."],
      ["an -ization plural", "Their colonizations failed."],
      ["a doubled-l verb", "Traveling crews favor felted fiber."],
      ["a criticised habit", "Stillhands are often criticized."],
    ])("flags US spelling in %s", (_case, sentence) => {
      expect(kindsFor("Technology", sentence)).toEqual(["us-spelling"]);
    });

    it.each([
      [
        "-ize words that are not US spellings",
        "They seize every prize, whatever its size.",
      ],
      [
        "British forms",
        "Their armour and honour are recognised across the civilisation.",
      ],
      [
        "a word containing a listed stem",
        "The coloration of molten rock is studied.",
      ],
    ])("does not flag %s", (_case, sentence) => {
      expect(kindsFor("Technology", sentence)).toEqual([]);
    });

    it.each([
      ["a defensibility label", "Both positions are defensible."],
      ["a villainy disclaimer", "Their persistence is not hostility."],
      [
        "an inevitability disclaimer",
        "It was not an inevitable result of biology.",
      ],
      ["the prompt's own term", "Their Core Alien Concept is memory."],
      [
        "a not-biology disclaimer",
        "The feast comes from history rather than biology.",
      ],
      [
        "a villainy framing",
        "It is not a contest between a virtuous side and a villainous one.",
      ],
      [
        "a channel disclaimer",
        "A name is not a scent, light pattern, or object-token.",
      ],
    ])("flags a rule echo: %s", (_case, sentence) => {
      expect(kindsFor("Beliefs & Worldview", sentence)).toEqual(["rule-echo"]);
    });

    it.each([
      [
        "ordinary disagreement",
        "The Witnesses and the Claimants still argue over the trench.",
      ],
      [
        "a priority clash shown, not named",
        "The Assembly wants the probe back; the crews want to open it.",
      ],
      ["biology mentioned plainly", "Their biology makes the moult dangerous."],
      [
        "a scent described plainly",
        "Vent kilns leave a sharp scent on every parcel.",
      ],
    ])("does not flag %s as a rule echo", (_case, sentence) => {
      expect(kindsFor("Beliefs & Worldview", sentence)).toEqual([]);
    });

    it.each([
      [
        "names after a colon",
        "Names are clicks and vowels. Written forms: Tsi'ahlo, Qe'rruvin and Kaa'tiq.",
      ],
      [
        "italic names in a list",
        "Names are clicks and vowels.\n- Common forms include *Tsi'ahlo*, *Oruvel* and *Kaa'tiq*.",
      ],
      [
        "quoted names mid-sentence",
        'Elders favour "Tsi\'ahlo", "Qe\'rruvin" or "Oruvel" for hatchlings.',
      ],
    ])("accepts example names given as %s", (_case, body) => {
      expect(kindsFor("Naming Conventions", body)).toEqual([]);
    });

    it.each([
      [
        "no names at all",
        "Names are clicks and vowels, written as approximations.",
      ],
      [
        "only proper nouns used elsewhere",
        "Among the Qirru, names follow the Compact and the Assembly calls them by route.",
      ],
      [
        "names only at sentence starts (a known limit)",
        "Tsi'ahlo is common. Oruvel is older. Kaa'tiq is rare.",
      ],
    ])("asks for example names with %s", (_case, body) => {
      expect(kindsFor("Naming Conventions", body)).toEqual(["naming-examples"]);
    });

    it("tolerates a few hedges but flags a hedge in every other sentence", () => {
      const light =
        "They repair rather than build. ".repeat(1) +
        "Four arms brace and turn a fastener at once. ".repeat(30);
      expect(kindsFor("Technology", light)).toEqual([]);
      const heavy = "It is a bias, not a compulsion. They repair. ".repeat(40);
      expect(kindsFor("Technology", heavy)).toEqual(["hedging"]);
    });
  });

  it("keeps its section list in step with the prompt's output contract", () => {
    for (const section of [
      ...ALIEN_RACE_CONTENT_SECTIONS,
      ...ALIEN_RACE_LORE_SECTIONS,
    ]) {
      expect(ALIEN_RACE_OUTPUT_CONTRACT.split("\n")).toContain(`## ${section}`);
    }
  });
});
