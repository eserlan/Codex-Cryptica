/**
 * Alien Race Generator (#2122) — produces a coherent alien species rather than
 * "humans with unusual appearances".
 *
 * The organising principle is **consequence**: every major biological or
 * environmental trait must visibly change something else about the species.
 * Six limbs should show up in their tools and architecture; chemical
 * communication should change what privacy and deception mean to them;
 * extreme longevity should change how their politics and inheritance work.
 *
 * That principle is enforced in two places, deliberately:
 *   - The **local fallback** encodes it structurally. Each trait profile below
 *     carries the downstream consequences it implies, and the generated
 *     sections are assembled from those consequences rather than from
 *     independent per-section option pools. A local draft therefore cannot
 *     produce a six-limbed species whose technology ignores its limbs.
 *   - The **prompt** states it as a rule and closes with a consistency pass
 *     naming the specific cross-section links to verify.
 *
 * Framework-free, for the marketing/SEO generator surface (no login, no vault
 * context) — mirrors the public-star-system.ts / public-world.ts split used by
 * every generator with an in-app, vault-grounded sibling.
 */

import type { PublicGeneratorOutput } from "./public-generator-types";
export {
  GROUNDED_MODE,
  FREEFORM_MODE,
  alienRaceConfig,
} from "./public-alien-race-constants";

import { parseFencedJson, sanitizeText } from "./llm-response-utils";
import {
  creatureVisualCuesField,
  parseCreatureVisualCues,
} from "./visual-cues-field";
import { defaultRng, pickFrom, type Rng } from "./random-utils";
import { withPublicCreativeCue } from "./public-creative-diversity";
import { BANNED_NAMES, NAME_BAN_PROMPT } from "./public-npc-constants";
import {
  CORE_CONCEPT_RULE,
  CONCEPT_LIMITS_RULE,
  CONSEQUENCE_RULE,
  BIOLOGY_SHAPES_RULE,
  VARY_TEMPLATE_RULE,
  NO_MONOCULTURE_RULE,
  ALIEN_RACE_SYSTEM_INSTRUCTION,
  ALIEN_RACE_OUTPUT_CONTRACT,
  GROUNDED_RIGOUR_RULE,
  alienRaceConsistencyPass,
  ALIEN_RACE_STYLE_RULE,
  ALIEN_RACE_TABLE_RULE,
} from "./public-alien-race-rules";
import {
  avoidNamesExcludingContext,
  formatCampaignContextBlock,
} from "./campaign-context";
import {
  GROUNDED_MODE,
  FREEFORM_MODE,
  alienRaceConfig,
  BODY_PLANS,
  ENVIRONMENTS,
  COMMUNICATION,
  LIFESPANS,
  PSYCHOLOGIES,
  CONTINGENCIES,
  RELATIONS,
  type TraitProfile,
  type BodyPlanProfile,
  type EnvironmentProfile,
  type CommunicationProfile,
  type LifespanProfile,
} from "./public-alien-race-constants";

export interface AlienRaceGeneratorOptions {
  genre?: string;
  generationMode?: string;
  homeEnvironment?: string;
  bodyPlan?: string;
  psychology?: string;
  socialOrganisation?: string;
  technologyLevel?: string;
  relationToOutsiders?: string;
  /** Free-text world/campaign background from the form's context field. */
  campaignContext?: string;
  /** Existing titles to avoid when making a local fallback. */
  avoidNames?: string[];
}

export interface AlienRacePrompt {
  systemInstruction: string;
  userMessage: string;
}

/** The fully-resolved trait set a draft was built from. */
export interface ResolvedAlienRace {
  genre: string;
  generationMode: string;
  homeEnvironment: string;
  bodyPlan: string;
  psychology: string;
  socialOrganisation: string;
  technologyLevel: string;
  relationToOutsiders: string;
}

function choose(
  value: string | undefined,
  choices: readonly string[],
  rng: Rng,
): string {
  return value?.trim() || pickFrom(choices, rng);
}

const isFreeform = (mode: string) =>
  mode.trim().toLowerCase() === FREEFORM_MODE.toLowerCase();

