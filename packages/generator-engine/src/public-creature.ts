/**
 * Public Creature / Monster generator (#2402) — framework-free generator
 * producing distinctive creatures, beasts, monsters, alien fauna, constructs,
 * undead, and mounts for tabletop campaigns.
 *
 * Produces coherent ecology, appearance, abilities, weaknesses, signs,
 * encounter tactics, harvestable materials, and adventure hooks rather than
 * narrow stat blocks or disjointed traits.
 */

import { withPublicCreativeCue } from "./public-creative-diversity";
import type { PublicGeneratorOutput } from "./public-generator-types";
import { NAME_BAN_PROMPT } from "./public-npc";
import { type Rng, defaultRng, pickFrom } from "./random-utils";
import { parseFencedJson } from "./llm-response-utils";
import { creatureBearingRule } from "./creature-bearing-rule";
import { creatureVisualCuesField } from "./visual-cues-field";
import {
  avoidNamesExcludingContext,
  formatCampaignContextBlock,
} from "./campaign-context";
import {
  CREATURE_NAME_PREFIXES,
  CREATURE_NAME_ROOTS,
  LOCAL_SIGNATURE_TRAITS,
  creatureConfig,
} from "./public-creature-constants";

export { creatureConfig };

export interface CreatureGeneratorOptions {
  genre?: string;
  category?: string;
  threatLevel?: string;
  size?: string;
  temperament?: string;
  habitat?: string;
  ecologicalRole?: string;
  campaignContext?: string;
  avoidNames?: string[];
}

export interface ResolvedCreature {
  genre: string;
  category: string;
  threatLevel: string;
  size: string;
  temperament: string;
  habitat: string;
  ecologicalRole: string;
  campaignContext?: string;
  creatureName: string;
}

export interface CreaturePrompt {
  systemInstruction: string;
  userMessage: string;
  resolved: ResolvedCreature;
}

function resolvePick(
  requested: string | undefined,
  options: readonly string[],
  rng: Rng,
): string {
  const real = options.filter((o) => o !== "Random");
  if (!requested || requested === "Random") return pickFrom(real, rng);
  return requested;
}

const CREATURE_THEME_ALIASES: Record<string, string> = {
  "Vampire / Gothic Noir": "Gothic Horror",
  vampire: "Vampire / Urban Noir",
};

export function resolveCreature(
  options: CreatureGeneratorOptions,
  rng: Rng = defaultRng,
): ResolvedCreature {
  const rawGenre = options.genre || creatureConfig.genres[0];
  const genre = CREATURE_THEME_ALIASES[rawGenre] ?? rawGenre;
  const habitatChoices =
    creatureConfig.habitatByTheme[genre] ?? creatureConfig.habitats;

  const category = resolvePick(
    options.category,
    creatureConfig.categories,
    rng,
  );
  const threatLevel = resolvePick(
    options.threatLevel,
    creatureConfig.threatLevels,
    rng,
  );
  const size = resolvePick(options.size, creatureConfig.sizes, rng);
  const temperament = resolvePick(
    options.temperament,
    creatureConfig.temperaments,
    rng,
  );
  const habitat = resolvePick(options.habitat, habitatChoices, rng);
  const ecologicalRole = resolvePick(
    options.ecologicalRole,
    creatureConfig.ecologicalRoles,
    rng,
  );

  const prefix = pickFrom(CREATURE_NAME_PREFIXES, rng);
  const root = pickFrom(CREATURE_NAME_ROOTS, rng);
  const creatureName = `${prefix}-${root}`;

  return {
    genre,
    category,
    threatLevel,
    size,
    temperament,
    habitat,
    ecologicalRole,
    campaignContext: options.campaignContext?.trim() || undefined,
    creatureName,
  };
}

