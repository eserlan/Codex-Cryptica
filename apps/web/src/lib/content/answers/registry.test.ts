import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import {
  getAnswer,
  getAllAnswers,
  getAllAnswerSlugs,
  getIndexableAnswers,
  getRelatedAnswers,
  answerPath,
} from "./registry";
import {
  AnswerConfigSchema,
  AnswerTableBlockSchema,
  type AnswerConfig,
} from "./schema";
import { answers } from "./pages";
import { findIntentOwner, getDiscoveryEntries } from "../discovery/registry";
import { getAllLandingPageSlugs } from "../for/registry";
import { getAllExampleSlugs } from "../examples/registry";
import { HEIST_TOPIC_CONFIG } from "../topics/heists";
import { PUZZLE_TOPIC_CONFIG } from "../topics/puzzles";
import { PIRATE_TOPIC_CONFIG } from "../topics/pirates";
import { SOLO_RPG_TOPIC_CONFIG } from "../topics/solo-rpg";
import { DND_TOPIC_CONFIG } from "../topics/dnd";
import { NEW_GM_TOPIC_CONFIG } from "../topics/new-gm";
import { DND_BEGINNERS_TOPIC_CONFIG } from "../topics/dnd-beginners";
import { STAR_SYSTEMS_TOPIC_CONFIG } from "../topics/star-systems";
import { MAGIC_SYSTEMS_TOPIC_CONFIG } from "../topics/magic-systems";
import { CRIME_CAMPAIGNS_TOPIC_CONFIG } from "../topics/crime-campaigns";
import { solutions } from "#lib/config/seo-pages.js";
import { featuresConfig } from "#lib/config/seo-features.js";
import { match as isGeneratorSlug } from "../../../params/generator_slug";
import {
  buildAnswerFaqJsonLd,
  buildAnswerBreadcrumbJsonLd,
  buildAnswerIndexJsonLd,
} from "./json-ld";

const makeAnswer = (
  overrides: Partial<AnswerConfig> & Pick<AnswerConfig, "slug">,
): AnswerConfig =>
  AnswerConfigSchema.parse({
    question: "Test question?",
    kind: "definition",
    shortAnswer: "A direct answer that stands on its own.",
    sections: [
      { kind: "prose", heading: "Why", paragraphs: ["Because of reasons."] },
    ],
    relatedAnswers: [],
    category: "worldbuilding",
    publishedAt: "2026-01-01",
    seo: { title: "Test", description: "Test description" },
    ...overrides,
  });

const mockRegistry: Record<string, AnswerConfig> = {
  alpha: makeAnswer({ slug: "alpha", relatedAnswers: ["beta", "missing"] }),
  beta: makeAnswer({ slug: "beta" }),
};