/** Profile fragments are stored lowercase so they can start or continue a sentence. */
const capitalise = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Indefinite article for a following word. The technology levels are the only
 * place this matters — "an industrial level" but "a pre-industrial level" —
 * and a first-letter vowel check covers every value in that pool.
 */
const article = (word: string) => (/^[aeiou]/i.test(word.trim()) ? "an" : "a");

/**
 * Turns a relation option into a predicate that follows "they are currently":
 * "in an uneasy ceasefire", "a client species". The option names are noun
 * phrases, so using them bare reads as "they are currently uneasy ceasefire".
 */
const RELATION_PHRASES: Record<string, string> = {
  "First contact pending": "awaiting first contact",
  "Established trade partners": "established trade partners",
  "Uneasy ceasefire": "in an uneasy ceasefire",
  "Client species": "a client species",
  "Feared isolates": "feared isolates",
  "Scattered diaspora": "a scattered diaspora",
  "Active belligerents": "active belligerents",
};
const relationPhrase = (name: string): string =>
  Object.prototype.hasOwnProperty.call(RELATION_PHRASES, name)
    ? RELATION_PHRASES[name]
    : name.toLowerCase();

/**
 * Resolves a trait against its pool, honouring the generation mode: an exotic
 * trait is only reachable in Freeform mode, but an explicit user choice is
 * always respected (the form can offer a custom value, and a user who typed
 * "Crystalline lattice" meant it).
 */
function chooseProfile<T extends TraitProfile>(
  value: string | undefined,
  profiles: readonly T[],
  mode: string,
  rng: Rng,
): T {
  const requested = value?.trim();
  if (requested) {
    const match = profiles.find(
      (p) => p.name.toLowerCase() === requested.toLowerCase(),
    );
    if (match) return match;
  }
  const available = isFreeform(mode)
    ? profiles
    : profiles.filter((p) => !p.exotic);
  return pickFrom(available.length ? available : profiles, rng);
}

function chooseName(avoidNames: readonly string[], rng: Rng): string {
  const forbidden = new Set(
    avoidNames.map((name) => name.trim().toLowerCase()),
  );
  const available = alienRaceConfig.names.filter(
    (name) => !forbidden.has(name.toLowerCase()),
  );
  return pickFrom(available.length ? available : alienRaceConfig.names, rng);
}