const CONSISTENCY_PASS =
  "Before returning, run a consistency pass: the creature's appearance, size, and body plan must match its ecological role and habitat; its signature ability and weaknesses must directly reflect its classification and anatomy; combat behaviour must align with its temperament and threat level (e.g. herbivores, scavengers, or harmless fauna must not fight to the death as mindless predators; sapient creatures must have distinct communication methods, motives, and culture); harvestable materials must be biologically or magically justified rather than generic loot drops; all signs/foreshadowing must logically result from the creature's physical traits, movement, or supernatural presence; and every entry in 'visualCues' must match the final player-visible 'Appearance & Anatomy', 'At a Glance', and observable abilities/habitat with exact spelled counts and body-part placements (never inventing unmentioned parts or leaking secret 'lore'). Decide what is observable to players versus what is secret GM knowledge: put observable biology, known abilities, combat instincts, common weaknesses, and field signs into 'content'; put hidden mechanisms, obscure weaknesses, surprise tactics, true origins behind rumours, and adventure hooks into 'lore'.";

export function buildCreaturePrompt(
  options: CreatureGeneratorOptions = {},
  sessionContext = "",
  rng: Rng = defaultRng,
): CreaturePrompt {
  const resolved = resolveCreature(options, rng);

  const avoidBlock =
    options.avoidNames && options.avoidNames.length > 0
      ? `\nAlready created or used this session — do NOT reuse these names or generate duplicate concepts:\n${avoidNamesExcludingContext(
          options.avoidNames,
          resolved.campaignContext,
        )
          .map((n) => `- ${n}`)
          .join("\n")}\n`
      : "";

  const systemInstruction =
    "You are an expert tabletop RPG creature and monster designer. Create evocative, internally consistent, and gameable creatures, beasts, horrors, alien fauna, constructs, spirits, or mounts. Faithfully respect the selected genre's tone, technology, and aesthetic. Write concrete, descriptive, system-neutral content (no game-system stat blocks or rules math). Return only valid JSON.";

  const userMessage = `Create a Creature / Monster Generator result.
Parameters:
- Genre / Theme: ${resolved.genre}
- Category / Origin: ${resolved.category}
- Threat Level: ${resolved.threatLevel}
- Size: ${resolved.size}
- Intelligence / Temperament: ${resolved.temperament}
- Habitat: ${resolved.habitat}
- Ecological Role: ${resolved.ecologicalRole}
${formatCampaignContextBlock(resolved.campaignContext)}
${avoidBlock}
Return a JSON object with:
{
  "title": "Evocative name of the creature (2-5 words)",
  "summary": "1-2 sentence core concept and ecological essence.",
  "content": "Player/table-facing markdown with sections: '### At a Glance' (bullet list with Classification, Size & Form, Habitat, Threat Level, Temperament / Sapience, Ecological Role), '### Appearance & Anatomy' (detailed physical form, color/texture, unusual anatomy, locomotion, sensory details), '### Core Concept & Ecology' (diet, typical range, visible environmental role, foraging/hunting patterns), '### Observable Abilities & Defences' (signature ability, secondary powers, defences, movement, visible senses — descriptive and system-neutral), '### Known Weaknesses & Limitations' (observable vulnerabilities and behavioral limits), '### Combat & Encounter Behaviour' (how it acts when hunting, threatened, defending young, or injured; morale and retreat conditions), '### Harvest & Remains' (useful or dangerous salvage: venom, hide, organs, bio-tech, components), '### Known Lore & Signs' (concrete field signs/tracks/sounds and common folklore or regional beliefs)${
    resolved.temperament.includes("Sapient") ||
    resolved.temperament.includes("Alien")
      ? ", '### Sapience & Society' (communication style, visible customs, public relations with outsiders)"
      : ""
  }.",
  "lore": "GM-only markdown with hidden depths and scenario material: '### True Origin & Hidden Ecology' (secret lifecycle facts, obscure reproduction, unseen ecological dependencies, supernatural or manufactured origins), '### Hidden Abilities & Surprises' (unexpected powers, second-phase triggers, surprise reactions), '### Secret Weaknesses' (obscure or non-obvious vulnerabilities that require research or discovery), '### Tactical Notes' (ambush stratagems, dirty tricks, territory traps, encounter guidance for running it dynamically), '### Truth Behind Rumours' (explanations separating local myth and superstition from reality), '### Adventure & Encounter Hooks' (2-4 distinct hooks beyond 'fight it', such as capturing, tracking, avoiding, researching, domesticating, harvesting, or bargaining)${
    resolved.temperament.includes("Sapient") ||
    resolved.temperament.includes("Alien")
      ? ", '### Secret Motives & Hidden Society' (true allegiances, covert hierarchy, bargaining leverage, secret taboos)"
      : ""
  }.",
  "labels": ["creature", "monster-generator"],
  "visualCues": ["6-16 compact lowercase kebab-case cues (each <= 64 chars, <= 6 words, counts spelled as words, defining anatomy first) derived strictly from final player-visible 'Appearance & Anatomy', 'At a Glance', and observable abilities/habitat. Preserve exact counts and placements for hybrid or multi-part anatomy (e.g. chimera, large, quadruped, three-heads-total, lioness-main-head, ibex-shoulder-head, serpent-headed-tail, split-hind-hooves, pale-feathered-spine, tawny-fur, heat-shimmer, desert); keep conventional beasts concise without padding; no proper names, digits, or secret lore. ${creatureBearingRule(rng)}."]
}
${CONSISTENCY_PASS}
${NAME_BAN_PROMPT}
${sessionContext ? `\n${sessionContext}` : ""}
Return only the JSON object. Do not include markdown code block formatting like \`\`\`json.`;

  return {
    systemInstruction,
    userMessage: withPublicCreativeCue(userMessage, "creature", rng),
    resolved,
  };
}

