import { describe, it, expect } from "vitest";
import {
  buildAlienRacePrompt,
  generateAlienRaceLocal,
  parseAlienRaceResponse,
  resolveAlienRace,
} from "./public-alien-race";
import {
  alienRaceConfig,
  GROUNDED_MODE,
  FREEFORM_MODE,
} from "./public-alien-race-constants";

function seededRng(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

const CONTENT_SECTIONS = [
  "## Overview",
  "## Evolutionary Origin",
  "## Homeworld & Environment",
  "## Biology & Lifecycle",
  "## Senses, Communication & Psychology",
  "## Culture & Social Structure",
  "## Technology",
  "## Beliefs & Worldview",
  "## Relations with Outsiders",
  "## Internal Factions & Conflicts",
];

const LORE_SECTIONS = [
  "## Weaknesses & Constraints",
  "## Naming Conventions",
  "## Typical Archetypes",
  "## Adventure Hooks",
];

/** Trait names flagged exotic — only reachable in Freeform mode. */
const EXOTIC_BODY_PLANS = [
  "Crystalline lattice",
  "Colonial swarm",
  "Plasma-bound field",
  "Self-replicating machine lineage",
];
/**
 * The full environment descriptions, which must appear at most once per
 * draft. Keyed by the name the config exposes.
 */
const LONG_ENVIRONMENT_DETAILS: Record<string, string> = {
  "Tidally locked world":
    "a world with one face in permanent day and the other in permanent night",
  "Dense-jungle world":
    "a crowded biosphere where sightlines are short and something is always competing with you",
  "Desert world":
    "an arid world where water is the only currency that never inflates",
  "High-gravity world":
    "a dense world where everything weighs nearly twice what it should",
  "Ocean world": "a world of open water with no permanent land at all",
};

const EXOTIC_ENVIRONMENTS = [
  "Gas giant cloud deck",
  "Deep void",
  "Generation-ship interior",
];

describe("public-alien-race", () => {
  describe("generateAlienRaceLocal", () => {
    it("is deterministic for a fixed seed", () => {
      const a = generateAlienRaceLocal({}, seededRng(42));
      const b = generateAlienRaceLocal({}, seededRng(42));
      expect(a).toEqual(b);
    });

    it("emits every content and lore section", () => {
      const result = generateAlienRaceLocal({}, seededRng(7));
      for (const section of CONTENT_SECTIONS) {
        expect(result.content).toContain(section);
      }
      for (const section of LORE_SECTIONS) {
        expect(result.lore).toContain(section);
      }
    });

    it("saves as a creature, since a species is not an individual", () => {
      expect(generateAlienRaceLocal({}, seededRng(1)).type).toBe("creature");
    });

    it("emits creature-style visual cues from the resolved body plan and homeworld", () => {
      const result = generateAlienRaceLocal(
        {
          generationMode: GROUNDED_MODE,
          bodyPlan: "Hexapodal",
          homeEnvironment: "Ocean world",
        },
        seededRng(3),
      );
      expect(result.visualCues).toContain("six-limbs-total");
      expect(result.visualCues).toContain("four-load-bearing-legs");
      expect(result.visualCues).toContain("ocean-world");
      expect(
        result.visualCues?.every((cue) => /^[a-z]+(?:-[a-z]+)*$/.test(cue)),
      ).toBe(true);
    });

    it("passes through explicit options into the output labels", () => {
      const result = generateAlienRaceLocal({
        genre: "Cosmic Horror",
        generationMode: GROUNDED_MODE,
        homeEnvironment: "Ocean world",
        bodyPlan: "Radially symmetric",
        socialOrganisation: "Rigid caste system",
        technologyLevel: "Interstellar",
      });
      expect(result.labels).toContain("alien-race");
      expect(result.labels).toContain("cosmic-horror");
      expect(result.labels).toContain("radially-symmetric");
      expect(result.labels).toContain("ocean-world");
      expect(result.labels).toContain("rigid-caste-system");
      expect(result.labels).toContain("interstellar");
    });

    it("never produces label fragments with leading or trailing dashes", () => {
      // "Grounded / Evolutionary" splits on "/" and would otherwise leave a
      // trailing separator once non-alphanumerics collapse to dashes.
      for (let seed = 0; seed < 50; seed++) {
        for (const item of generateAlienRaceLocal({}, seededRng(seed)).labels) {
          expect(item).not.toMatch(/^-|-$/);
        }
      }
    });
  });

  describe("generation mode", () => {
    it("never picks exotic traits in grounded mode across many seeds", () => {
      for (let seed = 0; seed < 200; seed++) {
        const resolved = resolveAlienRace(
          { generationMode: GROUNDED_MODE },
          seededRng(seed),
        );
        expect(EXOTIC_BODY_PLANS).not.toContain(resolved.bodyPlan);
        expect(EXOTIC_ENVIRONMENTS).not.toContain(resolved.homeEnvironment);
      }
    });

    it("can reach exotic traits in freeform mode", () => {
      const reached = new Set<string>();
      for (let seed = 0; seed < 300; seed++) {
        reached.add(
          resolveAlienRace({ generationMode: FREEFORM_MODE }, seededRng(seed))
            .bodyPlan,
        );
      }
      expect(EXOTIC_BODY_PLANS.some((plan) => reached.has(plan))).toBe(true);
    });

    it("respects an explicit exotic choice even in grounded mode", () => {
      // The form allows custom values; a user who typed it meant it.
      const resolved = resolveAlienRace({
        generationMode: GROUNDED_MODE,
        bodyPlan: "Crystalline lattice",
      });
      expect(resolved.bodyPlan).toBe("Crystalline lattice");
    });

    it("keeps derived traits consistent with an explicit exotic choice in grounded mode", () => {
      // A machine lineage is perpetual because of what it is, not because of
      // which mode was picked — deriving a 25-year biological lifespan here
      // would contradict the trait it was derived from.
      for (let seed = 0; seed < 40; seed++) {
        const biology = generateAlienRaceLocal(
          {
            generationMode: GROUNDED_MODE,
            bodyPlan: "Self-replicating machine lineage",
          },
          seededRng(seed),
        ).content.split("## Biology & Lifecycle")[1]!;
        expect(biology).toContain("no fixed lifespan");
      }
    });

    it("exposes mode-filtered pools for the form to narrow its choices", () => {
      expect(alienRaceConfig.bodyPlansByMode[GROUNDED_MODE]).not.toContain(
        "Plasma-bound field",
      );
      expect(alienRaceConfig.bodyPlansByMode[FREEFORM_MODE]).toContain(
        "Plasma-bound field",
      );
      expect(
        alienRaceConfig.homeEnvironmentsByMode[GROUNDED_MODE],
      ).not.toContain("Deep void");
      expect(alienRaceConfig.homeEnvironmentsByMode[FREEFORM_MODE]).toContain(
        "Deep void",
      );
    });
  });

  describe("consequence chaining (#2122 core principle)", () => {
    it("reflects the body plan in the technology section, not just biology", () => {
      const result = generateAlienRaceLocal({
        bodyPlan: "Hexapodal",
        generationMode: GROUNDED_MODE,
      });
      const technology = result.content.split("## Technology")[1] ?? "";
      // The hexapod's technology consequence is three-limbed grip and script.
      expect(technology).toContain("three");
    });

    it("ties naming conventions to the communication channel", () => {
      // A plasma being communicates by field modulation, whose names are
      // frequency signatures rather than spoken words.
      const result = generateAlienRaceLocal({
        generationMode: FREEFORM_MODE,
        bodyPlan: "Plasma-bound field",
      });
      const naming = result.lore.split("## Naming Conventions")[1] ?? "";
      expect(naming.toLowerCase()).toContain("frequency");
    });

    it("never picks a channel the environment's medium cannot carry", () => {
      // Vacuum carries neither air-borne chemistry nor sound. A body plan
      // that prefers chemical signalling (colonial swarm) must not override
      // that — the medium veto has to win.
      for (let seed = 0; seed < 60; seed++) {
        const senses = generateAlienRaceLocal(
          {
            generationMode: FREEFORM_MODE,
            homeEnvironment: "Deep void",
            bodyPlan: "Colonial swarm",
          },
          seededRng(seed),
        ).content.split("## Senses, Communication & Psychology")[1];
        expect(senses).not.toContain(
          "chemical signals read directly from the air",
        );
        expect(senses?.toLowerCase()).toMatch(
          /modulated fields|light patterns/,
        );
      }
    });

    it("keeps air-borne chemistry out of open water", () => {
      for (let seed = 0; seed < 40; seed++) {
        const senses = generateAlienRaceLocal(
          { homeEnvironment: "Ocean world" },
          seededRng(seed),
        ).content.split("## Senses, Communication & Psychology")[1];
        expect(senses).not.toContain(
          "chemical signals read directly from the air",
        );
      }
    });

    it("lets the lifespan govern what culture says about succession", () => {
      // The body plan is pinned as well as the environment: a chitinous
      // exoskeleton derives metamorphic castes and would take precedence over
      // the environment's lifespan, so leaving it to chance made this flaky.
      for (let seed = 0; seed < 40; seed++) {
        const culture = generateAlienRaceLocal(
          {
            homeEnvironment: "Ice world",
            bodyPlan: "Hexapodal",
            generationMode: GROUNDED_MODE,
          },
          seededRng(seed),
        ).content.split("## Culture & Social Structure")[1]!;
        // Cold, slow metabolisms are derived as Extended lifespans, whose
        // political consequence is centuries-long tenure.
        expect(culture.toLowerCase()).toContain("centuries");
      }
    });

    it("uses the right indefinite article for every technology level", () => {
      for (const technologyLevel of alienRaceConfig.technologyLevels) {
        const technology = generateAlienRaceLocal({
          technologyLevel,
        }).content.split("## Technology")[1]!;
        const expected = /^[aeiou]/i.test(technologyLevel) ? "an" : "a";
        expect(technology, technologyLevel).toContain(
          `At ${expected} ${technologyLevel.toLowerCase()} level`,
        );
      }
    });

    it("gives culture a source outside biology, as the prompt demands", () => {
      // The local path has to obey the same anti-determinism rule the prompt
      // states, or we ship a generator whose own fallback breaks its rules.
      for (let seed = 0; seed < 40; seed++) {
        const culture = generateAlienRaceLocal(
          {},
          seededRng(seed),
        ).content.split("## Culture & Social Structure")[1]!;
        expect(culture).toContain("Not all of it comes from their biology");
      }
    });

    it("spends the long environment description exactly once", () => {
      // It used to appear four times verbatim — summary, Overview,
      // Evolutionary Origin and Homeworld — which is what made a local draft
      // read as templated.
      for (let seed = 0; seed < 60; seed++) {
        const result = generateAlienRaceLocal({}, seededRng(seed));
        const whole = `${result.summary}\n${result.content}`;
        for (const environment of alienRaceConfig.homeEnvironments) {
          const detail = LONG_ENVIRONMENT_DETAILS[environment];
          if (!detail) continue;
          const occurrences = whole.split(detail).length - 1;
          expect(occurrences, `${environment} @ seed ${seed}`).toBeLessThan(2);
        }
      }
    });

    it("never concatenates a trait name with a noun it does not fit", () => {
      // "metamorphic castes lifespan" and "electromagnetic field modulation
      // communication" both came from suffixing a name that is already a
      // noun phrase.
      for (let seed = 0; seed < 80; seed++) {
        const { summary } = generateAlienRaceLocal({}, seededRng(seed));
        expect(summary, `seed ${seed}`).not.toMatch(
          /castes lifespan|modulation communication|patterning communication/,
        );
      }
    });

    it("injects the speciality as a short phrase, not a whole clause", () => {
      // Four specialities have no comma, so deriving a short form by
      // splitting on one dropped a 90-plus-character clause mid-sentence.
      for (let seed = 0; seed < 80; seed++) {
        const archetypes = generateAlienRaceLocal({}, seededRng(seed))
          .lore.split("## Typical Archetypes")[1]!
          .split("\n##")[0];
        const injected = archetypes.match(
          /people's speciality, (.+?), and worth more abroad/,
        );
        expect(injected, `seed ${seed}`).toBeTruthy();
        expect(injected![1].length, injected![1]).toBeLessThan(45);
      }
    });

    it("closes the culture sentence on a word that can end a sentence", () => {
      // A contingency ending on a stranded preposition is grammatical but
      // reads badly at the end of an already-long sentence. Guards the whole
      // pool, so a new entry cannot reintroduce it.
      for (let seed = 0; seed < 200; seed++) {
        const culture = generateAlienRaceLocal({}, seededRng(seed))
          .content.split("## Culture & Social Structure")[1]!
          .split("##")[0]
          .trim();
        expect(culture, `seed ${seed}`).not.toMatch(
          /\b(of|to|with|for|by|from|about|into|onto|upon|than|and|but)\.$/i,
        );
      }
    });

    it("never asserts that everything follows from the environment", () => {
      for (let seed = 0; seed < 40; seed++) {
        const content = generateAlienRaceLocal({}, seededRng(seed)).content;
        expect(content).not.toContain("Everything else about them follows");
      }
    });

    it("includes an archetype who does not fit the dominant pattern", () => {
      const archetypes = generateAlienRaceLocal({}).lore.split(
        "## Typical Archetypes",
      )[1]!;
      expect(archetypes).toContain("The Unfitted");
      // The conservative-vs-reformer archetype is one the prompt now bans.
      expect(archetypes).not.toContain("The Traditionalist");
    });

    it("draws at least one weakness from the chosen body plan", () => {
      const result = generateAlienRaceLocal({
        bodyPlan: "Winged biped",
        generationMode: GROUNDED_MODE,
      });
      const weaknesses =
        result.lore.split("## Weaknesses & Constraints")[1] ?? "";
      expect(weaknesses.toLowerCase()).toContain("hollow skeleton");
    });
  });

  describe("buildAlienRacePrompt", () => {
    it("states the selected options in the brief", () => {
      const { userMessage } = buildAlienRacePrompt({
        genre: "Space Opera",
        homeEnvironment: "Desert world",
        bodyPlan: "Serpentine with manipulator hood",
        socialOrganisation: "Nomadic bands",
        technologyLevel: "Interplanetary",
        relationToOutsiders: "Uneasy ceasefire",
      });
      expect(userMessage).toContain("Space Opera");
      expect(userMessage).toContain("Desert world");
      expect(userMessage).toContain("Serpentine with manipulator hood");
      expect(userMessage).toContain("Nomadic bands");
      expect(userMessage).toContain("Interplanetary");
      expect(userMessage).toContain("Uneasy ceasefire");
    });

    it("forbids exotic life in grounded mode and allows it in freeform", () => {
      expect(
        buildAlienRacePrompt({ generationMode: GROUNDED_MODE }).userMessage,
      ).toContain("No crystalline, plasma, energy-based or machine life");
      expect(
        buildAlienRacePrompt({ generationMode: FREEFORM_MODE }).userMessage,
      ).toContain("exotic life is permitted");
    });

    it("does not forbid the very trait the user explicitly asked for", () => {
      // Grounded + an explicit exotic trait is reachable: the selects take
      // custom values and the in-app registry offers every trait regardless
      // of mode. Forbidding it here would contradict the request line.
      const { userMessage } = buildAlienRacePrompt({
        generationMode: GROUNDED_MODE,
        bodyPlan: "Crystalline lattice",
      });
      expect(userMessage).not.toContain(
        "No crystalline, plasma, energy-based or machine life",
      );
      expect(userMessage).toContain("Crystalline lattice");
      expect(userMessage).toContain("one deliberate exception");
      expect(userMessage).toContain(
        "Do not add further exotic traits beyond the one asked for",
      );
    });

    it("names every explicitly-chosen exotic trait in the exception", () => {
      const { userMessage } = buildAlienRacePrompt({
        generationMode: GROUNDED_MODE,
        bodyPlan: "Plasma-bound field",
        homeEnvironment: "Deep void",
      });
      expect(userMessage).toContain("Plasma-bound field and Deep void");
    });

    it("still forbids exotic life when the grounded choices are all ordinary", () => {
      const { userMessage } = buildAlienRacePrompt({
        generationMode: GROUNDED_MODE,
        bodyPlan: "Hexapodal",
        homeEnvironment: "Ocean world",
      });
      expect(userMessage).toContain(
        "No crystalline, plasma, energy-based or machine life",
      );
    });

    it("asks for creature-style visual cues from player-visible sections only", () => {
      const { userMessage } = buildAlienRacePrompt();
      expect(userMessage).toContain('"visualCues"');
      expect(userMessage).toContain("counts spelled as words");
      expect(userMessage).toContain("## Biology & Lifecycle");
      expect(userMessage).toContain("never from");
      expect(userMessage).toContain('"lore"');
    });

    it("states the consequence principle as the primary rule", () => {
      const { systemInstruction, userMessage } = buildAlienRacePrompt();
      expect(systemInstruction).toContain("consequence");
      expect(systemInstruction).toContain("humans with unusual appearances");
      expect(userMessage).toContain(
        "must have consequences elsewhere in the species design",
      );
    });

    it("lists unset options as an explicit choice without mangling the sentence", () => {
      // The parameters used to be interpolated into prose, which produced
      // "a psychology of your choosing psychology" and "at a a technology
      // level of your choosing technology level" when left unset.
      const { userMessage } = buildAlienRacePrompt({});
      expect(userMessage).toContain("- Psychology: your choice");
      expect(userMessage).toContain("- Technology level: your choice");
      expect(userMessage).not.toMatch(/\bof your choosing\b/);
      expect(userMessage).not.toMatch(/\bat a a\b/);
    });

    it("forbids biological determinism while keeping the consequence rule", () => {
      const { userMessage } = buildAlienRacePrompt();
      expect(userMessage).toContain("Biology shapes; it does not determine");
      expect(userMessage).toContain(
        "Do not derive an entire civilisation from one adaptation",
      );
      // The two rules have to coexist, not replace one another.
      expect(userMessage).toContain(
        "every major biological or environmental difference must have consequences",
      );
      expect(userMessage).toContain(
        "at least one major cultural feature must come from somewhere other than biology",
      );
    });

    it("bans the recurring alien templates by name", () => {
      const { userMessage } = buildAlienRacePrompt();
      expect(userMessage).toContain("Vary the template");
      for (const trope of [
        "guild or artisan-collective societies",
        "efficiency, optimisation or resource-thrift",
        "entropy, heat-death or thermodynamics",
        "communal or hive identity",
        "biological inability to lie",
        "secular physics-derived philosophy",
        "hereditary castes, ranks or role-locked birth classes",
        "communication method that is a non-spoken signal channel",
        "conservative-versus-reformer axis",
      ]) {
        expect(userMessage, trope).toContain(trope);
      }
    });

    it("stops the Core Alien Concept becoming an explanation for everything", () => {
      const { userMessage } = buildAlienRacePrompt();
      expect(userMessage).toContain(
        "must not become the explanation for everything",
      );
      expect(userMessage).toContain("does not fit the dominant pattern");
      expect(userMessage).toContain(
        "at least one part of their life it simply does not govern",
      );
    });

    it("asks for one Core Alien Concept carried through the draft", () => {
      const { systemInstruction, userMessage } = buildAlienRacePrompt();
      expect(systemInstruction).toContain("Core Alien Concept");
      expect(userMessage).toContain("Core Alien Concept");
      expect(userMessage).toContain("## Overview");
      expect(userMessage).toContain("at least three other sections");
    });

    it("rules out purely cosmetic traits", () => {
      const { userMessage } = buildAlienRacePrompt();
      expect(userMessage).toContain("Purely cosmetic differences");
      expect(userMessage).toMatch(
        /culture, technology, architecture, psychology, law, communication/,
      );
    });

    it("forbids monocultures and demands a dissenting faction", () => {
      const { userMessage } = buildAlienRacePrompt();
      expect(userMessage).toContain("Do not write a monoculture");
      expect(userMessage).toContain(
        "challenge a foundational cultural assumption",
      );
      expect(userMessage).toContain("all of them believe");
    });

    it("demands scientific consistency in grounded mode only", () => {
      const grounded = buildAlienRacePrompt({
        generationMode: GROUNDED_MODE,
      }).userMessage;
      expect(grounded).toContain(
        "environment, gravity, atmosphere, biology, senses and locomotion",
      );
      expect(grounded).toContain("unjustified absolutes");
      expect(grounded).toContain("no sense without a medium to carry it");

      // Freeform is allowed exotic physics, so the rigour block and its
      // consistency-pass counterpart must not be imposed there.
      const freeform = buildAlienRacePrompt({
        generationMode: FREEFORM_MODE,
      }).userMessage;
      expect(freeform).not.toContain("unjustified absolutes");
      expect(freeform).not.toContain("no sense without a medium to carry it");
    });

    it("keeps the grounded rigour rules when an exotic trait is carved out", () => {
      // The carve-out replaces the prohibition, not the plausibility bar.
      const { userMessage } = buildAlienRacePrompt({
        generationMode: GROUNDED_MODE,
        bodyPlan: "Crystalline lattice",
      });
      expect(userMessage).toContain("one deliberate exception");
      expect(userMessage).toContain("unjustified absolutes");
    });

    it("ends with the could-this-be-humans replaceability test", () => {
      const { userMessage } = buildAlienRacePrompt();
      expect(userMessage).toContain(
        "could this species be swapped for humans without changing the setting?",
      );
      expect(userMessage).toContain("make its biology, psychology, lifecycle");
    });

    it("ends with a consistency pass naming the specific cross-section links", () => {
      const { userMessage } = buildAlienRacePrompt();
      expect(userMessage).toContain("run a consistency pass");
      // Field-specific, not a generic "check your work".
      expect(userMessage).toContain("## Technology");
      expect(userMessage).toContain("## Naming Conventions");
      expect(userMessage).toContain("## Culture & Social Structure");
      expect(userMessage).toContain("## Weaknesses & Constraints");
      expect(userMessage).toContain("would not work unchanged for a generic");
    });

    it("lists both the content and lore sections it expects", () => {
      const { userMessage } = buildAlienRacePrompt();
      for (const section of [...CONTENT_SECTIONS, ...LORE_SECTIONS]) {
        expect(userMessage).toContain(section);
      }
    });

    it("passes campaign context and avoided names through", () => {
      const { userMessage } = buildAlienRacePrompt({
        campaignContext: "The Kesh Compact controls the outer belt.",
        avoidNames: ["Zarnok"],
      });
      expect(userMessage).toContain("Kesh Compact");
      expect(userMessage).toContain("Zarnok");
    });

    it("does not re-ban a name the user introduced in campaign context", () => {
      const { userMessage } = buildAlienRacePrompt({
        campaignContext: "The Ulmenaar have held the reach for centuries.",
        avoidNames: ["Ulmenaar"],
      });
      expect(userMessage).not.toContain(
        "do not use these campaign-specific names: Ulmenaar",
      );
    });
  });

  describe("prose rules (#6068)", () => {
    const { systemInstruction, userMessage } = buildAlienRacePrompt(
      {},
      seededRng(1),
    );
    const [rules, consistencyPass] = userMessage.split(
      "Before returning, run a consistency pass:",
    ) as [string, string];

    it("asks for British English in the instruction and the brief", () => {
      expect(systemInstruction).toContain("British English");
      expect(rules).toContain("British English");
      expect(consistencyPass).toMatch(/British spelling/);
    });

    it("asks for each limit once and no sentences that echo the rules", () => {
      expect(rules).toMatch(/State each exception or limit once/);
      expect(rules).toMatch(/never write sentences that announce/i);
      expect(consistencyPass).toMatch(/each limit is stated once/);
      expect(consistencyPass).toMatch(/no sentence announces a rule/);
    });

    it("shows the reasoning instead of labelling it", () => {
      expect(rules).not.toContain("and be stated as such");
      expect(rules).not.toContain("with defensible reasoning");
      expect(rules).toContain("let the history show it");
    });

    it("asks for example names, table detail and a known channel for outside news", () => {
      expect(rules).toMatch(/3-5 example names/);
      expect(rules).toMatch(/full introduction/);
      expect(rules).toMatch(/concrete details a GM can describe/);
      expect(rules).toMatch(/must have a stated way of knowing it/);
      expect(consistencyPass).toMatch(/at least three example names/);
      expect(consistencyPass).toMatch(/how they know it/);
    });

    it("requires the body plan in a social concept, not only in tools", () => {
      expect(rules).toMatch(
        /six limbs must change their tools or architecture and at least one social concept/,
      );
    });

    it("keeps the grounded physical check out of freeform mode", () => {
      const freeform = buildAlienRacePrompt(
        { generationMode: FREEFORM_MODE },
        seededRng(1),
      ).userMessage;
      expect(freeform).not.toContain("confirm the physical picture holds");
      expect(userMessage).toContain("confirm the physical picture holds");
    });
  });

  describe("parseAlienRaceResponse", () => {
    const valid = JSON.stringify({
      title: "Ith'vareen",
      summary: "A species that cannot lie about feeling.",
      content: "## Overview\nThey are six-limbed.",
      lore: "## Weaknesses & Constraints\n- Fragile forward limbs.",
      labels: ["hexapodal"],
    });

    it("parses a valid response and always prefixes the alien-race label", () => {
      const result = parseAlienRaceResponse(valid);
      expect(result.title).toBe("Ith'vareen");
      expect(result.type).toBe("creature");
      expect(result.labels[0]).toBe("alien-race");
      expect(result.labels).toContain("hexapodal");
    });

    it("keeps valid visual cues and drops names, digits and over-long cues", () => {
      const result = parseAlienRaceResponse(
        JSON.stringify({
          title: "Ith'vareen",
          summary: "A species that cannot lie about feeling.",
          content: "## Overview\nThey are six-limbed.",
          lore: "## Weaknesses & Constraints\n- Fragile forward limbs.",
          visualCues: [
            "six-limbs-total",
            "Four Load-Bearing Legs",
            "two-manipulator-arms",
            "ocean-world",
            "chemical-pheromonal",
            "hard-sci-fi",
            "6-limbs",
            "Ith'vareen",
            "a cue with far too many words in it to be a compact cue at all yes",
          ],
        }),
      );
      expect(result.visualCues).toEqual([
        "six-limbs-total",
        "four-load-bearing-legs",
        "two-manipulator-arms",
        "ocean-world",
        "chemical-pheromonal",
        "hard-sci-fi",
      ]);
    });

    it("omits a non-empty cue set below the six-cue minimum, and keeps six", () => {
      const base = {
        title: "Ith'vareen",
        content: "## Overview\nThey are six-limbed.",
        lore: "## Weaknesses & Constraints\n- Fragile forward limbs.",
      };
      const five = parseAlienRaceResponse(
        JSON.stringify({
          ...base,
          visualCues: [
            "six-limbs-total",
            "four-load-bearing-legs",
            "two-manipulator-arms",
            "ocean-world",
            "chemical-pheromonal",
          ],
        }),
      );
      expect(five.visualCues).toBeUndefined();
      const six = parseAlienRaceResponse(
        JSON.stringify({
          ...base,
          visualCues: [
            "six-limbs-total",
            "four-load-bearing-legs",
            "two-manipulator-arms",
            "ocean-world",
            "chemical-pheromonal",
            "hard-sci-fi",
          ],
        }),
      );
      expect(six.visualCues).toHaveLength(6);
    });

    it("drops cues that repeat the species name, even when the name is a valid cue", () => {
      const result = parseAlienRaceResponse(
        JSON.stringify({
          title: "marrowbright",
          content: "## Overview\nThey are six-limbed.",
          lore: "## Weaknesses & Constraints\n- Fragile forward limbs.",
          visualCues: [
            "marrowbright",
            "six-limbs-total",
            "four-load-bearing-legs",
            "two-manipulator-arms",
            "ocean-world",
            "chemical-pheromonal",
            "hard-sci-fi",
          ],
        }),
      );
      expect(result.visualCues).not.toContain("marrowbright");
      expect(result.visualCues).toHaveLength(6);
    });

    it("omits visualCues when every cue is invalid, without failing the parse", () => {
      const result = parseAlienRaceResponse(
        JSON.stringify({
          title: "Ith'vareen",
          content: "## Overview\nThey are six-limbed.",
          lore: "## Weaknesses & Constraints\n- Fragile forward limbs.",
          visualCues: ["6-limbs", "Ith'vareen", 42],
        }),
      );
      expect(result.visualCues).toBeUndefined();
      expect(result.title).toBe("Ith'vareen");
    });

    it("parses a fenced response", () => {
      const result = parseAlienRaceResponse("```json\n" + valid + "\n```");
      expect(result.title).toBe("Ith'vareen");
    });

    it("throws on a response missing content, so the local fallback runs", () => {
      // content holds ten of the fourteen sections and the whole main column;
      // returning "" would render a near-empty draft instead of falling back.
      expect(() =>
        parseAlienRaceResponse(
          JSON.stringify({
            title: "Ith'vareen",
            lore: "## Weaknesses & Constraints\n- Fragile limbs.",
          }),
        ),
      ).toThrow(/missing content/);
      expect(() =>
        parseAlienRaceResponse(
          JSON.stringify({
            title: "Ith'vareen",
            content: "   ",
            lore: "## Weaknesses & Constraints\n- Fragile limbs.",
          }),
        ),
      ).toThrow(/missing content/);
    });

    it("throws on a response missing a title or lore", () => {
      expect(() =>
        parseAlienRaceResponse(JSON.stringify({ lore: "x" })),
      ).toThrow(/missing a title/);
      expect(() =>
        parseAlienRaceResponse(JSON.stringify({ title: "Ith'vareen" })),
      ).toThrow(/missing lore/);
    });

    it("throws on a banned title so the caller can fall back locally", () => {
      expect(() =>
        parseAlienRaceResponse(
          JSON.stringify({
            title: "Elara",
            content: "## Overview",
            lore: "## Weaknesses",
          }),
        ),
      ).toThrow(/banned title/);
    });

    it("throws on an avoided title", () => {
      expect(() =>
        parseAlienRaceResponse(
          JSON.stringify({
            title: "Ith'vareen",
            content: "## Overview",
            lore: "## Weaknesses",
          }),
          ["Ith'vareen"],
        ),
      ).toThrow(/banned title/);
    });

    it("cleans up duplicated punctuation from AI prose", () => {
      const result = parseAlienRaceResponse(
        JSON.stringify({
          title: "Ith'vareen",
          summary: "They cannot lie..",
          content: "## Overview\nThey  broadcast feeling.",
          lore: "## Weaknesses & Constraints\n- Fragile  limbs.",
        }),
      );
      expect(result.summary).toBe("They cannot lie.");
      expect(result.content).toContain("They broadcast feeling.");
      expect(result.lore).toContain("Fragile limbs.");
    });
  });

  // Regression test (#3108): alienRaceConfig.genres is its own closed list
  // and does not include "Superhero / Comic Book". Content isn't keyed by
  // genre, so passing it through should never crash.
  describe("Superhero theme regression (#3108)", () => {
    it("does not crash when passed the Superhero theme", () => {
      expect(alienRaceConfig.genres).not.toContain("Superhero / Comic Book");

      const resolved = resolveAlienRace(
        { genre: "Superhero / Comic Book" },
        seededRng(3),
      );
      expect(resolved.genre).toBe("Superhero / Comic Book");

      const out = generateAlienRaceLocal(
        { genre: "Superhero / Comic Book" },
        seededRng(3),
      );
      expect(out.type).toBe("creature");
      expect(out.content).toBeTruthy();
    });
  });

  it("writes the relation as a predicate after 'currently', not as a bare noun phrase", () => {
    const uneasy = generateAlienRaceLocal(
      { relationToOutsiders: "Uneasy ceasefire" },
      () => 0,
    );
    expect(uneasy.content).toContain(
      "they are currently in an uneasy ceasefire.",
    );
    expect(uneasy.content).toContain(
      "They are currently in an uneasy ceasefire.",
    );
    expect(`${uneasy.summary}\n${uneasy.content}`).not.toMatch(
      /currently uneasy ceasefire|as uneasy ceasefire/,
    );

    const client = generateAlienRaceLocal(
      { relationToOutsiders: "Client species" },
      () => 0,
    );
    expect(client.content).toContain("They are currently a client species.");
    expect(client.content).not.toMatch(/currently client species/);

    const custom = generateAlienRaceLocal(
      { relationToOutsiders: "__proto__" },
      () => 0,
    );
    expect(custom.content).toContain("they are currently __proto__.");
    expect(custom.content).not.toContain("[object Object]");
  });
});