function label(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Picks the communication channel the body plan and environment actually
 * support, rather than rolling it independently — this is the consequence
 * principle applied to a trait the form does not expose. A species with no
 * line of sight in a dense jungle does not signal by light.
 */
function deriveCommunication(
  bodyPlan: BodyPlanProfile,
  environment: EnvironmentProfile,
  rng: Rng,
): CommunicationProfile {
  const byName = (name: string) =>
    COMMUNICATION.find((c) => c.name === name) ?? COMMUNICATION[0];

  // The environment vetoes first: a medium that cannot carry a channel beats
  // any preference the body plan has. Vacuum carries neither air-borne
  // chemistry nor sound; open water carries no air-borne chemistry.
  const supported = COMMUNICATION.filter((channel) => {
    if (environment.name === "Deep void") {
      return (
        channel.name === "Electromagnetic field modulation" ||
        channel.name === "Bioluminescent patterning"
      );
    }
    if (environment.name === "Ocean world") {
      return channel.name !== "Chemical / pheromonal";
    }
    // Short sightlines make visual signalling useless.
    if (environment.name === "Dense-jungle world") {
      return channel.name !== "Bioluminescent patterning";
    }
    return true;
  });
  const supports = (name: string) => supported.some((c) => c.name === name);

  // Body-plan preferences, honoured only where the environment allows.
  const preferred =
    bodyPlan.name === "Plasma-bound field" ||
    bodyPlan.name === "Self-replicating machine lineage"
      ? "Electromagnetic field modulation"
      : bodyPlan.name === "Colonial swarm"
        ? "Chemical / pheromonal"
        : bodyPlan.name === "Crystalline lattice"
          ? "Infrasound"
          : undefined;
  if (preferred && supports(preferred)) return byName(preferred);
  // A plasma or machine lineage always reaches EM, whatever the medium.
  if (preferred === "Electromagnetic field modulation")
    return byName(preferred);

  const available = supported.length ? supported : COMMUNICATION;
  const grounded = available.filter((c) => !c.exotic);
  return pickFrom(grounded.length ? grounded : available, rng);
}

/** Longevity follows metabolism, which follows the environment. */
function deriveLifespan(
  environment: EnvironmentProfile,
  bodyPlan: BodyPlanProfile,
  mode: string,
  rng: Rng,
): LifespanProfile {
  const byName = (name: string) =>
    LIFESPANS.find((l) => l.name === name) ?? LIFESPANS[1];

  // Keyed off the body plan itself rather than the mode: an exotic body plan
  // can still be reached in Grounded mode by choosing it explicitly, and a
  // machine lineage with a twenty-five-year biological lifespan would
  // contradict the trait it was derived from.
  if (bodyPlan.name === "Self-replicating machine lineage") {
    return byName("Effectively perpetual");
  }
  if (bodyPlan.name === "Chitinous exoskeletal") {
    return byName("Metamorphic castes");
  }
  // Cold, slow metabolisms live long; crowded, high-predation ones do not.
  if (environment.name === "Ice world" || environment.name === "Deep void") {
    return byName("Extended");
  }
  if (environment.name === "Dense-jungle world") return byName("Brief");
  // An explicitly-chosen exotic trait unlocks the exotic lifespans alongside
  // it, so the species stays internally consistent whatever the mode says.
  const allowExotic =
    isFreeform(mode) || !!bodyPlan.exotic || !!environment.exotic;
  const available = allowExotic
    ? LIFESPANS
    : LIFESPANS.filter((l) => !l.exotic);
  return pickFrom(available, rng);
}

/** Resolve every option, filling unset ones from the mode-appropriate pools. */
export function resolveAlienRace(
  options: AlienRaceGeneratorOptions = {},
  rng: Rng = defaultRng,
): ResolvedAlienRace {
  const generationMode = choose(
    options.generationMode,
    alienRaceConfig.generationModes,
    rng,
  );
  return {
    genre: choose(options.genre, alienRaceConfig.genres, rng),
    generationMode,
    homeEnvironment: chooseProfile(
      options.homeEnvironment,
      ENVIRONMENTS,
      generationMode,
      rng,
    ).name,
    bodyPlan: chooseProfile(options.bodyPlan, BODY_PLANS, generationMode, rng)
      .name,
    psychology: choose(options.psychology, alienRaceConfig.psychologies, rng),
    socialOrganisation: choose(
      options.socialOrganisation,
      alienRaceConfig.socialOrganisations,
      rng,
    ),
    technologyLevel: choose(
      options.technologyLevel,
      alienRaceConfig.technologyLevels,
      rng,
    ),
    relationToOutsiders: choose(
      options.relationToOutsiders,
      alienRaceConfig.relationsToOutsiders,
      rng,
    ),
  };
}

/**
 * Generate a complete local draft without network access or vault writes.
 *
 * Sections are assembled from the resolved traits' own `consequence` fields,
 * so the body plan visibly reaches into Technology and Culture, the
 * communication channel into Psychology and Naming Conventions, and the
 * lifespan into Culture and Beliefs — the issue's core principle, enforced
 * structurally rather than left to chance.
 */
export function generateAlienRaceLocal(
  options: AlienRaceGeneratorOptions = {},
  rng: Rng = defaultRng,
): PublicGeneratorOutput {
  const resolved = resolveAlienRace(options, rng);
  const bodyPlan =
    BODY_PLANS.find((b) => b.name === resolved.bodyPlan) ?? BODY_PLANS[0];
  const environment =
    ENVIRONMENTS.find((e) => e.name === resolved.homeEnvironment) ??
    ENVIRONMENTS[0];
  const psychology =
    PSYCHOLOGIES.find((p) => p.name === resolved.psychology) ?? PSYCHOLOGIES[0];
  const relation =
    RELATIONS.find((r) => r.name === resolved.relationToOutsiders) ??
    RELATIONS[0];
  const communication = deriveCommunication(bodyPlan, environment, rng);
  const contingency = pickFrom(CONTINGENCIES, rng);
  const lifespan = deriveLifespan(
    environment,
    bodyPlan,
    resolved.generationMode,
    rng,
  );
  const title = chooseName(options.avoidNames ?? [], rng);

  // Each trait's consequence is spent in exactly one section, so the draft
  // reads as a chain of implications rather than restating the same fragment
  // under several headings.
  const speciality = environment.specialityShort;
  const content = [
    "## Overview",
    `The ${title} are a ${resolved.genre.toLowerCase()} species with ${bodyPlan.detail}, native to ${environment.short}. Their disposition is ${psychology.detail}, they are organised as ${resolved.socialOrganisation.toLowerCase()}, and they are currently ${relationPhrase(resolved.relationToOutsiders)}.`,
    "",
    "## Evolutionary Origin",
    `They evolved on ${environment.short}, which selected for ${environment.selectedFor}. That pressure set the constraints they have lived inside ever since — though not everything about them follows from it.`,
    "",
    "## Homeworld & Environment",
    `Their homeworld is ${environment.detail}. Because of it, ${environment.consequence}.`,
    "",
    "## Biology & Lifecycle",
    `Physically they have ${bodyPlan.detail}. They live ${lifespan.detail}; ${lifespan.consequence}.`,
    "",
    "## Senses, Communication & Psychology",
    `They communicate by ${communication.detail}, which means ${communication.consequence}. In practice, ${communication.privacy}. Temperamentally they are ${psychology.detail}: ${psychology.consequence}.`,
    "",
    "## Culture & Social Structure",
    `They organise themselves as ${resolved.socialOrganisation.toLowerCase()}. ${capitalise(lifespan.politics)}. Their body plan shows here too: ${bodyPlan.consequence}. Not all of it comes from their biology, though — ${contingency}.`,
    "",
    "## Technology",
    `At ${article(resolved.technologyLevel)} ${resolved.technologyLevel.toLowerCase()} level, their engineering shows its origins plainly: ${bodyPlan.technology}. Their acknowledged speciality is ${environment.speciality}.`,
    "",
    "## Beliefs & Worldview",
    `${capitalise(psychology.worldview)}. What another species would call faith, they treat as an accurate description of how the world has always behaved for them.`,
    "",
    "## Relations with Outsiders",
    `They are currently ${relationPhrase(resolved.relationToOutsiders)}. The friction is rarely malice: ${relation.friction}.`,
    "",
    "## Internal Factions & Conflicts",
    `One faction holds that their ${speciality} should be traded openly for standing among other species; another argues that dependence is exactly how a species like theirs gets absorbed. Neither side is wrong about the risk.`,
  ].join("\n");

  const lore = [
    "## Weaknesses & Constraints",
    `- ${capitalise(bodyPlan.weakness)}.`,
    `- ${capitalise(environment.constraint)}.`,
    "",
    "## Naming Conventions",
    `${capitalise(communication.naming)}.`,
    "",
    "## Typical Archetypes",
    `- **The Intermediary** — one of the few who can work comfortably with outsiders, and quietly distrusted at home for it.`,
    `- **The Specialist** — trained into their people's speciality, ${speciality}, and worth more abroad than at home.`,
    `- **The Unfitted** — born without the aptitude their people organise themselves around, and living proof that the pattern everyone treats as universal has exceptions.`,
    "",
    "## Adventure Hooks",
    `- A delegation of the ${title} needs an outsider to carry a message their own communication cannot safely encode.`,
    `- Something is exploiting a known weakness of theirs deliberately, and they cannot investigate it without admitting the weakness exists.`,
    `- Their two internal factions are both recruiting the party, and each is telling a partial truth about what the other intends.`,
  ].join("\n");

  return {
    type: "creature",
    title,
    // Leads with what makes them non-human rather than what they look like,
    // matching the rule the AI prompt sets for its own summary.
    summary: `The ${title} are a ${resolved.genre.toLowerCase()} species from ${environment.short}, whose ${communication.summaryPhrase} and ${lifespan.summaryPhrase} make them persistently difficult for other species to read.`,
    content,
    lore,
    labels: [
      "alien-race",
      label(resolved.genre),
      label(resolved.generationMode.split("/")[0]),
      label(resolved.bodyPlan),
      label(resolved.homeEnvironment),
      label(resolved.socialOrganisation),
      label(resolved.technologyLevel),
    ],
    ...creatureVisualCuesField([
      ...bodyPlan.cues,
      label(resolved.homeEnvironment),
      label(communication.name),
      label(resolved.genre),
    ]),
    status: "active",
  };
}

/** Build the dedicated AI brief; campaign context is prepended by the registry. */
export function buildAlienRacePrompt(
  options: AlienRaceGeneratorOptions = {},
  rng: Rng = defaultRng,
): AlienRacePrompt {
  const genre = options.genre?.trim() || "science-fiction";
  const generationMode = options.generationMode?.trim() || GROUNDED_MODE;
  // Unset options are listed as an explicit "your choice" rather than being
  // dropped, so the brief always shows the model the full parameter set.
  const UNSET = "your choice";
  const homeEnvironment = options.homeEnvironment?.trim() || UNSET;
  const bodyPlan = options.bodyPlan?.trim() || UNSET;
  const psychology = options.psychology?.trim() || UNSET;
  const socialOrganisation = options.socialOrganisation?.trim() || UNSET;
  const technologyLevel = options.technologyLevel?.trim() || UNSET;
  const relationToOutsiders = options.relationToOutsiders?.trim() || UNSET;

  const extraAvoidedNames = avoidNamesExcludingContext(
    options.avoidNames ?? [],
    options.campaignContext,
  )
    .map((name) => name.trim())
    .filter(Boolean);
  const nameRestrictions = extraAvoidedNames.length
    ? ` Also do not use these campaign-specific names: ${extraAvoidedNames.join(", ")}.`
    : "";

  // A user can reach an exotic trait in Grounded mode by choosing it
  // explicitly (the selects accept custom values, and the in-app registry
  // offers every trait regardless of mode). Blanket-forbidding exotic life in
  // that case would contradict the request line directly above it, so the
  // prohibition carves out whatever they actually asked for.
  const explicitExotic = [
    BODY_PLANS.find(
      (b) =>
        b.exotic &&
        b.name.toLowerCase() === options.bodyPlan?.trim().toLowerCase(),
    )?.name,
    ENVIRONMENTS.find(
      (e) =>
        e.exotic &&
        e.name.toLowerCase() === options.homeEnvironment?.trim().toLowerCase(),
    )?.name,
  ].filter((name): name is string => !!name);

  // Applies to both grounded variants: the plausibility bar is about internal
  // consistency and avoiding howlers, not about writing a physics lecture.

  const groundedGuidance = explicitExotic.length
    ? `Generation mode is Grounded / Evolutionary, with one deliberate exception: the user explicitly asked for ${explicitExotic.join(" and ")}, which you must keep. Treat that as the single non-standard element and build everything else around it as plausibly as possible — the rest of the species should still be clearly shaped by selection pressure from its environment, and the exception itself must obey a consistent internal logic with the same concrete downstream consequences an ordinary biological trait would have. Do not add further exotic traits beyond the one asked for.${GROUNDED_RIGOUR_RULE}`
    : `Generation mode is Grounded / Evolutionary: the species must be biologically plausible and clearly shaped by selection pressure from its environment. No crystalline, plasma, energy-based or machine life. Every trait should have an evolutionary reason a xenobiologist could argue for.${GROUNDED_RIGOUR_RULE}`;

  const modeGuidance = isFreeform(generationMode)
    ? "Generation mode is Freeform / Fantastic: exotic life is permitted — crystalline organisms, colonial swarm minds, plasma structures, self-replicating machine lineages, life with no planetary origin. Exotic does not mean arbitrary: whatever you choose still has to obey its own internal logic consistently, and its strangeness must produce the same concrete downstream consequences a biological trait would."
    : groundedGuidance;

  const genreGuidance =
    genre.toLowerCase() === "cosmic horror"
      ? "For Cosmic Horror, the species' alienness should be genuinely unsettling rather than merely exotic — what makes them frightening is that their priorities are coherent and simply not ours. Avoid making them evil; make them indifferent in a way that has consequences."
      : genre.toLowerCase() === "hard sci-fi"
        ? "For Hard Sci-Fi, keep biology, biochemistry and technology extrapolated from real principles — no unexplained psionics, no biology that violates thermodynamics for convenience."
        : genre.toLowerCase() === "cyberpunk"
          ? "For Cyberpunk, foreground who profits from this species — their labour, their biology, their homeworld's resources — and what augmentation or dependency that has created."
          : genre.toLowerCase() === "post-apocalyptic"
            ? "For Post-Apocalyptic, the species is living after something ended: their technology should be salvaged or inherited rather than understood, and their culture organised around what was lost."
            : "For Space Opera, the species should slot into a populated interstellar setting — give them a clear niche, a reputation, and a stake in someone else's politics.";

  return {
    systemInstruction: ALIEN_RACE_SYSTEM_INSTRUCTION,
    userMessage: withPublicCreativeCue(
      `Create a ${genre} alien species from these starting parameters:
- Home environment: ${homeEnvironment}
- Body plan: ${bodyPlan}
- Psychology: ${psychology}
- Social organisation: ${socialOrganisation}
- Technology level: ${technologyLevel}
- Relationship to other species: ${relationToOutsiders}
${formatCampaignContextBlock(options.campaignContext)}

${modeGuidance}

${genreGuidance}

${ALIEN_RACE_OUTPUT_CONTRACT}

${CORE_CONCEPT_RULE}

${CONCEPT_LIMITS_RULE}

${CONSEQUENCE_RULE}

${BIOLOGY_SHAPES_RULE}

${VARY_TEMPLATE_RULE}

${NO_MONOCULTURE_RULE}

${ALIEN_RACE_STYLE_RULE}

${ALIEN_RACE_TABLE_RULE}

${NAME_BAN_PROMPT}${nameRestrictions}

${alienRaceConsistencyPass(isFreeform(generationMode))}`,
      "creature",
      rng,
    ),
  };
}

/** Alien cues below the 6-cue prompt minimum are omitted, not matched on. */
function alienVisualCuesField(
  raw: unknown,
  title: string,
): {
  visualCues?: string[];
} {
  const titleTokens = new Set(
    title
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean),
  );
  const cues = parseCreatureVisualCues(raw).filter(
    (cue) => !cue.split("-").some((token) => titleTokens.has(token)),
  );
  return cues.length >= 6 ? { visualCues: cues } : {};
}