describe("answer registry", () => {
  it("keeps character and world development overlap acknowledgements reciprocal", () => {
    const characterAndWorld =
      answers["should-i-develop-my-characters-or-my-world-first"];
    const overlaps = [
      [
        "how-do-you-start-worldbuilding-from-scratch",
        "answer-worldbuilding-from-scratch",
      ],
      [
        "how-do-i-start-worldbuilding-for-a-novel-or-short-story",
        "answer-worldbuilding-for-fiction-writers",
      ],
      [
        "where-do-worldbuilding-ideas-come-from",
        "answer-worldbuilding-ideas-inspiration",
      ],
    ] as const;

    for (const [slug, intentId] of overlaps) {
      const relatedAnswer = answers[slug];

      expect(characterAndWorld.discovery?.acknowledgedOverlap).toContainEqual(
        expect.objectContaining({
          with: intentId,
          reason: expect.any(String),
        }),
      );
      expect(relatedAnswer.discovery?.acknowledgedOverlap).toContainEqual(
        expect.objectContaining({
          with: characterAndWorld.discovery?.id,
          reason: expect.any(String),
        }),
      );
    }
  });

  it("keeps settlement geography overlap acknowledgements reciprocal", () => {
    const geography =
      answers["how-do-i-design-a-geographically-realistic-town-or-village"];
    const overlaps = [
      ["what-should-an-rpg-settlement-contain", "answer-settlement-contents"],
      [
        "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
        "answer-settlement-production-imports-exports",
      ],
      [
        "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
        "answer-trade-routes-shape-cities-kingdoms",
      ],
      [
        "how-do-you-create-a-fantasy-city-that-feels-alive",
        "answer-living-fantasy-city",
      ],
    ] as const;

    for (const [slug, intentId] of overlaps) {
      const relatedAnswer = answers[slug];

      expect(geography.discovery?.acknowledgedOverlap).toContainEqual(
        expect.objectContaining({
          with: intentId,
          reason: expect.any(String),
        }),
      );
      expect(relatedAnswer.discovery?.acknowledgedOverlap).toContainEqual(
        expect.objectContaining({
          with: geography.discovery?.id,
          reason: expect.any(String),
        }),
      );
    }
  });

  it("distinguishes seasonally farmable floodplain from persistently wet ground", () => {
    const geography =
      answers["how-do-i-design-a-geographically-realistic-town-or-village"];
    const floodGuidance = geography.sections.find(
      (section) =>
        section.kind === "prose" &&
        section.heading ===
          "Start with water, but think beyond a blue line on the map",
    );
    const climateTable = geography.sections.find(
      (section) =>
        section.kind === "table" &&
        section.heading === "Let climate and country change the layout",
    );

    expect(floodGuidance?.kind).toBe("prose");
    if (floodGuidance?.kind !== "prose") return;

    expect(floodGuidance.paragraphs).toContain(
      "Treat flood risk as part of the water decision, not an afterthought. Homes, granaries and workshops that must stay dry belong on a raised terrace, a low ridge or the higher bank. Persistently wet ground suits meadow, grazing or fisheries; seasonally flooded land may support crops when drainage, flood timing and crop choice permit. Building directly on the bank buys easy access and pays for it in ruined stores, undermined walls and streets that become channels. A settlement that has lived with a river for generations shows that bargain in its levels: quays and boathouses low, homes and stored food high, and a lane or bank marking where people expect the water to reach.",
    );

    expect(climateTable?.kind).toBe("table");
    if (climateTable?.kind !== "table") return;

    expect(climateTable.rows).toContainEqual([
      "River valley",
      "Wells and river intakes, with flood levels deciding which bank and terrace can hold homes and stores.",
      "Homes and granaries on the terrace; seasonally flooded ground may support crops where drainage and flood timing permit, while persistently wet areas suit meadow or fisheries; quay and mill low, one bridge shaping the market and gates.",
    ]);
  });

  it("keeps an actionable checklist in the modern-city answer", () => {
    const answer =
      answers["how-do-i-portray-a-believable-modern-city-in-an-urban-rpg"];
    const checklist = answer.sections.find(
      (section) => section.kind === "checklist",
    );

    expect(checklist?.kind).toBe("checklist");
    if (checklist?.kind !== "checklist") return;

    expect(checklist.heading).toBe(
      "Start with one block and let play expand it",
    );
    expect(checklist.items.length).toBeGreaterThanOrEqual(5);
    expect(checklist.items).toContain(
      "Choose one neighbourhood and name the block, bus stop, shop, and doorway the coterie will actually use.",
    );
    expect(checklist.items).toContain(
      "After the session, note what the players touched, any change caused by their actions or an established routine, and one question to research before next time.",
    );
  });

  it("keeps the secret-door answer's worked example and actionable checklist", () => {
    const answer = answers["how-do-i-run-secret-doors-in-dnd"];
    const example = answer.sections.find(
      (section) => section.kind === "example",
    );

    expect(example?.kind).toBe("example");
    if (example?.kind !== "example") return;

    expect(example.heading).toBe("Worked example: a DC 15 stone door");
    expect(example.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          term: "Noticing: passive success locates the door",
          text: expect.stringContaining(
            "No active check is needed to detect it again.",
          ),
        }),
        expect.objectContaining({
          term: "Alternative: passive detection fails, then they search",
          text: expect.stringContaining(
            "one active Perception check with advantage",
          ),
        }),
        expect.objectContaining({
          term: "Active search, on a failure instead",
          text: expect.stringContaining(
            "Any new roll follows a genuinely different approach.",
          ),
        }),
      ]),
    );
    expect(answer.sections).toContainEqual(
      expect.objectContaining({
        kind: "checklist",
        heading: "Before you hide a secret door",
        items: expect.arrayContaining([
          "Write down the clue in concrete terms: what a character can see, feel, hear or measure, and where it can be noticed from.",
          "Classify the door as optional or essential. If it is essential, prepare an alternate clue, route or costly recovery before the session, not during the stall.",
        ]),
      }),
    );
  });

  it("keeps an actionable practice checklist in the NPC roleplay answer", () => {
    const answer = answers["how-do-i-roleplay-npcs-if-im-not-good-at-acting"];

    expect(answer.sections).toContainEqual(
      expect.objectContaining({
        kind: "checklist",
        heading: "A small, optional exercise for next session",
        items: expect.arrayContaining([
          "Write the NPC's name and role.",
          "Note what they want in this scene and their starting attitude toward the party.",
        ]),
      }),
    );
  });

  it("offers a personality profile as a focused portrayal tool in the NPC roleplay Answer", () => {
    const answer = answers["how-do-i-roleplay-npcs-if-im-not-good-at-acting"];
    expect(answer.relatedTools).toContainEqual(
      expect.objectContaining({
        href: "/generators/personality",
        description: expect.stringContaining("reactions under pressure"),
      }),
    );
  });

  it("keeps the captive recruitment answer's practical prep checklist", () => {
    const answer =
      answers[
        "how-do-i-handle-players-who-keep-trying-to-recruit-defeated-enemies"
      ];

    expect(answer.sections).toContainEqual(
      expect.objectContaining({
        kind: "checklist",
        heading: "Before you bring a captive into the next big scene",
        items: expect.arrayContaining([
          "What does the card suggest, and what has changed since you wrote it?",
          "Are captivity and cooperation both present? Have loyalty or convictions changed independently?",
          "Before any social check, state the narrow deal on the table and the line that is not being rolled for. Roll only where the outcome is genuinely open.",
          "What options are physically possible from their location, restraints, and the party's actions?",
        ]),
      }),
    );
  });

  it("registers story arc planning as its own workflow intent", () => {
    const answer = answers["how-do-i-plan-story-arcs-for-an-rpg-campaign"];
    const entry = getDiscoveryEntries().find(
      (candidate) => candidate.canonicalPath === `/answers/${answer.slug}`,
    );

    expect(entry).toMatchObject({
      id: "answer-plan-story-arcs-rpg-campaign",
      primaryIntent: "how to plan story arcs for an rpg campaign",
      userJob: "adopt-workflow",
    });
  });

  it("prioritises first-game guidance and the character-sheet guide for packing readers", () => {
    const answer = answers["what-do-i-need-to-bring-to-my-first-dnd-game"];

    expect(answer.relatedAnswers.slice(0, 2)).toEqual([
      "what-should-a-new-dnd-player-know-before-their-first-game",
      "how-do-i-read-a-dnd-character-sheet-as-a-beginner",
    ]);
    expect(answer.discovery?.relatedIntents).toContain(
      "answer-new-dnd-player-first-game",
    );
    expect(answer.discovery?.relatedIntents).toContain(
      "answer-read-dnd-character-sheet-beginner",
    );
    expect(answer.relatedTools.map((tool) => tool.href)).not.toContain(
      "/generators/dnd-npc",
    );
  });

  it("records the new D&D player's distinct audience from GM startup guides", () => {
    const overlaps = [
      [
        "what-should-a-new-dnd-player-know-before-their-first-game",
        "answer-start-dnd-campaign",
      ],
      ["how-do-i-start-a-dnd-campaign", "answer-new-dnd-player-first-game"],
      [
        "what-should-a-new-dnd-player-know-before-their-first-game",
        "answer-first-time-gm-hub",
      ],
      [
        "how-do-i-start-gming-for-the-first-time",
        "answer-new-dnd-player-first-game",
      ],
    ] as const;

    for (const [slug, relatedIntent] of overlaps) {
      const answer = answers[slug];
      expect(answer?.discovery?.acknowledgedOverlap).toContainEqual(
        expect.objectContaining({
          with: relatedIntent,
          reason: expect.any(String),
        }),
      );
    }
  });

  it("points first-game readers to the character-sheet guide without raw Markdown", () => {
    const answer =
      answers["what-should-a-new-dnd-player-know-before-their-first-game"];
    const sheetIntro = answer.sections.find(
      (section) =>
        section.kind === "list" &&
        section.heading === "You do not need to memorise your character sheet",
    );

    expect(
      sheetIntro?.kind === "list" ? sheetIntro.intro : undefined,
    ).not.toMatch(/\[[^\]]+\]\([^)]+\)/);
    expect(answer.relatedAnswers).toContain(
      "how-do-i-read-a-dnd-character-sheet-as-a-beginner",
    );
    expect(
      getAnswer("how-do-i-read-a-dnd-character-sheet-as-a-beginner"),
    ).toBeDefined();
  });

  it("links the optional D&D beginner guide through the structured topic links", () => {
    const answer = answers["how-do-i-get-my-friends-interested-in-playing-dnd"];
    const homeworkAdvice = answer.sections.find(
      (section) =>
        section.kind === "list" &&
        section.heading === "Eight ways to make the first invitation work",
    );
    const beginnerPreview =
      homeworkAdvice?.kind === "list"
        ? homeworkAdvice.items.find(
            (item) => item.term === "Remove required homework",
          )
        : undefined;

    expect(beginnerPreview?.text).not.toMatch(/\[[^\]]+\]\([^)]+\)/);
    expect(answer.relatedTopics).toContainEqual(
      expect.objectContaining({ href: "/topics/dnd-beginners" }),
    );
  });

  it("records the bard answer's distinct scope from adjacent specialist answers", () => {
    const overlaps = [
      [
        "how-do-i-run-a-bard-or-face-without-sidelining-the-party",
        "answer-run-investigator-without-sidelining-party",
      ],
      [
        "how-do-i-run-a-bard-or-face-without-sidelining-the-party",
        "answer-fantasy-character-roles",
      ],
      [
        "how-do-i-run-an-investigator-without-sidelining-the-party",
        "answer-run-bard-face-without-sidelining-party",
      ],
      [
        "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
        "answer-run-bard-face-without-sidelining-party",
      ],
    ] as const;

    for (const [slug, relatedIntent] of overlaps) {
      const answer = answers[slug];
      expect(answer?.discovery?.acknowledgedOverlap).toContainEqual(
        expect.objectContaining({
          with: relatedIntent,
          reason: expect.any(String),
        }),
      );
    }
  });

  it("records the combat-turn answer's distinct scope from the beginner-start answer", () => {
    const answer = answers["what-can-i-do-on-my-turn-in-dnd-combat"];

    expect(answer?.discovery?.acknowledgedOverlap).toContainEqual(
      expect.objectContaining({
        with: "answer-beginner-start",
        reason: expect.any(String),
      }),
    );
  });

  it("describes Ready and Dodge without overstating their 2024 rules", () => {
    const answer = answers["what-can-i-do-on-my-turn-in-dnd-combat"];
    const options = answer.sections.find(
      (section) =>
        section.kind === "list" &&
        section.heading === "You do not have to attack every turn",
    );
    const ready =
      options?.kind === "list"
        ? options.items.find(
            (item) => item.term === "Control what the enemies can see or reach",
          )
        : undefined;
    const example = answer.sections.find(
      (section) =>
        section.kind === "example" &&
        section.heading ===
          "Worked example: the same round, two levels of preparation",
    );
    const menuDriven =
      example?.kind === "example"
        ? example.items?.find((item) => item.term === "The menu-driven version")
        : undefined;

    expect(ready?.text).toContain(
      "you can use your reaction to respond; you can also ignore the trigger",
    );
    expect(ready?.text).not.toContain(
      "spend your reaction to respond or ignore it",
    );
    expect(menuDriven?.text).toContain("if the fighter can see the attacker");
  });

  it("records the character-sheet answer's distinct scope from combat turns", () => {
    const answer = answers["how-do-i-read-a-dnd-character-sheet-as-a-beginner"];

    expect(answer?.discovery?.acknowledgedOverlap).toContainEqual(
      expect.objectContaining({
        with: "answer-what-can-i-do-on-my-turn-in-dnd-combat",
        reason: expect.any(String),
      }),
    );
  });

  it("cross-links combat engagement and combat pacing answers", () => {
    const engagement =
      answers[
        "how-do-i-keep-players-engaged-during-other-players-turns-in-combat"
      ];
    const pacing =
      answers["how-do-i-make-combat-faster-without-making-it-less-exciting"];

    expect(engagement.relatedAnswers).toContain(pacing.slug);
    expect(pacing.relatedAnswers).toContain(engagement.slug);
  });

  it("connects the solo crime sandbox answer to the live crime cluster", () => {
    const solo = answers["how-do-you-run-a-solo-crime-sandbox-rpg"];
    const heat =
      answers["how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg"];
    const gta = answers["how-do-you-run-a-gta-inspired-tabletop-rpg-campaign"];
    const crimeLinks = [
      heat.slug,
      gta.slug,
      "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
      "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
    ];

    for (const slug of crimeLinks) {
      expect(answers[slug], slug).toBeDefined();
      expect(solo.relatedAnswers).toContain(slug);
    }
    expect(heat.relatedAnswers).toContain(solo.slug);
    expect(gta.relatedAnswers).toContain(solo.slug);
    expect(solo.discovery?.acknowledgedOverlap).toContainEqual(
      expect.objectContaining({
        with: "answer-wanted-levels-heat-tabletop-rpg",
        reason: expect.any(String),
      }),
    );
    const heatClock = solo.sections
      .flatMap((section) => (section.kind === "list" ? section.items : []))
      .find((item) => item.term === "One heat clock");
    expect(heatClock?.text).toContain(`](/answers/${heat.slug})`);
    expect(heatClock?.text).toContain("At any level, clear two segments");
    expect(solo.relatedAnswers).not.toContain(solo.slug);
    expect(new Set(solo.relatedAnswers).size).toBe(solo.relatedAnswers.length);
  });

  it("connects the criminal underworld answer to the live crime cluster", () => {
    const underworld =
      answers["how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg"];
    const gta = answers["how-do-you-run-a-gta-inspired-tabletop-rpg-campaign"];

    for (const slug of [
      gta.slug,
      "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
      "how-do-you-run-an-open-world-urban-sandbox-campaign",
    ]) {
      expect(underworld.relatedAnswers).toContain(slug);
      expect(answers[slug].relatedAnswers).toContain(underworld.slug);
    }
    expect(underworld.discovery?.acknowledgedOverlap).toContainEqual(
      expect.objectContaining({
        with: "answer-gta-inspired-tabletop-campaign",
      }),
    );
    expect(gta.discovery?.acknowledgedOverlap).toContainEqual(
      expect.objectContaining({ with: "answer-criminal-underworld" }),
    );
  });

  it("keeps the large-group combat pacing phrasing with its new answer", () => {
    expect(
      findIntentOwner(
        "how to speed up dnd combat with many players",
        getDiscoveryEntries(),
      )?.id,
    ).toBe("answer-faster-exciting-combat");
  });

  it("describes the Session Prep Builder as hook-driven rather than vault-integrated", () => {
    const answer = answers["how-do-i-organise-a-dnd-campaign"];
    const builder = answer.relatedTools?.find(
      (tool) => tool.href === "/tools/session-prep-builder",
    );
    const connection = answer.codexConnection?.paragraphs.join(" ") ?? "";

    expect(builder?.description).toContain("Turn a hook or campaign situation");
    expect(builder?.description).not.toMatch(
      /pull(?:s)? .+ into one run sheet/i,
    );
    expect(connection).toContain("starts from your hook or situation");
    expect(connection).toContain(
      "does not automatically pull in linked Vault facts",
    );
    expect(connection).toContain(
      "promote new facts back into the pages they belong to",
    );
  });

  it("keeps the civilisation capability habits heading aligned with its items", () => {
    const habits = answers[
      "how-do-i-give-different-civilisations-distinct-strengths-and-weaknesses"
    ].sections.find(
      (section) =>
        section.kind === "list" &&
        section.heading?.includes("habits that keep strengths honest"),
    );

    expect(habits?.kind).toBe("list");
    if (habits?.kind === "list") {
      expect(habits.heading).toBe("Eight habits that keep strengths honest");
      expect(habits.items).toHaveLength(8);
    }
  });

  it("links the army-battle answer to Pathfinder's troop rules", () => {
    const armyBattle =
      answers[
        "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army"
      ];
    const pathfinder = armyBattle.systemsThatSupportThis?.find(
      (system) => system.system === "Pathfinder Second Edition",
    );

    expect(pathfinder?.href).toBe("https://2e.aonprd.com/Rules.aspx?ID=3365");
  });

  it("keeps the squad worked example's casualty counts consistent", () => {
    const squad =
      answers["how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg"];
    const example = squad.sections.find(
      (section) => section.kind === "example",
    );
    if (!example || example.kind !== "example") {
      throw new Error("Squad worked example is missing");
    }
    expect(example.heading).toBe("Worked example: five orcs become one squad");
    expect(example.items?.some((item) => item.term === "Why it works")).toBe(
      true,
    );
    const checklist = squad.sections.find(
      (section) => section.kind === "checklist",
    );
    expect(checklist?.kind).toBe("checklist");
    if (checklist?.kind === "checklist") {
      expect(checklist.heading).toBe("Squad prep checklist");
      expect(checklist.items.length).toBeGreaterThanOrEqual(2);
    }

    const roundOne = example.items?.[1]?.text;
    const roundTwo = example.items?.[2]?.text;

    expect(roundOne).toContain("track from 30 to 24");
    expect(roundOne).toContain(
      "track to 12 and removing two more ordinary orcs",
    );
    expect(roundOne).toContain("two orcs are left");
    expect(roundOne).toContain("attack bonus is +5");
    expect(roundTwo).toContain("track falls from 12 to 6");
    expect(roundTwo).toContain(
      "one ordinary orc and removing the sergeant's +1",
    );
    expect(roundTwo).toContain("8 + 2 = 10, below DC 12");
  });

  it("uses rendered related-answer links instead of Markdown in squad copy", () => {
    const squad =
      answers["how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg"];
    const paragraphs = squad.sections.flatMap((section) =>
      section.kind === "prose" ? section.paragraphs : [],
    );
    const pathfinder = squad.systemsThatSupportThis?.find(
      (system) => system.system === "Pathfinder 2e",
    );

    expect(squad.relatedAnswers).toEqual(
      expect.arrayContaining([
        "how-do-i-make-combat-faster-without-making-it-less-exciting",
        "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army",
        "which-tabletop-rpgs-have-squad-and-mass-battle-rules",
      ]),
    );
    expect(paragraphs.join(" ")).not.toMatch(/\[[^\]]+\]\(/);
    expect(pathfinder?.rationale).not.toMatch(/\[[^\]]+\]\(/);
    expect(pathfinder?.href).toBe("https://2e.aonprd.com/Rules.aspx?ID=3365");
  });

  it("matches the economic hooks example heading to its brief cases", () => {
    const example = answers[
      "how-do-i-turn-economic-pressures-into-rpg-adventure-hooks"
    ].sections.find((section) => section.kind === "example");

    expect(example?.heading).toBe(
      "Worked example: the blocked pass and two more in brief",
    );
    expect(
      example?.items?.filter(
        (item) =>
          item.term !== "The full situation" && item.term !== "Why it works",
      ),
    ).toHaveLength(2);
  });

  it("keeps the player-owned business complication count aligned with its discovery summary", () => {
    const business =
      answers["how-do-i-run-a-campaign-where-the-players-own-a-business"];
    const complications = business.sections.find(
      (section) =>
        section.kind === "list" &&
        section.heading === "Turn complications into adventure hooks",
    );

    expect(complications?.kind).toBe("list");
    if (complications?.kind === "list") {
      expect(complications.items).toHaveLength(10);
    }
    expect(business.discovery?.uniqueValue).toContain(
      "ten adventure-generating complications",
    );
  });

  it("keeps the guild example's contract cut separate from day-job dues", () => {
    const guild =
      answers[
        "how-should-a-fantasy-adventuring-guild-handle-wages-dues-and-shared-expenses"
      ];
    const example = guild.sections.find(
      (section) =>
        section.kind === "example" &&
        section.heading?.startsWith("Worked example: the Grey Lanterns"),
    );
    const hybrid =
      example?.kind === "example"
        ? example.items?.find((item) => item.term === "The clear hybrid")
        : undefined;

    expect(hybrid?.text).toContain("72 silver goes to the hall");
    expect(hybrid?.text).toContain("108 silver split four ways");
    expect(hybrid?.text).toContain(
      "That bounty is not charged the 30 percent wage contribution a second time",
    );
    expect(hybrid?.text).toContain(
      "steady worker contributes from their actual day-job pay",
    );
  });

  describe("getAnswer", () => {
    it("returns the parsed answer for a known slug", () => {
      expect(getAnswer("alpha", mockRegistry)?.slug).toBe("alpha");
    });

    it("returns undefined for an unknown slug", () => {
      expect(getAnswer("nope", mockRegistry)).toBeUndefined();
    });
  });

  describe("getAllAnswers", () => {
    it("returns every answer in registration order", () => {
      expect(getAllAnswers(mockRegistry).map((a) => a.slug)).toEqual([
        "alpha",
        "beta",
      ]);
    });
  });

  describe("getAllAnswerSlugs", () => {
    it("returns the slugs used for prerendering and the sitemap", () => {
      expect(getAllAnswerSlugs(mockRegistry)).toEqual(["alpha", "beta"]);
    });
  });

  describe("getIndexableAnswers", () => {
    it("filters out noindex: true answers while retaining omitted/false and keeping all slugs registered", () => {
      const registryWithNoindex: Record<string, AnswerConfig> = {
        alpha: makeAnswer({ slug: "alpha" }),
        beta: makeAnswer({ slug: "beta", noindex: false }),
        hidden: makeAnswer({ slug: "hidden", noindex: true }),
      };

      expect(
        getIndexableAnswers(registryWithNoindex).map((a) => a.slug),
      ).toEqual(["alpha", "beta"]);
      expect(getAllAnswerSlugs(registryWithNoindex)).toContain("hidden");
      expect(getIndexableAnswers(mockRegistry)).toEqual(
        getAllAnswers(mockRegistry),
      );
    });
  });

  describe("getRelatedAnswers", () => {
    it("resolves related slugs to their configs", () => {
      const related = getRelatedAnswers(mockRegistry.alpha, mockRegistry);
      expect(related.map((a) => a.slug)).toEqual(["beta"]);
    });

    it("drops slugs that no longer exist rather than throwing", () => {
      // "missing" is in alpha's relatedAnswers but not in the registry.
      expect(() =>
        getRelatedAnswers(mockRegistry.alpha, mockRegistry),
      ).not.toThrow();
      expect(getRelatedAnswers(mockRegistry.beta, mockRegistry)).toEqual([]);
    });
  });

  describe("answerPath", () => {
    it("defaults to /answers/<slug>", () => {
      expect(answerPath(mockRegistry.alpha)).toBe("/answers/alpha");
    });

    it("honours an explicit canonical when one is set", () => {
      const custom = makeAnswer({
        slug: "gamma",
        seo: {
          title: "T",
          description: "D",
          canonical: "/answers/other-slug",
        },
      });
      expect(answerPath(custom)).toBe("/answers/other-slug");
    });
  });
});