export function parseCreatureResponse(
  text: string,
  resolved: ResolvedCreature,
): PublicGeneratorOutput {
  const data = parseFencedJson<Record<string, unknown>>(text);

  const labels = Array.isArray(data.labels)
    ? data.labels.filter((l): l is string => typeof l === "string")
    : ["creature", "monster-generator"];
  if (!labels.includes("creature")) labels.unshift("creature");
  if (!labels.includes("monster-generator")) labels.push("monster-generator");

  const title =
    typeof data.title === "string" && data.title.trim()
      ? data.title.trim()
      : resolved.creatureName;
  const summary =
    typeof data.summary === "string" && data.summary.trim()
      ? data.summary.trim()
      : "";
  const content =
    typeof data.content === "string" && data.content.trim()
      ? data.content.trim()
      : "";
  const lore =
    typeof data.lore === "string" && data.lore.trim() ? data.lore.trim() : "";

  if (!content || !lore) {
    throw new Error(
      "Creature response must include substantive content and lore.",
    );
  }

  return {
    type: "creature",
    kind: "creature",
    title,
    summary,
    content,
    lore,
    labels,
    ...creatureVisualCuesField(data.visualCues),
    status: "active",
  };
}

export function generateCreatureLocal(
  options: CreatureGeneratorOptions = {},
  rng: Rng = defaultRng,
): PublicGeneratorOutput {
  const r = resolveCreature(options, rng);
  const trait = pickFrom(LOCAL_SIGNATURE_TRAITS, rng);

  const summary = `A ${r.size.toLowerCase()} ${r.category.toLowerCase()} that acts as a ${r.ecologicalRole.toLowerCase()} in ${r.habitat.toLowerCase()}, known for its ${trait.ability.toLowerCase()}.`;

  const isSapient =
    r.temperament.includes("Sapient") || r.temperament.includes("Alien");

  const publicSapience = isSapient
    ? `\n\n### Sapience & Society
- **Communication**: Communicates through complex tactile gestures, chemical pheromone markers, and resonant vocal thrums.
- **Visible Customs**: Deeply territorial and clan-oriented; values reciprocal gift-giving and formal boundary markings.
- **Outsider Relations**: Treats armed intruders as potential competition, but will negotiate trade when approached with respect and non-threatening tribute.`
    : "";

  const secretSapience = isSapient
    ? `\n\n### Secret Motives & Hidden Society
- **Covert Hierarchy**: Governed by an elder brood-council communicating through deep infrasound below mortal hearing range.
- **Secret Leverage**: Guards ancient subterranean relics from predecessor civilizations that they hold sacred but do not fully understand.`
    : "";

  const content = `### At a Glance
- **Classification**: ${r.category}
- **Size & Form**: ${r.size}
- **Habitat**: ${r.habitat}
- **Threat Level**: ${r.threatLevel}
- **Temperament / Sapience**: ${r.temperament}
- **Ecological Role**: ${r.ecologicalRole}

### Appearance & Anatomy
The ${r.creatureName} possesses a dense, adapted physique tailored for survival in ${r.habitat.toLowerCase()}. Its outer layer displays mottled coloration suited for natural concealment, reinforced with fibrous sinew and hardened plates along its dorsal ridge. Movement is deliberate and efficient, conserving energy until an immediate need demands sudden bursts of speed.

### Core Concept & Ecology
The ${r.creatureName} functions as a ${r.ecologicalRole.toLowerCase()} within ${r.habitat.toLowerCase()}. It establishes seasonal territory around natural food caches and migratory choke-points, patrolling its perimeter with predictable frequency. It feeds primarily on local flora, fauna, and mineral deposits, shaping the surrounding biome through its feeding corridors.

### Observable Abilities & Defences
- **${trait.ability}**: ${trait.abilityDesc}
- **Adaptive Mobility**: Navigates difficult terrain within ${r.habitat.toLowerCase()} without loss of momentum or balance.
- **Sensory Acuity**: Acute olfactory and vibrational perception, detecting encroaching entities long before visual contact.

### Known Weaknesses & Limitations
- **${trait.weakness}**
- **Behavioural Limitation**: Reluctant to cross open, exposed areas with bright light or strong drafts unless starved.

### Combat & Encounter Behaviour
When threatened, the creature adopts a defensive posture, issuing low warning signals to discourage confrontation. If cornered or defending its territory, it unleashes its **${trait.ability}** before maneuvering toward flanking angles. If reduced to severe injury or if its prey proves too resilient, it disengages rapidly into familiar crevices.

### Harvest & Remains
${trait.salvage}

### Known Lore & Signs
- **Field Signs**: ${trait.signs.join("; ")}.
- **Common Belief**: Regional hunters and scouts recognise the creature by its distinct seasonal calls and territory scrapings.${publicSapience}`;

  const lore = `### True Origin & Hidden Ecology
The ${r.creatureName}'s presence is deeply tied to subterranean ley-seams and nutrient surges. Its reproductive cycle is tied to environmental shifts, producing small clutches of dormant cocoons that remain viable for decades until specific seasonal moisture or etheric resonance triggers emergence.

### Hidden Abilities & Surprises
- **${trait.hiddenAbility}**
- **Symbiotic Alarm**: Disturbed nests release airborne spore markers that agitate other nearby fauna into a defensive frenzy.

### Secret Weaknesses
- **${trait.secretWeakness}**
- **Metabolic Crash**: Expending its **${trait.ability}** consecutively rapidly depletes its internal reserves, leaving it sluggish for several minutes afterward.

### Tactical Notes
- **Choke-Point Ambush**: Uses environmental shadows and acoustic echoes to split adventuring parties, striking the rearguard while creating simulated noise ahead.
- **Lair Traps**: Pre-excavates false sinkholes and loose talus slopes around its den to collapse under heavy intruders.

### Truth Behind Rumours
- **Local Legend (Distorted)**: Legends claim it is born from the concentrated malice of lost wanderers.
- **The Reality**: It is simply an ancient evolutionary offshoot preserved in isolated biomes, displaying heightened predator intelligence rather than supernatural cursed malice.

### Adventure & Encounter Hooks
- **The Blocked Route**: A family of ${r.creatureName}s has claimed a crucial trade pass as their nesting territory, halting transit until they can be peacefully relocated or driven off.
- **The Harvester's Contract**: A local apothecary or researcher offers a substantial bounty for intact biological samples without killing the specimen.
- **The Omens Below**: Sightings of ${r.creatureName}s fleeing their native deep habitats suggest a far greater seismic or supernatural disturbance is waking beneath the region.${secretSapience}`;

  const labels = [
    "creature",
    "monster-generator",
    r.category.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    r.genre.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  ];

  return {
    type: "creature",
    kind: "creature",
    title: r.creatureName,
    summary,
    content,
    lore,
    labels,
    status: "active",
  };
}