/** Parse an AI alien race draft into the public generator output contract. */
export function parseAlienRaceResponse(
  text: string,
  avoidNames: readonly string[] = [],
): PublicGeneratorOutput {
  const data = parseFencedJson<{
    title?: unknown;
    summary?: unknown;
    content?: unknown;
    lore?: unknown;
    labels?: unknown;
    visualCues?: unknown;
  }>(text);

  if (typeof data.title !== "string" || !data.title.trim()) {
    throw new Error("Alien race response is missing a title.");
  }
  if (typeof data.lore !== "string" || !data.lore.trim()) {
    throw new Error("Alien race response is missing lore.");
  }
  // "content" carries ten of the fourteen sections and is the whole main
  // column. Returning "" for a missing one would render a near-empty draft;
  // throwing lets runWithAIFallback drop to the local tables instead.
  if (typeof data.content !== "string" || !data.content.trim()) {
    throw new Error("Alien race response is missing content.");
  }
  const forbidden = new Set(
    [...BANNED_NAMES, ...avoidNames].map((name) => name.trim().toLowerCase()),
  );
  if (forbidden.has(data.title.trim().toLowerCase())) {
    throw new Error("Alien race response uses a banned title.");
  }

  const labels = [
    "alien-race",
    ...(Array.isArray(data.labels)
      ? data.labels.filter(
          (item): item is string => typeof item === "string" && !!item.trim(),
        )
      : []),
  ].filter((item, index, all) => all.indexOf(item) === index);

  return {
    type: "creature",
    title: data.title.trim(),
    summary: typeof data.summary === "string" ? sanitizeText(data.summary) : "",
    content: sanitizeText(data.content.trim()),
    lore: sanitizeText(data.lore.trim()),
    labels,
    ...alienVisualCuesField(data.visualCues, data.title.trim()),
    status: "active",
  };
}