describe("answer schema", () => {
  it("rejects a slug that is not kebab-case", () => {
    expect(() => makeAnswer({ slug: "Not Kebab" })).toThrow();
  });

  it("rejects an answer with no sections", () => {
    expect(() => makeAnswer({ slug: "empty", sections: [] })).toThrow();
  });

  it("rejects an external or relative related link href", () => {
    expect(() =>
      makeAnswer({
        slug: "bad-link",
        relatedTools: [
          {
            title: "Elsewhere",
            description: "Off site",
            href: "https://example.com",
          },
        ],
      }),
    ).toThrow();
  });

  it("accepts a prose block with an optional cta", () => {
    const answer = makeAnswer({
      slug: "with-cta",
      sections: [
        {
          kind: "prose",
          heading: "CTA Test",
          paragraphs: ["Paragraph text."],
          cta: {
            text: "Click Here",
            href: "https://example.com",
            external: true,
            disclosure: "Partner link",
          },
        },
      ],
    });
    expect(answer.sections[0]).toHaveProperty("cta");
  });

  it("accepts an answer with optional seo image and alt text", () => {
    const answer = makeAnswer({
      slug: "with-image",
      seo: {
        title: "Test Image Title",
        description: "Test description with image.",
        image: "https://assets.codexcryptica.com/og/test-image.jpg",
        imageAlt: "A scenic road path illustration",
      },
    });
    expect(answer.seo.image).toBe(
      "https://assets.codexcryptica.com/og/test-image.jpg",
    );
    expect(answer.seo.imageAlt).toBe("A scenic road path illustration");
  });

  it("rejects an seo.image that is not a valid absolute URL", () => {
    expect(() =>
      makeAnswer({
        slug: "bad-image-url",
        seo: {
          title: "Test Image Title",
          description: "Test description with image.",
          image: "/relative/path/test-image.jpg",
          imageAlt: "A scenic road path illustration",
        },
      }),
    ).toThrow();
  });

  it("rejects an seo.imageAlt that is empty or too short to be meaningful", () => {
    expect(() =>
      makeAnswer({
        slug: "bad-image-alt",
        seo: {
          title: "Test Image Title",
          description: "Test description with image.",
          image: "https://assets.codexcryptica.com/og/test-image.jpg",
          imageAlt: "",
        },
      }),
    ).toThrow();
  });

  it("rejects a prose block with an empty cta text or href", () => {
    expect(() =>
      makeAnswer({
        slug: "bad-cta",
        sections: [
          {
            kind: "prose",
            paragraphs: ["Paragraph text."],
            cta: {
              text: "",
              href: "https://example.com",
            },
          },
        ],
      }),
    ).toThrow();
  });

  it("accepts an answer with a valid publishedAt date", () => {
    const answer = makeAnswer({
      slug: "with-date",
      publishedAt: "2026-09-04",
    });
    expect(answer.publishedAt).toBe("2026-09-04");
  });

  it("rejects an answer with an invalid publishedAt date format", () => {
    expect(() =>
      makeAnswer({
        slug: "bad-date",
        publishedAt: "04-09-2026",
      }),
    ).toThrow();
    expect(() =>
      makeAnswer({
        slug: "bad-date-string",
        publishedAt: "invalid",
      }),
    ).toThrow();
  });

  describe("systemsThatSupportThis", () => {
    it("accepts a valid list of system references", () => {
      const answer = makeAnswer({
        slug: "with-systems",
        systemsThatSupportThis: [
          {
            system: "Blades in the Dark",
            rationale: "Clocks give the mechanic a ready-made procedure.",
            href: "https://bladesinthedark.com/",
          },
        ],
      });
      expect(answer.systemsThatSupportThis).toHaveLength(1);
      expect(answer.systemsThatSupportThis?.[0].system).toBe(
        "Blades in the Dark",
      );
    });

    it("rejects an empty systemsThatSupportThis array", () => {
      expect(() =>
        makeAnswer({
          slug: "empty-systems",
          systemsThatSupportThis: [],
        }),
      ).toThrow();
    });

    it("rejects an entry missing a rationale", () => {
      expect(() =>
        makeAnswer({
          slug: "missing-rationale",
          systemsThatSupportThis: [
            {
              system: "Blades in the Dark",
              rationale: "",
              href: "https://bladesinthedark.com/",
            } as never,
          ],
        }),
      ).toThrow();
    });

    it("rejects a non-HTTPS href such as HTTP or javascript:", () => {
      expect(() =>
        makeAnswer({
          slug: "insecure-http-href",
          systemsThatSupportThis: [
            {
              system: "Blades in the Dark",
              rationale: "Clocks give the mechanic a ready-made procedure.",
              href: "http://bladesinthedark.com/",
            },
          ],
        }),
      ).toThrow();

      expect(() =>
        makeAnswer({
          slug: "unsafe-href",
          systemsThatSupportThis: [
            {
              system: "Blades in the Dark",
              rationale: "Clocks give the mechanic a ready-made procedure.",
              href: "javascript:alert(1)",
            },
          ],
        }),
      ).toThrow();
    });

    it("rejects a mailto: href", () => {
      expect(() =>
        makeAnswer({
          slug: "mailto-href",
          systemsThatSupportThis: [
            {
              system: "Blades in the Dark",
              rationale: "Clocks give the mechanic a ready-made procedure.",
              href: "mailto:test@example.com",
            },
          ],
        }),
      ).toThrow();
    });
  });
});

describe("published answers", () => {
  const published = getAllAnswers();

  it("avoids banned synthetic phrasing in the D&D session-prep answer", () => {
    const answer = answers["how-do-i-prepare-a-dnd-session"];

    expect(JSON.stringify(answer)).not.toMatch(/\b(vital|leverage)\b/i);
  });

  it("frames ruined-city routes as weighed trade-offs in the checklist", () => {
    const answer = answers["how-do-i-run-exploration-in-a-huge-ruined-city"];
    const checklist = answer.sections.find(
      (section) => section.kind === "checklist",
    );

    expect(checklist?.kind).toBe("checklist");
    if (checklist?.kind !== "checklist") return;

    expect(checklist.items[1]).toContain(
      "offer useful trade-offs where the city supports them",
    );
  });

  it("uses the project term Labels in the magical-inequality Codex guidance", () => {
    const answer =
      answers["how-does-magic-create-social-classes-and-inequality"];

    expect(answer.codexConnection?.paragraphs.join(" ")).toContain(
      "Label households and quarters",
    );
  });

  it("publishes at least eight distinct answers", () => {
    // The first content pack's acceptance bar (#2564).
    expect(published.length).toBeGreaterThanOrEqual(8);
  });

  it("specifies a valid publishedAt date on every answer", () => {
    for (const answer of published) {
      expect(answer.publishedAt).toBeDefined();
      expect(answer.publishedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("keys every answer by its own slug", () => {
    for (const [key, answer] of Object.entries(answers)) {
      expect(key).toBe(answer.slug);
    }
  });

  it("gives every answer a unique question and unique metadata", () => {
    const questions = published.map((a) => a.question.toLowerCase());
    const titles = published.map((a) => a.seo.title);
    const descriptions = published.map((a) => a.seo.description);
    expect(new Set(questions).size).toBe(questions.length);
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(descriptions).size).toBe(descriptions.length);
  });

  it("uses a hosted map image for the map-making tool answer", () => {
    expect(answers["what-rpg-map-making-tool-should-i-use"].seo.image).toBe(
      "https://assets.codexcryptica.com/og/point-crawl-vs-hex-crawl.jpg",
    );
  });

  it("distinguishes ordinary combat from killing surrendered enemies", () => {
    const answer =
      answers["what-do-you-do-with-murder-hobos-in-an-rpg-campaign"];
    const opening = answer.sections[0];

    expect(opening.kind).toBe("prose");
    if (opening.kind !== "prose") return;

    expect(opening.paragraphs[0]).toContain(
      "kills bandits during a fight the table chose to have",
    );
    expect(opening.paragraphs[0]).not.toContain("captured spy");
  });

  it("keeps the player-notes recap within the facts in its worked example", () => {
    const answer = answers["how-do-i-take-useful-rpg-notes-during-play"];
    const example = answer.sections.find(
      (section) => section.kind === "example",
    );
    expect(example?.kind).toBe("example");
    if (example?.kind !== "example") return;

    const recap = example.items?.find(
      (item) =>
        item.term ===
        "Four-bullet recap built from those notes after the session",
    )?.text;

    expect(recap).toContain(
      "A dockside rumour says the warehouse fire was deliberate; its cause is unknown.",
    );
    expect(recap).toContain(
      "its possible council connection is only a theory and needs checking.",
    );
    expect(recap).not.toContain("fire was probably deliberate");
    expect(recap).toContain(
      "Kelm, who had been asking about smugglers, is missing.",
    );
    expect(recap).not.toContain("Glass Guild may be involved");
    expect(recap).not.toContain("last seen near Low Quay");
  });

  it("never links to an answer that does not exist", () => {
    const slugs = new Set(getAllAnswerSlugs());
    for (const answer of published) {
      for (const related of answer.relatedAnswers) {
        expect(slugs, `${answer.slug} → ${related}`).toContain(related);
      }
    }
  });

  it("gives the correct healing-potion dice example", () => {
    const answer = answers["which-dice-do-i-roll-in-dnd-and-when"];
    const diceSection = answer.sections.find(
      (section) =>
        section.kind === "list" &&
        section.heading === "The other dice: damage, healing and amounts",
    );

    expect(diceSection?.kind).toBe("list");
    if (diceSection?.kind !== "list") return;

    const diceExamples = diceSection.items.find(
      (item) => item.term === "d4, d6, d8, d10, d12",
    )?.text;

    expect(diceExamples).toContain(
      "common [2024 Potion of Healing](https://www.dndbeyond.com/magic-items/8960641-potion-of-healing) restores 2d4 + 2 hit points",
    );
  });

  it("explains the natural 1 and 20 exceptions for attack rolls", () => {
    const answer = answers["which-dice-do-i-roll-in-dnd-and-when"];
    const attackRoll = answer.sections
      .filter((section) => section.kind === "list")
      .flatMap((section) => section.items)
      .find((item) => item.term === "Attack rolls");

    expect(attackRoll?.text).toContain(
      "a natural 20 always hits, and a natural 1 always misses",
    );
  });

  it("records the distinct scope of the D&D dice and character-sheet answers", () => {
    const overlap = answers[
      "which-dice-do-i-roll-in-dnd-and-when"
    ].discovery?.acknowledgedOverlap?.find(
      (entry) => entry.with === "answer-read-dnd-character-sheet-beginner",
    );

    expect(overlap?.reason).toContain(
      "choosing dice and resolving common rolls",
    );
  });

  it("records the distinct scope of the D&D dice and combat-turn answers", () => {
    const overlap = answers[
      "which-dice-do-i-roll-in-dnd-and-when"
    ].discovery?.acknowledgedOverlap?.find(
      (entry) => entry.with === "answer-what-can-i-do-on-my-turn-in-dnd-combat",
    );

    expect(overlap?.reason).toContain(
      "which dice resolve checks, attacks, saves, and damage",
    );
  });

  it("never links an answer to itself", () => {
    for (const answer of published) {
      expect(answer.relatedAnswers).not.toContain(answer.slug);
    }
  });

  it("does not duplicate any slug in relatedAnswers", () => {
    for (const answer of published) {
      expect(
        new Set(answer.relatedAnswers).size,
        `${answer.slug} has duplicate relatedAnswers`,
      ).toBe(answer.relatedAnswers.length);
    }
  });

  it("keeps relatedAnswers symmetric across all published answers", () => {
    for (const answer of published) {
      for (const relatedSlug of answer.relatedAnswers) {
        const target = answers[relatedSlug];
        expect(target, `${answer.slug} → ${relatedSlug}`).toBeDefined();
        expect(
          target.relatedAnswers,
          `${relatedSlug} should link back to ${answer.slug}`,
        ).toContain(answer.slug);
      }
    }
  });

  it("cross-links every answer to at least one other answer", () => {
    for (const answer of published) {
      expect(
        answer.relatedAnswers.length,
        `${answer.slug} has no related answers`,
      ).toBeGreaterThan(0);
    }
  });

  it("keeps topic hubs out of the tool links", () => {
    for (const answer of published) {
      for (const tool of answer.relatedTools) {
        expect(
          tool.href.startsWith("/topics/"),
          `${answer.slug} puts topic hub ${tool.href} in relatedTools`,
        ).toBe(false);
      }
    }
  });

  it("only links to routes the site actually publishes", () => {
    // #2564 is explicit that answers must link to live capabilities only. A
    // hand-written href is the easiest thing on these pages to get wrong, so
    // it is checked against the same registries the routes are built from.
    const forSlugs = new Set(getAllLandingPageSlugs());
    const exampleSlugs = new Set(getAllExampleSlugs());
    const topicPaths = new Set([
      HEIST_TOPIC_CONFIG.canonicalPath,
      PUZZLE_TOPIC_CONFIG.canonicalPath,
      PIRATE_TOPIC_CONFIG.canonicalPath,
      DND_TOPIC_CONFIG.canonicalPath,
      NEW_GM_TOPIC_CONFIG.canonicalPath,
      DND_BEGINNERS_TOPIC_CONFIG.canonicalPath,
      STAR_SYSTEMS_TOPIC_CONFIG.canonicalPath,
      SOLO_RPG_TOPIC_CONFIG.canonicalPath,
      MAGIC_SYSTEMS_TOPIC_CONFIG.canonicalPath,
      CRIME_CAMPAIGNS_TOPIC_CONFIG.canonicalPath,
    ]);
    const toolPages = new Set([
      "cyberpunk-nomad-clan-generator",
      "dnd-npc-generator",
      "faction-generator",
      "fantasy-name-generator",
      "idea-developer",
      "quest-hook-generator",
      "rpg-npc-generator",
      "session-prep-builder",
      "vampire-clan-generator",
    ]);

    const sectionChecks: Record<string, (slug: string) => boolean> = {
      answers: (slug) => getAllAnswerSlugs().includes(slug),
      examples: (slug) => exampleSlugs.has(slug),
      for: (slug) => forSlugs.has(slug),
      generators: (slug) => isGeneratorSlug(slug),
      tools: (slug) => toolPages.has(slug),
      solutions: (slug) => slug in solutions,
      features: (slug) => slug in featuresConfig,
      topics: (slug) => topicPaths.has(`/topics/${slug}`),
    };
    const sectionIndexes = ["answers", "tools", "generators", "for"];

    const isLive = (href: string): boolean => {
      const [section, slug, ...rest] = href.replace(/^\//, "").split("/");
      if (rest.length > 0) return false;
      if (!slug) return sectionIndexes.includes(section);
      return Object.hasOwn(sectionChecks, section)
        ? sectionChecks[section](slug)
        : false;
    };

    for (const answer of published) {
      const hrefs = [
        ...answer.relatedTopics.map((topic) => topic.href),
        ...answer.relatedTools.map((t) => t.href),
        ...answer.relatedForPages.map((p) => p.href),
        ...(answer.codexConnection ? [answer.codexConnection.href] : []),
      ];
      for (const href of hrefs) {
        expect(isLive(href), `${answer.slug} links to dead route ${href}`).toBe(
          true,
        );
      }
    }
  });

  it("distinguishes 2014 and 2024 rules in the beginner character-sheet answer", () => {
    const answer = answers["how-do-i-read-a-dnd-character-sheet-as-a-beginner"];
    const abilityScores = answer.sections
      .filter((section) => section.kind === "list")
      .flatMap((section) => (section.kind === "list" ? section.items : []))
      .find(
        (item) => item.term === "Find the score and modifier by their labels",
      );
    const spellSlots = answer.sections
      .filter((section) => section.kind === "list")
      .flatMap((section) => (section.kind === "list" ? section.items : []))
      .find((item) => item.term === "Spell slots");
    const fighterExample = answer.sections.find(
      (section) => section.kind === "example",
    );
    const fighterWalkthrough =
      fighterExample?.kind === "example"
        ? fighterExample.items?.[1]?.text
        : undefined;

    expect(abilityScores?.text).toContain("labelled Strength");
    expect(abilityScores?.text).toContain("score of 16");
    expect(abilityScores?.text).toContain("signed modifier of +3");
    expect(abilityScores?.text).toContain(
      "the 2024 rules list prepared spells by class level",
    );
    expect(spellSlots?.text).toContain(
      "Warlocks regain all expended Pact Magic slots after a short or long rest",
    );
    expect(fighterWalkthrough).toContain(
      "one use under the 2014 rules or two at 1st level under the 2024 rules",
    );
    expect(fighterWalkthrough).toContain("a d20 result of 12 plus 5 gives 17");
    expect(fighterWalkthrough).toContain("do not add either again");
    expect(fighterWalkthrough).toContain("Resourceful");
  });

  it("requires an R2 OG image on every published answer", () => {
    // #2711 exempted the answers published before 2026-09-07; they now have
    // illustrations too, so the requirement covers every answer.
    for (const answer of published) {
      expect(answer.seo.image, `${answer.slug} is missing seo.image`).toMatch(
        /^https:\/\/assets\.codexcryptica\.com\/.+\.jpg$/,
      );
      expect(
        answer.seo.imageAlt?.trim().length ?? 0,
        `${answer.slug} is missing seo.imageAlt`,
      ).toBeGreaterThan(0);
    }
  });

  it("publishes the base-building decision table with consistent columns", () => {
    const answer = answers["what-ttrpgs-let-you-build-and-upgrade-a-base"];
    const table = answer.sections.find((section) => section.kind === "table");

    expect(table).toBeDefined();
    if (!table || table.kind !== "table") return;
    expect(table.headers).toEqual([
      "System",
      "Base model",
      "How central?",
      "Upgrade style",
      "Best fit",
    ]);
    expect(table.rows).toHaveLength(5);
    expect(table.rows.every((row) => row.length === table.headers.length)).toBe(
      true,
    );
  });

  it("rejects comparison table rows that do not match the column count", () => {
    const result = AnswerTableBlockSchema.safeParse({
      kind: "table",
      headers: ["System", "Best fit"],
      rows: [["Stonetop"]],
    });

    expect(result.success).toBe(false);
  });

  it("uses British English spellings, not American ones", () => {
    // The pack's editorial rule (#2564). A curated list rather than a broad
    // `\w+ize` pattern, which flags legitimate words like "assize" and "sized".
    const americanisms =
      /\b(?:organiz|recogniz|realiz|specializ|characteriz|apologiz|analyz|color|honor|behavior|rumor|favorite|neighbor|center|theater|catalog(?!ue)|gray|traveled|traveling|canceled|defense|offense|armor)\w*\b/i;
    for (const answer of published) {
      const { discovery: _discovery, ...readerFacing } = answer;
      const body = JSON.stringify(readerFacing);
      expect(body.match(americanisms)?.[0] ?? null, answer.slug).toBeNull();
    }
  });

  it("keeps titles and descriptions within a sensible length for search results", () => {
    for (const answer of published) {
      expect(answer.seo.title.length, answer.slug).toBeLessThanOrEqual(75);
      expect(answer.seo.description.length, answer.slug).toBeLessThanOrEqual(
        185,
      );
    }
  });

  it("publishes the travel answer page with complete framework sections and R2 image", () => {
    const travelAnswer =
      answers["how-do-you-make-travel-interesting-in-a-tabletop-rpg"];
    expect(travelAnswer).toBeDefined();
    expect(travelAnswer.kind).toBe("framework");
    expect(travelAnswer.seo.image).toMatch(
      /^https:\/\/assets\.codexcryptica\.com\/.+\.jpg$/,
    );
    expect(travelAnswer.seo.imageAlt?.trim().length ?? 0).toBeGreaterThan(0);
    expect(travelAnswer.sections.some((s) => s.kind === "example")).toBe(true);
    expect(travelAnswer.sections.some((s) => s.kind === "checklist")).toBe(
      true,
    );
    expect(travelAnswer.relatedAnswers).toContain(
      "what-makes-a-good-random-encounter",
    );
  });

  it("publishes the memorable NPCs answer page with complete framework sections and R2 image", () => {
    const npcAnswer =
      answers["how-do-you-make-npcs-memorable-without-lots-of-prep"];
    expect(npcAnswer).toBeDefined();
    expect(npcAnswer.kind).toBe("framework");
    expect(npcAnswer.seo.image).toMatch(
      /^https:\/\/assets\.codexcryptica\.com\/.+\.jpg$/,
    );
    expect(npcAnswer.seo.imageAlt?.trim().length ?? 0).toBeGreaterThan(0);
    expect(npcAnswer.sections.some((s) => s.kind === "example")).toBe(true);
    expect(npcAnswer.sections.some((s) => s.kind === "checklist")).toBe(true);
    expect(npcAnswer.relatedAnswers).toContain(
      "how-do-you-organise-npc-relationships",
    );
  });

  it("grounds pirate faction moves in fictional time and circumstance", () => {
    const answer =
      answers["how-do-i-make-rival-captains-navies-and-pirate-factions-matter"];
    const activeVersion = answer.sections.find(
      (section) =>
        section.kind === "example" &&
        section.heading ===
          "Worked example: the same sea, with and without active rivals",
    );
    expect(activeVersion?.kind).toBe("example");
    if (!activeVersion || activeVersion.kind !== "example") return;

    const text = activeVersion.items?.find(
      (item) => item.term === "The active version",
    )?.text;

    expect(text).toContain("step 2:");
    expect(text).toContain("On a week-long voyage");
    expect(text).toContain("time, ships, and orders");
    expect(text).toContain("letters of marque authorising licensed privateers");
    expect(text).toContain("those moves stall or change instead");
    expect(text).not.toContain(
      "(step 3: sloops now stop and search every brig)",
    );

    const clockGuidance = answer.sections
      .filter((section) => section.kind === "list")
      .flatMap((section) => section.items ?? [])
      .find((item) => item.term === "Clock with visible steps")?.text;
    expect(clockGuidance).toContain("move the clock backwards");
    expect(clockGuidance).toContain("scattered ships may have to regroup");
  });

  it("records the reciprocal scope of the sandbox and pirate faction answers", () => {
    const sandboxFactions =
      answers["how-do-you-run-factions-in-a-sandbox-campaign"];
    const pirateFactions =
      answers["how-do-i-make-rival-captains-navies-and-pirate-factions-matter"];

    expect(sandboxFactions?.discovery?.acknowledgedOverlap).toContainEqual({
      with: "answer-rival-captains-navies-pirate-factions-matter",
      reason: expect.any(String),
    });
    expect(pirateFactions?.discovery?.acknowledgedOverlap).toContainEqual({
      with: "answer-run-factions-sandbox",
      reason: expect.any(String),
    });
  });

  it("records the stealth mission overlap in both discovery entries", () => {
    const stealth = answers["how-do-i-run-a-stealth-mission-in-a-tabletop-rpg"];
    const relatedSlugs = [
      [
        "how-do-you-run-a-heist-in-a-tabletop-rpg",
        "answer-run-heist-in-tabletop-rpg",
      ],
      [
        "how-do-i-run-spies-and-infiltrators-in-an-rpg",
        "answer-run-spies-infiltrators-rpg",
      ],
      [
        "how-do-i-run-a-rogue-or-scout-without-splitting-the-party",
        "answer-run-rogue-scout-without-splitting-party",
      ],
      [
        "how-do-i-handle-players-who-keep-trying-to-recruit-defeated-enemies",
        "answer-recruit-defeated-enemies",
      ],
    ] as const;

    for (const [slug, intentId] of relatedSlugs) {
      const related = answers[slug];
      const stealthAcknowledgement =
        stealth.discovery?.acknowledgedOverlap?.find(
          (entry) => entry.with === intentId,
        );
      const relatedAcknowledgement =
        related.discovery?.acknowledgedOverlap?.find(
          (entry) =>
            entry.with === "answer-run-stealth-mission-in-tabletop-rpg",
        );

      expect(stealthAcknowledgement?.reason).toBeTruthy();
      expect(relatedAcknowledgement?.reason).toBeTruthy();
    }
  });

  it("publishes the short-session answer around one playable unit", () => {
    const shortSessionAnswer =
      answers["can-you-play-a-tabletop-rpg-in-30-minute-sessions"];
    expect(shortSessionAnswer).toBeDefined();
    expect(shortSessionAnswer.kind).toBe("framework");
    expect(shortSessionAnswer.sections[0].kind).toBe("prose");
    expect(
      shortSessionAnswer.sections[0].kind === "prose" &&
        shortSessionAnswer.sections[0].paragraphs.some((paragraph) =>
          paragraph.includes("one playable unit instead of several"),
        ),
    ).toBe(true);
    expect(shortSessionAnswer.sections.some((s) => s.kind === "example")).toBe(
      true,
    );
    expect(
      shortSessionAnswer.sections.some((s) => s.kind === "checklist"),
    ).toBe(true);
    expect(shortSessionAnswer.seo.image).toMatch(
      /^https:\/\/assets\.codexcryptica\.com\/.+\.jpg$/,
    );
  });

  it("keeps the one-shot pacing examples within three hours and in discovery indexes", () => {
    const pacingAnswer = answers["how-do-i-pace-an-rpg-one-shot"];
    expect(pacingAnswer.shortAnswer).toContain(
      "final 50 to 70 minutes of usable play",
    );
    const budgets = pacingAnswer.sections.find(
      (section) =>
        section.kind === "example" &&
        section.heading ===
          "Worked table budgets: Three hours of play in a four-hour booking",
    );

    expect(budgets?.kind).toBe("example");
    if (!budgets || budgets.kind !== "example") return;

    const schedules = (budgets.items ?? []).filter(
      (item) => item.term !== "Why it works",
    );
    expect(schedules).toHaveLength(3);
    for (const schedule of schedules) {
      expect(schedule.text).toContain("1:30 (Checkpoint)");
      expect(schedule.text).toContain("2:50 to 3:00:");
    }

    const route = "/answers/how-do-i-pace-an-rpg-one-shot";
    const staticLlms = readFileSync(
      resolve(process.cwd(), "static/llms-full.txt"),
      "utf8",
    );
    const rootLlms = readFileSync(
      resolve(process.cwd(), "../../llms-full.txt"),
      "utf8",
    );
    const sitemap = readFileSync(
      resolve(process.cwd(), "static/sitemap.xml"),
      "utf8",
    );
    expect(staticLlms).toContain(route);
    expect(rootLlms).toContain(route);
    expect(sitemap).toContain(route);
  });

  it("separates table problems from fictional party-cohesion problems", () => {
    const partyCohesionAnswer =
      answers["how-do-i-get-my-rpg-party-to-work-together"];
    const diagnosis = partyCohesionAnswer.sections[0];

    expect(diagnosis.kind).toBe("prose");
    if (diagnosis.kind !== "prose") return;

    expect(diagnosis.paragraphs[0]).toContain(
      "conversation addresses table problems",
    );
    expect(diagnosis.paragraphs[0]).toContain(
      "encounter design addresses a lack of shared stakes in the fiction",
    );
  });

  it("publishes the heist answer with the expected system references", () => {
    const heistAnswer = answers["how-do-you-run-a-heist-in-a-tabletop-rpg"];
    expect(heistAnswer).toBeDefined();
    expect(heistAnswer.systemsThatSupportThis?.map((s) => s.system)).toEqual([
      "Blades in the Dark",
      "Scum & Villainy",
      "Leverage: The Roleplaying Game",
    ]);
    for (const ref of heistAnswer.systemsThatSupportThis ?? []) {
      expect(ref.href).toMatch(/^https:\/\//);
      expect(ref.rationale.length).toBeGreaterThan(0);
    }
  });

  it("publishes the conspiracy campaign answer with structural investigation references", () => {
    const conspiracyAnswer = answers["how-do-you-run-a-conspiracy-campaign"];
    expect(conspiracyAnswer).toBeDefined();
    expect(
      conspiracyAnswer.systemsThatSupportThis?.map(
        (reference) => reference.system,
      ),
    ).toEqual(["Night's Black Agents", "GUMSHOE"]);
    for (const reference of conspiracyAnswer.systemsThatSupportThis ?? []) {
      expect(reference.href).toMatch(/^https:\/\//);
      expect(reference.rationale.length).toBeGreaterThan(0);
      expect(reference.rationale.match(/[.!?](?:\s|$)/g)).toHaveLength(1);
    }
  });

  it("publishes the Rule of Cool answer with the expected system references", () => {
    const ruleOfCoolAnswer = answers["how-much-rule-of-cool-should-a-dm-allow"];
    expect(ruleOfCoolAnswer).toBeDefined();
    expect(
      ruleOfCoolAnswer.systemsThatSupportThis?.map((s) => s.system),
    ).toEqual(["Exalted", "Wushu", "Feng Shui 2"]);
    for (const ref of ruleOfCoolAnswer.systemsThatSupportThis ?? []) {
      expect(ref.href).toMatch(/^https:\/\//);
      expect(ref.rationale.length).toBeGreaterThan(0);
    }
  });

  it("publishes the point crawl answer with the expected system references", () => {
    const pointCrawlAnswer =
      answers["how-do-you-build-a-point-crawl-for-an-rpg"];
    expect(pointCrawlAnswer).toBeDefined();
    expect(
      pointCrawlAnswer.systemsThatSupportThis?.map((s) => s.system),
    ).toEqual([
      "The Ultraviolet Grasslands",
      "Heart: The City Beneath",
      "Stars Without Number",
    ]);
    for (const ref of pointCrawlAnswer.systemsThatSupportThis ?? []) {
      expect(ref.href).toMatch(/^https:\/\//);
      expect(ref.rationale.length).toBeGreaterThan(0);
    }
  });

  it("publishes the point crawl answer with its copyable worked example", () => {
    const pointCrawlAnswer =
      answers["how-do-you-build-a-point-crawl-for-an-rpg"];
    const example = pointCrawlAnswer.sections.find(
      (section) => section.kind === "example",
    )!;
    expect(example.items!.map((item) => item.term)).toEqual([
      "Nodes",
      "Routes",
      "Consequences to track",
    ]);

    const [nodes, routes, consequences] = example.items!;
    expect(nodes!.text).toMatch(
      /Oakhaven \(start and rumour board\); Toll Bridge \(watched crossing\); Reed Causeway \(muddy but unwatched\); Old Watchtower \(high ground and a clear view\); Hermit's Cairn \(a guide knows a hidden track\); Morzan's Crypt \(the goal\)/,
    );
    expect(routes!.text).toMatch(
      /Oakhaven to Toll Bridge[\s\S]*Oakhaven to Reed Causeway[\s\S]*Watchtower to Crypt[\s\S]*Hermit's Cairn to Crypt[\s\S]*Watchtower to Toll Bridge/,
    );
    expect(consequences!.text).toMatch(
      /The rival reaches the crypt first[\s\S]*arrives unseen/,
    );
  });

  it("publishes the sci-fi star system answer with the expected system references", () => {
    const starSystemAnswer =
      answers["how-to-create-a-sci-fi-star-system-for-an-rpg"];
    expect(starSystemAnswer).toBeDefined();
    expect(
      starSystemAnswer.systemsThatSupportThis?.map((s) => s.system),
    ).toEqual([
      "Traveller",
      "Stars Without Number",
      "Coriolis: The Third Horizon",
    ]);
    for (const ref of starSystemAnswer.systemsThatSupportThis ?? []) {
      expect(ref.href).toMatch(/^https:\/\//);
      expect(ref.rationale.length).toBeGreaterThan(0);
    }
  });

  it("publishes the character-death answer with exact system references", () => {
    const characterDeathAnswer =
      answers["how-do-you-handle-character-death-in-a-tabletop-rpg"];
    expect(characterDeathAnswer).toBeDefined();
    expect(characterDeathAnswer.systemsThatSupportThis).toEqual([
      {
        system: "Dungeon World",
        rationale:
          "The Last Breath move turns dying into a negotiation with Death itself: roll with no modifiers, a 10+ cheats death outright, a 7-9 means Death offers a genuine bargain the player can accept or refuse, and a miss seals the character's fate on the GM's timing rather than immediately.",
        href: "https://www.dungeonworldsrd.com/moves/",
      },
      {
        system: "D&D (2024 rules)",
        rationale:
          "Death saving throws begin at the start of a downed character's turn and continue until three successes stabilise them or three failures kill them outright; a natural 20 restores 1 hit point, while a natural 1 counts as two failures, an explicit recovery window this page's protocol assumes rather than replaces.",
        href: "https://www.dndbeyond.com/srd",
      },
      {
        system: "Mörk Borg",
        rationale:
          "There are no death saves: hitting exactly 0 hit points forces a d4 roll with a real chance of instant death, a deliberate structural contrast to the negotiated, ceremonial death this page describes.",
        href: "https://morkborg.com/",
      },
    ]);
  });

  it("publishes the one-shot adventure answer with verified system references", () => {
    const oneShotAnswer = answers["how-do-you-write-a-one-shot-adventure"];
    expect(oneShotAnswer).toBeDefined();
    expect(oneShotAnswer.systemsThatSupportThis?.map((s) => s.system)).toEqual([
      "Fiasco",
      "Ten Candles",
      "Trophy Dark",
      "Alice is Missing",
    ]);
    for (const ref of oneShotAnswer.systemsThatSupportThis ?? []) {
      expect(ref.href).toMatch(/^https:\/\//);
      expect(ref.rationale.length).toBeGreaterThan(0);
    }
  });

  it("publishes the faction turn tracking answer with verified system references", () => {
    const factionAnswer =
      answers["how-do-you-track-faction-turns-between-rpg-sessions"];
    expect(factionAnswer).toBeDefined();
    expect(factionAnswer.systemsThatSupportThis?.map((s) => s.system)).toEqual([
      "Stars Without Number",
      "Reign",
      "Blades in the Dark",
    ]);
    for (const ref of factionAnswer.systemsThatSupportThis ?? []) {
      expect(ref.href).toMatch(/^https:\/\//);
      expect(ref.rationale.length).toBeGreaterThan(0);
      expect(ref.rationale.match(/[.!?](?:\s|$)/g)).toHaveLength(1);
    }
  });

  it("publishes the one-city campaign answer with verified system references", () => {
    const cityAnswer = answers["how-do-you-run-an-rpg-campaign-in-one-city"];
    expect(cityAnswer).toBeDefined();
    expect(cityAnswer.systemsThatSupportThis?.map((s) => s.system)).toEqual([
      "Blades in the Dark",
      "Urban Shadows",
      "Vampire: The Masquerade",
    ]);
    for (const ref of cityAnswer.systemsThatSupportThis ?? []) {
      expect(ref.href).toMatch(/^https:\/\//);
      expect(ref.rationale.length).toBeGreaterThan(0);
      expect(ref.rationale.match(/[.!?](?:\s|$)/g)).toHaveLength(1);
    }
  });

  it("publishes the mystery without railroading answer with verified system references", () => {
    const mysteryAnswer =
      answers["how-do-you-run-a-mystery-without-railroading"];
    expect(mysteryAnswer).toBeDefined();
    expect(mysteryAnswer.systemsThatSupportThis?.map((s) => s.system)).toEqual([
      "GUMSHOE",
      "Brindlewood Bay",
      "Monster of the Week",
    ]);
    for (const ref of mysteryAnswer.systemsThatSupportThis ?? []) {
      expect(ref.href).toMatch(/^https:\/\//);
      expect(ref.rationale.length).toBeGreaterThan(0);
      expect(ref.rationale.match(/[.!?](?:\s|$)/g)).toHaveLength(1);
    }
  });

  it("publishes the multiple NPCs scene answer with complete framework sections and system references", () => {
    const answer = answers["how-do-you-run-a-scene-with-multiple-npcs"];
    expect(answer).toBeDefined();
    expect(answer.category).toBe("running-the-game");
    expect(answer.sections.length).toBeGreaterThanOrEqual(3);
    expect(answer.systemsThatSupportThis?.map((s) => s.system)).toEqual([
      "Apocalypse World",
      "A Song of Ice and Fire Roleplaying",
      "Vampire: The Masquerade",
    ]);
    for (const ref of answer.systemsThatSupportThis ?? []) {
      expect(ref.href).toMatch(/^https?:\/\//);
      expect(ref.rationale.length).toBeGreaterThan(0);
      expect(ref.rationale.match(/[.!?](?:\s|$)/g)).toHaveLength(1);
    }
  });

  it("keeps the specialist spotlight answer in the checked-in discovery indexes", () => {
    const route = "/answers/how-do-i-give-specialist-characters-spotlight";
    const staticLlms = readFileSync(
      resolve(process.cwd(), "static/llms-full.txt"),
      "utf8",
    );
    const rootLlms = readFileSync(
      resolve(process.cwd(), "../../llms-full.txt"),
      "utf8",
    );
    const sitemap = readFileSync(
      resolve(process.cwd(), "static/sitemap.xml"),
      "utf8",
    );

    expect(staticLlms).toContain(route);
    expect(rootLlms).toContain(route);
    expect(sitemap).toContain(`https://codexcryptica.com${route}`);
  });

  it("keeps the bard and face answer in the checked-in discovery indexes", () => {
    const route =
      "/answers/how-do-i-run-a-bard-or-face-without-sidelining-the-party";
    const staticLlms = readFileSync(
      resolve(process.cwd(), "static/llms-full.txt"),
      "utf8",
    );
    const rootLlms = readFileSync(
      resolve(process.cwd(), "../../llms-full.txt"),
      "utf8",
    );
    const sitemap = readFileSync(
      resolve(process.cwd(), "static/sitemap.xml"),
      "utf8",
    );

    expect(staticLlms).toContain(route);
    expect(rootLlms).toContain(route);
    expect(sitemap).toContain(`https://codexcryptica.com${route}`);
  });

  it("does not repeat the specialist spotlight lead in the article body", () => {
    const answer = answers["how-do-i-give-specialist-characters-spotlight"];
    const openingSection = answer.sections[0];

    expect(openingSection.kind).toBe("prose");
    if (openingSection.kind === "prose") {
      expect(openingSection.paragraphs).not.toContain(
        "Spotlight means giving one character a distinctive contribution, not giving them a separate game.",
      );
    }
  });

  it("publishes the solo rpg system answer with complete framework sections, R2 image, and verified system references", () => {
    const answer = answers["what-rpg-system-is-good-for-solo-play"];
    expect(answer).toBeDefined();
    expect(answer.category).toBe("getting-started");
    expect(answer.kind).toBe("comparison");
    expect(answer.seo.image).toMatch(
      /^https:\/\/assets\.codexcryptica\.com\/.+\.jpg$/,
    );
    expect(answer.seo.imageAlt?.trim().length ?? 0).toBeGreaterThan(0);
    expect(answer.sections.length).toBeGreaterThanOrEqual(3);
    expect(answer.sections.some((s) => s.kind === "example")).toBe(true);
    expect(answer.sections.some((s) => s.kind === "checklist")).toBe(true);
    expect(answer.systemsThatSupportThis?.map((s) => s.system)).toEqual([
      "Ironsworn",
      "Four Against Darkness",
      "Scarlet Heroes",
      "Ker Nethalas: Into the Midnight Throne",
      "2D6 Dungeon",
      "Across a Thousand Dead Worlds",
      "Mythic Game Master Emulator Second Edition",
    ]);
    expect(answer.systemsThatSupportThis).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          system: "Ker Nethalas: Into the Midnight Throne",
          href: "https://kernethalas.com/ker-nethalas-into-the-midnight-throne",
        }),
        expect.objectContaining({
          system: "Across a Thousand Dead Worlds",
          href: "https://blackoathgames.com/store/p/across-a-thousand-dead-worlds",
        }),
      ]),
    );
    for (const ref of answer.systemsThatSupportThis ?? []) {
      expect(ref.href).toMatch(/^https:\/\//);
      expect(ref.rationale.length).toBeGreaterThan(0);
      expect(ref.rationale.match(/[.!?](?:\s|$)/g)).toHaveLength(1);
    }
  });

  it("uses the current OSE SRD for time and encounter references", () => {
    expect(
      answers[
        "how-do-you-keep-track-of-time-in-a-tabletop-campaign"
      ].systemsThatSupportThis?.find(
        (reference) => reference.system === "Old-School Essentials",
      )?.href,
    ).toBe("https://osesrd.opengamingnetwork.com/adventuring/");
    expect(
      answers[
        "what-makes-a-good-random-encounter"
      ].systemsThatSupportThis?.find(
        (reference) => reference.system === "Old-School Essentials",
      )?.href,
    ).toBe("https://osesrd.opengamingnetwork.com/adventuring/");
  });

  it("cross-links the Mystery and investigation generator across mystery and investigation answers", () => {
    const noRailroading =
      answers["how-do-you-run-a-mystery-without-railroading"];
    expect(noRailroading.relatedTools.map((tool) => tool.href)).toEqual([
      "/generators/tome",
      "/generators/mystery-investigation",
      "/generators/quest",
      "/generators/npc",
    ]);
    const mysteryTool = noRailroading.relatedTools.find(
      (tool) => tool.href === "/generators/mystery-investigation",
    );
    expect(mysteryTool).toMatchObject({
      title: "Mystery and investigation generator",
    });
    expect(mysteryTool?.description).toMatch(/fixed-truth.*solution/i);
    expect(mysteryTool?.description).toMatch(/suspects/i);
    expect(mysteryTool?.description).toMatch(/clue paths/i);
    expect(mysteryTool?.description).toMatch(/ticking pressure/i);
    expect(mysteryTool?.description).not.toMatch(/emergent/i);

    const wrongConclusion =
      answers[
        "how-do-you-handle-players-reaching-the-wrong-conclusion-in-an-rpg-mystery"
      ];
    expect(wrongConclusion.relatedTools).toContainEqual(
      expect.objectContaining({
        title: "Mystery and investigation generator",
        href: "/generators/mystery-investigation",
      }),
    );
    expect(wrongConclusion.relatedTools).toContainEqual(
      expect.objectContaining({
        title: "NPC generator",
        href: "/generators/npc",
      }),
    );

    const interviewingNpcs =
      answers[
        "how-do-i-make-interviewing-npcs-interesting-in-an-investigation"
      ];
    expect(interviewingNpcs.relatedTools[0]).toMatchObject({
      title: "NPC generator",
      href: "/generators/npc",
    });
    expect(interviewingNpcs.relatedTools).toContainEqual(
      expect.objectContaining({
        title: "Mystery and investigation generator",
        href: "/generators/mystery-investigation",
      }),
    );
  });

  it("aligns the magic-system creation answer with hard, soft, and hybrid designs", () => {
    const magic = answers["how-do-you-create-a-magic-system"];

    expect(magic.shortAnswer).toContain("hard rules");
    expect(magic.shortAnswer).toContain("soft magic");
    expect(magic.shortAnswer).toContain("hybrid");
    expect(magic.shortAnswer).toContain(
      "where rule-driven tension is the goal",
    );
    expect(magic.seo.description).toContain("hard, soft, or hybrid");
    expect(magic.discovery?.uniqueValue).toContain("hard, soft, or hybrid");

    const comparison = magic.sections.find(
      (section) => section.kind === "table",
    );
    expect(comparison?.kind).toBe("table");
    if (comparison?.kind === "table") {
      expect(comparison.rows.map((row) => row[0])).toEqual([
        "Hard magic",
        "Soft magic",
        "Hybrid magic",
      ]);
    }

    const examples = magic.sections.filter(
      (section) => section.kind === "example",
    );
    expect(examples).toHaveLength(2);
    expect(examples.map((example) => example.heading)).toEqual([
      "Worked scenario: Designing the Ash-Weaving System (hard magic)",
      "Worked scenario: Harbour Cords and the Deep Mist (hybrid magic)",
    ]);

    const checklist = magic.sections.find(
      (section) => section.kind === "checklist",
    );
    expect(checklist?.kind).toBe("checklist");
    if (checklist?.kind === "checklist") {
      expect(checklist.items[0]).toContain("hard, soft, or hybrid");
      expect(checklist.items.join(" ")).not.toContain(
        "Are there clear, absolute prohibitions",
      );
      expect(checklist.items.join(" ")).not.toContain(
        "rather than a boring binary miss",
      );
    }

    expect(magic.codexConnection?.paragraphs.join(" ")).toContain("Labels");
    expect(magic.codexConnection?.paragraphs.join(" ")).not.toContain(
      "custom entity tags",
    );
    expect(magic.relatedTopics.map((topic) => topic.href)).toContain(
      MAGIC_SYSTEMS_TOPIC_CONFIG.canonicalPath,
    );
    expect(magic.relatedAnswers.slice(0, 6)).toEqual([
      "how-do-you-design-limitations-for-a-magic-system",
      "how-common-should-magic-be-in-a-fantasy-world",
      "how-should-magic-have-been-discovered-in-my-world",
      "how-does-magic-change-society-in-a-fantasy-world",
      "how-does-magic-affect-politics-and-government",
      "how-does-magic-create-social-classes-and-inequality",
    ]);
    expect(magic.discovery?.relatedIntents).toEqual(
      expect.arrayContaining([
        "topic-magic-systems",
        "answer-magic-system-limitations",
      ]),
    );
    expect(magic.discovery?.relatedIntents).not.toContain(
      "answer-npcs-memorable",
    );

    const pillars = magic.sections.find(
      (section) =>
        section.heading === "The four structural pillars of a magic system",
    );
    expect(pillars?.kind).toBe("list");
    if (pillars?.kind === "list") {
      const byTerm = new Map(
        pillars.items.map((item) => [item.term, item.text]),
      );
      expect(byTerm.get("Capabilities and boundaries")).toContain(
        "](/answers/how-do-you-design-limitations-for-a-magic-system)",
      );
      expect(byTerm.has("Friction, conditions, and optional costs")).toBe(
        false,
      );
      expect(byTerm.get("Costs, commitments, and risks")).toContain(
        "sworn vows, patron obligations",
      );
    }

    const body = magic.sections
      .map((section) => JSON.stringify(section))
      .join(" ");
    expect(body).not.toContain("patron whims");
    expect(body).not.toContain("only one way to keep magic meaningful");
    expect(body).not.toContain("Soft or atmospheric systems can skip");
  });

  it("exposes the magic-systems topic hub from the magic progression answer", () => {
    const progression = AnswerConfigSchema.parse(
      answers["how-do-characters-learn-and-improve-their-magic"],
    );

    expect(progression.relatedTopics).toContainEqual(
      expect.objectContaining({
        href: MAGIC_SYSTEMS_TOPIC_CONFIG.canonicalPath,
      }),
    );
  });

  it("connects the magic-limitations answer to its cluster and creation pathway", () => {
    const limitations =
      answers["how-do-you-design-limitations-for-a-magic-system"];
    const creationPathway = MAGIC_SYSTEMS_TOPIC_CONFIG.pathways.find(
      (pathway) => pathway.id === "creation",
    );

    expect(limitations.relatedTopics.map((topic) => topic.href)).toContain(
      MAGIC_SYSTEMS_TOPIC_CONFIG.canonicalPath,
    );
    expect(limitations.discovery?.relatedIntents).toEqual(
      expect.arrayContaining(["topic-magic-systems"]),
    );
    expect(creationPathway?.links).toHaveLength(9);
    expect(creationPathway?.links.map((link) => link.href)).toContain(
      "/answers/how-do-you-design-limitations-for-a-magic-system",
    );
    expect(creationPathway?.links.map((link) => link.href)).toContain(
      "/answers/hard-vs-soft-magic-systems",
    );
    expect(limitations.codexConnection?.href).toBe(
      "/solutions/worldbuilding-tool",
    );
    expect(limitations.relatedTools.map((tool) => tool.href)).toEqual([
      "/generators/artifact-generator",
      "/generators/magic-item",
      "/generators/faction",
    ]);
    expect(limitations.relatedForPages.map((page) => page.href)).toEqual([
      "/for/fantasy-worldbuilding",
    ]);

    const example = limitations.sections.find(
      (section) => section.kind === "example",
    );
    const exampleItems =
      example?.kind === "example" ? (example.items ?? []) : [];
    const prohibition = exampleItems.find(
      (item) => item.term === "Capacity and hard prohibition",
    );
    const partyChoice = exampleItems.find(
      (item) => item.term === "What the party actually does",
    );
    expect(prohibition?.text).toContain(
      "can never restore the drowned to life",
    );
    expect(prohibition?.text).toContain(
      "report another person's unspoken thoughts",
    );
    expect(prohibition?.text).not.toContain("show a face");
    expect(partyChoice?.text).toContain(
      "no second chance to question the captain this season",
    );

    const boundaries = limitations.sections.find(
      (section) => section.kind === "list",
    );
    const boundaryItems = boundaries?.kind === "list" ? boundaries.items : [];
    expect(
      boundaryItems.find((item) => item.term.startsWith("Prerequisites"))?.text,
    ).toContain("a guild seal or sworn office the rite itself requires");
    expect(
      boundaryItems.find((item) => item.term.startsWith("Capacity"))?.text,
    ).toContain("named tendencies and exceptions for folkloric magic");
    expect(
      boundaryItems.find((item) => item.term.startsWith("Reliability"))?.text,
    ).toContain("always delivers complete, accurate answers");

    const prices = limitations.sections.find(
      (section) => section.heading === "Keep prices paid in their own column",
    );
    expect(prices?.paragraphs[0]).toContain(
      "state what a normal successful working costs the caster",
    );
  });

  it("keeps the magic-cost example and cluster links aligned", () => {
    const costs = answers["what-are-interesting-costs-of-using-magic"];
    const example = costs.sections.find(
      (section) => section.kind === "example",
    );
    const exampleItems =
      example?.kind === "example" ? (example.items ?? []) : [];
    const need = exampleItems.find((item) => item.term === "The need");
    const choices = exampleItems.find(
      (item) => item.term === "What the players can choose",
    );
    const test = exampleItems.find((item) => item.term === "Why it works");

    expect(example?.paragraphs.join(" ")).toContain(
      "boats can cross the bay in the dark while carts wait for low water",
    );
    expect(need?.text).toContain("undated favour in kind");
    expect(choices?.text).toContain("raise the light off the register");
    expect(choices?.text).toContain(
      "risks worsening before reaching the surgeon",
    );
    expect(choices?.text).toContain("Anselm's pilots");
    expect(test?.text).toContain(
      "accepts the beam's visibility as a public risk",
    );
    expect(test?.text).toContain("keeps no passenger ledger");
    expect(test?.text).toContain("without personal liability");
    expect(costs.relatedTopics.map((topic) => topic.href)).toContain(
      MAGIC_SYSTEMS_TOPIC_CONFIG.canonicalPath,
    );
    expect(costs.relatedAnswers.slice(0, 2)).toEqual([
      "how-do-you-design-limitations-for-a-magic-system",
      "how-do-you-find-loopholes-in-a-magic-system",
    ]);
    expect(costs.codexConnection?.href).toBe("/solutions/worldbuilding-tool");
    expect(costs.relatedTools.map((tool) => tool.href)).toEqual([
      "/generators/artifact-generator",
      "/generators/faction",
      "/generators/settlement",
    ]);
    expect(costs.relatedForPages.map((page) => page.href)).toEqual([
      "/for/fantasy-worldbuilding",
      "/for/economy-trade",
    ]);
  });

  it("closes the hearth-heat loophole and links its audit to the magic cluster", () => {
    const loopholes = answers["how-do-you-find-loopholes-in-a-magic-system"];
    const example = loopholes.sections.find(
      (section) => section.kind === "example",
    );
    expect(example?.kind).toBe("example");
    if (example?.kind === "example") {
      const items = new Map(
        example.items?.map((item) => [item.term, item.text]),
      );
      expect(items.get("Stack and scale")).toContain("at once");
      expect(items.get("Stack and scale")).toContain("cold haft");
      expect(items.get("Substitute and delegate")).toContain(
        "nothing about draining that fire",
      );
      expect(items.get("The repair")).toContain("boiling water");
      expect(items.get("The repair")).toContain("dimming the embers");
      expect(items.get("The repair")).toContain("one transfer at a time");
      expect(items.get("What the repair preserves")).toContain(
        "iron never reaches forging heat",
      );
    }

    expect(loopholes.relatedTopics.map((topic) => topic.href)).toContain(
      MAGIC_SYSTEMS_TOPIC_CONFIG.canonicalPath,
    );
    expect(loopholes.relatedTools.map((tool) => tool.href)).toEqual([
      "/tools/idea-developer",
      "/generators/magic-item",
      "/generators/faction",
    ]);
    expect(loopholes.relatedForPages.map((page) => page.href)).toContain(
      "/for/fantasy-worldbuilding",
    );
    expect(loopholes.relatedAnswers).toContain(
      "how-do-you-design-limitations-for-a-magic-system",
    );
    expect(
      answers["how-do-you-design-limitations-for-a-magic-system"]
        .relatedAnswers,
    ).toContain("how-do-you-find-loopholes-in-a-magic-system");
    expect(loopholes.discovery?.relatedIntents).toEqual(
      expect.arrayContaining([
        "topic-magic-systems",
        "answer-magic-system-limitations",
        "resource-magic-system-evaluation-worksheet",
      ]),
    );

    const evaluationPathway = MAGIC_SYSTEMS_TOPIC_CONFIG.pathways.find(
      (pathway) => pathway.id === "evaluation-mechanics",
    );
    expect(evaluationPathway?.links.map((link) => link.href)).toContain(
      "/answers/how-do-you-find-loopholes-in-a-magic-system",
    );
    expect(
      MAGIC_SYSTEMS_TOPIC_CONFIG.workflow[2].recommendedResource?.href,
    ).toBe("/answers/how-do-you-find-loopholes-in-a-magic-system");
  });
});

describe("answer structured data", () => {
  const answer = mockRegistry.alpha;

  it("emits a single-question FAQPage carrying the direct answer", () => {
    const parsed = JSON.parse(buildAnswerFaqJsonLd(answer));
    expect(parsed["@type"]).toBe("FAQPage");
    expect(parsed.mainEntity).toHaveLength(1);
    expect(parsed.mainEntity[0].name).toBe(answer.question);
    expect(parsed.mainEntity[0].acceptedAnswer.text).toBe(answer.shortAnswer);
  });

  it("emits a Home → Answers → question breadcrumb with absolute URLs", () => {
    const parsed = JSON.parse(buildAnswerBreadcrumbJsonLd(answer));
    expect(parsed["@type"]).toBe("BreadcrumbList");
    expect(parsed.itemListElement.map((i: { name: string }) => i.name)).toEqual(
      ["Home", "Answers", answer.question],
    );
    for (const item of parsed.itemListElement) {
      expect(item.item).toMatch(/^https?:\/\//);
    }
  });

  it("emits the index as an ItemList in registry order", () => {
    const parsed = JSON.parse(buildAnswerIndexJsonLd(getAllAnswers()));
    expect(parsed["@type"]).toBe("ItemList");
    expect(parsed.itemListElement).toHaveLength(getAllAnswerSlugs().length);
    expect(parsed.itemListElement[0].position).toBe(1);
  });

  it("escapes < so JSON-LD cannot break out of its script element", () => {
    const risky = makeAnswer({
      slug: "risky",
      shortAnswer: "Answers may mention </script> without breaking the page.",
    });
    expect(buildAnswerFaqJsonLd(risky)).not.toContain("</script>");
    expect(buildAnswerFaqJsonLd(risky)).toContain("\\u003c");
  });
});

it("does not claim the RPG Item generator has a mundane mode in the loot Answer", () => {
  const answer = getAnswer(
    "how-much-loot-and-how-many-magic-items-should-i-give-my-players",
  );
  const itemTool = answer?.relatedTools?.find(
    ({ href }) => href === "/generators/item",
  );
  expect(itemTool?.description).toContain("remove the magical property");
  expect(
    getDiscoveryEntries().find(({ id }) => id === "generator-item")
      ?.uniqueValue,
  ).toContain("enchanted objects");
});
