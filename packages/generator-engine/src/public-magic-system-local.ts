import { BANNED_NAMES } from "./public-npc";
import { type Rng, defaultRng, pickFrom } from "./random-utils";
import {
  AUTO_OPTION,
  MAGIC_TRADITION_CORES,
  OPTIONAL_SOFT_LIMITS,
  classifyMagicGenre,
  magicSystemConfig,
  type GenreFamily,
  type TraditionCore,
} from "./public-magic-system-constants";
import { EXTRA_MAGIC_TRADITION_CORES } from "./public-magic-system-traditions";
import type { PublicGeneratorOutput } from "./public-generator-types";
import type {
  MagicSystemDocument,
  MagicSystemGeneratorOptions,
  MagicSystemInstitution,
  MagicSystemResource,
  MagicSystemRigidity,
  ResolvedMagicSystem,
} from "./public-magic-system-types";

const ALL_CORES: readonly TraditionCore[] = [
  ...MAGIC_TRADITION_CORES,
  ...EXTRA_MAGIC_TRADITION_CORES,
];

const RESERVED_EXAMPLE_NAMES = new Set([
  "ash-weaving",
  "harbour cords",
  "kiln-glass sigils",
  "tide-mark reckoning",
]);

function isAutoOrBlank(value?: string): boolean {
  const trimmed = value?.trim();
  return !trimmed || trimmed === AUTO_OPTION;
}

export function inferRigidity(designApproach?: string): MagicSystemRigidity {
  const lower = (designApproach ?? "").toLowerCase();
  if (lower.startsWith("hard") || /\bexplicit rules\b/.test(lower))
    return "hard";
  if (lower.startsWith("soft") || /\bmysterious\b|\bunbounded\b/.test(lower))
    return "soft";
  return "hybrid";
}

function defaultDesignLabel(rigidity: MagicSystemRigidity): string {
  if (rigidity === "hard") return magicSystemConfig.designApproaches[1];
  if (rigidity === "soft") return magicSystemConfig.designApproaches[2];
  return magicSystemConfig.designApproaches[0];
}

function pickCompatibleCore(
  rigidity: MagicSystemRigidity,
  source: string | undefined,
  capabilities: string | undefined,
  rng: Rng,
): TraditionCore {
  const byRigidity = ALL_CORES.filter((c) => c.rigidity === rigidity);
  const pool = byRigidity.length > 0 ? byRigidity : ALL_CORES;
  const exactBoth = pool.filter(
    (c) =>
      (!isAutoOrBlank(source) ? c.preferredSource === source : true) &&
      (!isAutoOrBlank(capabilities)
        ? c.preferredCapability === capabilities
        : true),
  );
  if (exactBoth.length > 0) return pickFrom(exactBoth, rng);
  const matchCap = !isAutoOrBlank(capabilities)
    ? pool.filter((c) => c.preferredCapability === capabilities)
    : [];
  if (matchCap.length > 0) return pickFrom(matchCap, rng);
  const matchSource = !isAutoOrBlank(source)
    ? pool.filter((c) => c.preferredSource === source)
    : [];
  if (matchSource.length > 0) return pickFrom(matchSource, rng);
  return pickFrom(pool, rng);
}

function pickLimitForRigidity(
  requested: string | undefined,
  rigidity: MagicSystemRigidity,
  core: TraditionCore,
): { limitsAndCosts: string; hasExplicitCosts: boolean } {
  const trimmed = requested?.trim();
  if (!trimmed || trimmed === AUTO_OPTION) {
    if (rigidity === "soft") {
      return { limitsAndCosts: OPTIONAL_SOFT_LIMITS, hasExplicitCosts: false };
    }
    return { limitsAndCosts: core.preferredLimit, hasExplicitCosts: true };
  }
  if (
    trimmed === OPTIONAL_SOFT_LIMITS ||
    /^(optional|none|unspecified)\b/i.test(trimmed)
  ) {
    return { limitsAndCosts: OPTIONAL_SOFT_LIMITS, hasExplicitCosts: false };
  }
  return { limitsAndCosts: trimmed, hasExplicitCosts: true };
}

export function resolveMagicSystem(
  options: MagicSystemGeneratorOptions = {},
  rng: Rng = defaultRng,
): { resolved: ResolvedMagicSystem; core: TraditionCore } {
  const genre =
    options.genre?.trim() ||
    options.theme?.trim() ||
    magicSystemConfig.genres[0];
  const rigidity = inferRigidity(options.designApproach);
  const designApproach =
    options.designApproach?.trim() || defaultDesignLabel(rigidity);
  const core = pickCompatibleCore(
    rigidity,
    options.source,
    options.capabilities,
    rng,
  );
  const tone =
    options.tone?.trim() ||
    (rigidity === "soft"
      ? "Mythic & Wondrous"
      : rigidity === "hard"
        ? "Grounded & Institutional"
        : "Uncanny & Perilous");
  const source = isAutoOrBlank(options.source)
    ? core.preferredSource
    : options.source!.trim();
  const capabilities = isAutoOrBlank(options.capabilities)
    ? core.preferredCapability
    : options.capabilities!.trim();
  const { limitsAndCosts, hasExplicitCosts } = pickLimitForRigidity(
    options.limitsAndCosts,
    rigidity,
    core,
  );
  const failureBehaviour = isAutoOrBlank(options.failureBehaviour)
    ? core.preferredFailure
    : options.failureBehaviour!.trim();
  const learningProgression = isAutoOrBlank(options.learningProgression)
    ? core.preferredLearning
    : options.learningProgression!.trim();
  const worldImpact = isAutoOrBlank(options.worldImpact)
    ? magicSystemConfig.worldImpacts[0]
    : options.worldImpact!.trim();

  return {
    resolved: {
      genre,
      rigidity,
      designApproach,
      tone,
      source,
      capabilities,
      limitsAndCosts,
      hasExplicitCosts,
      failureBehaviour,
      learningProgression,
      worldImpact,
      campaignContext: options.campaignContext?.trim() || undefined,
      avoidNames: options.avoidNames ?? [],
    },
    core,
  };
}

function isNameDisallowed(candidate: string, avoidSet: Set<string>): boolean {
  const key = candidate.trim().toLowerCase();
  if (!key || avoidSet.has(key) || RESERVED_EXAMPLE_NAMES.has(key)) return true;
  for (const banned of BANNED_NAMES) {
    if (key.includes(banned.toLowerCase())) return true;
  }
  return false;
}

const UNIQUE_MODIFIERS = [
  "Northern",
  "Lowland",
  "Harbour",
  "Outer",
  "Highland",
  "Inner",
  "Coastal",
  "Chartered",
] as const;

function pickUniqueTitle(
  candidates: readonly string[],
  avoidSet: Set<string>,
  rng: Rng,
): string {
  for (const candidate of candidates) {
    if (!isNameDisallowed(candidate, avoidSet)) {
      avoidSet.add(candidate.trim().toLowerCase());
      return candidate;
    }
  }
  const base = candidates[0] ?? "Unnamed Tradition";
  for (const modifier of UNIQUE_MODIFIERS) {
    const qualified = `${modifier} ${base}`;
    if (!isNameDisallowed(qualified, avoidSet)) {
      avoidSet.add(qualified.trim().toLowerCase());
      return qualified;
    }
  }
  const idx = Math.floor(rng() * 89) + 11;
  const fallback = `${base} (${idx})`;
  avoidSet.add(fallback.trim().toLowerCase());
  return fallback;
}

function buildCapabilityProse(
  capabilities: string,
  rigidity: MagicSystemRigidity,
  family: GenreFamily,
): string {
  const scopeNote =
    rigidity === "hard"
      ? "Effects hold crisp spatial and duration boundaries that trained observers can test and budget around."
      : rigidity === "soft"
        ? "Its reach remains intuitive and situational rather than reduced to a fixed spell ledger, answering deep need or crisis better than casual testing."
        : "Everyday applications behave predictably under standard conditions, while high-stakes reaches blur into poorly mapped exceptions.";

  const domainLine =
    family === "cyberpunk" || family === "scifi"
      ? `In practice, specialists rely on it for ${capabilities.toLowerCase()}, treating repeatable effects like technical infrastructure.`
      : `Practitioners turn to the tradition primarily for ${capabilities.toLowerCase()}, shaping daily tactics and settlement craft.`;

  return `${domainLine} ${scopeNote}`;
}

function buildLimitsProse(
  resolved: ResolvedMagicSystem,
  family: GenreFamily,
): { heading: string; body: string } {
  if (!resolved.hasExplicitCosts) {
    return {
      heading: "## Boundaries & Unspoken Restraint",
      body: `This ${resolved.rigidity} tradition keeps formal costs and hard limits intentionally unquantified (${resolved.limitsAndCosts}). Practitioners observe cautionary customs and traditional taboos, because nobody agrees whether overreach stops from exhausted grace, broken trust or quiet refusal from whatever answers the craft.`,
    };
  }
  const prohibitiveRule =
    resolved.rigidity === "hard"
      ? "Hard prohibitions prevent effects outside the tradition's core geometry or domain: matter cannot be conjured from nothing, dead minds cannot be falsified cleanly, and opposing seals cancel predictably."
      : "Even where ordinary usage follows known rules, deeper thresholds exact clear personal or situational friction.";
  const materialNote =
    family === "cyberpunk" || family === "scifi"
      ? `Its operating constraint is ${resolved.limitsAndCosts.toLowerCase()}, forcing teams to budget maintenance cycles and clearance before deployment.`
      : `Its defining friction is ${resolved.limitsAndCosts.toLowerCase()}, making every public working a deliberate commitment.`;
  return {
    heading: "## Limits, Costs & Hard Prohibitions",
    body: `${materialNote} ${prohibitiveRule}`,
  };
}

function buildWorldImpactProse(
  resolved: ResolvedMagicSystem,
  institutionName: string,
  resourceName: string,
): string {
  const baseMap: Record<string, string> = {
    "Institutions, Law & Licensing": `${institutionName} turns access to ${resourceName} into jurisdiction: courts require stamped records before magic is admissible, while unlicensed practice is treated as fraud or sedition.`,
    "Economy, Supply Chains & Labour": `Control over ${resourceName} shapes regional freight, skilled apprenticeships and insurance contracts, allowing ${institutionName} to set the baseline price of protected goods.`,
    "Warfare, Borders & Civic Defence": `Garrisons build architecture and patrol routes around what the craft can and cannot breach, while ${institutionName} rations strategic reserves of ${resourceName} for frontier defences.`,
    "Daily Life, Settlement Design & Custom": `Households, workshops and civic planners adapt directly to this craft's routines, making ${institutionName} and small supplies of ${resourceName} familiar sights in ordinary commerce.`,
    "Belief, Class Stratification & Forbidden Lore": `Uneven access to ${resourceName} and instruction within ${institutionName} hardens social rank, turning rare aptitude or pedigree into inherited privilege and underground resentment.`,
  };
  return (
    baseMap[resolved.worldImpact] ??
    `${institutionName} regulates ordinary access to ${resourceName}, leaving unmistakable marks on trade, architecture and public suspicion.`
  );
}

function buildCountermeasuresProse(
  resolved: ResolvedMagicSystem,
  family: GenreFamily,
): string {
  if (resolved.rigidity === "soft") {
    return family === "cyberpunk" || family === "scifi"
      ? "Sceptical security crews rely on redundant manual overrides, iron-clad witnesses and non-networked hardware, knowing uncertain anomalies fail when forced into rigid scrutiny."
      : "Ordinary folk counter uncertain workings through witnessed hospitality customs, physical distance, plain iron or salt barriers, and stalling tactics that starve dramatic openings.";
  }
  return family === "cyberpunk" || family === "scifi"
    ? "Security teams deploy shielded faraday baffles, deliberate timing jitter, decoy emitters and bonded audit protocols to break practitioner focus or waste prepared charges."
    : "Prepared defenders counter the craft with damped enclosures, interrupted line-of-sight, salt-water or soot wash that spoils marks, and split patrols that break concentration windows.";
}

function buildInstitution(
  resolved: ResolvedMagicSystem,
  core: TraditionCore,
  family: GenreFamily,
  systemTitle: string,
  avoidSet: Set<string>,
  rng: Rng,
): MagicSystemInstitution {
  const tpl = core.institutionTemplates[family];
  const candidates: string[] = [];
  for (const p of tpl.prefix) {
    for (const n of tpl.noun) {
      candidates.push(`${p} ${n}`);
    }
  }
  const title = pickUniqueTitle(candidates, avoidSet, rng);
  return {
    title,
    publicRole: tpl.role,
    internalTension: `Senior stewards inside ${title} want tighter vetting around ${systemTitle}, while younger practitioners accuse leadership of hoarding authority.`,
    secret: `${title} quietly hushed up two recent failures linked to ${systemTitle} so outside magistrates will not revoke its charter.`,
    relationshipLabel:
      resolved.rigidity === "soft" ? "chronicled by" : "regulated by",
    labels: ["faction", "magic-system", resolved.rigidity],
  };
}

function buildResource(
  resolved: ResolvedMagicSystem,
  core: TraditionCore,
  family: GenreFamily,
  systemTitle: string,
  avoidSet: Set<string>,
  rng: Rng,
): MagicSystemResource {
  const tpl = core.resourceTemplates[family];
  const title = pickUniqueTitle(tpl.titles, avoidSet, rng);
  return {
    title,
    entityType: tpl.entityType,
    description: tpl.description,
    scarcityOrAccess: tpl.scarcity,
    gmSecret: `${tpl.secret} (Linked directly to ${systemTitle}.)`,
    relationshipLabel: tpl.entityType === "item" ? "channels" : "preserved in",
    labels: [
      tpl.entityType === "item" ? "magic-resource" : "magic-canon",
      "magic-system",
      resolved.rigidity,
    ],
  };
}

export function generateMagicSystemLocal(
  options: MagicSystemGeneratorOptions = {},
  rng: Rng = defaultRng,
): PublicGeneratorOutput {
  const { resolved, core } = resolveMagicSystem(options, rng);
  const family = classifyMagicGenre(resolved.genre);
  const avoidSet = new Set(
    resolved.avoidNames.map((n) => n.trim().toLowerCase()).filter(Boolean),
  );

  const systemTitle = pickUniqueTitle(
    core.namesByFamily[family],
    avoidSet,
    rng,
  );
  const institution = buildInstitution(
    resolved,
    core,
    family,
    systemTitle,
    avoidSet,
    rng,
  );
  const resource = buildResource(
    resolved,
    core,
    family,
    systemTitle,
    avoidSet,
    rng,
  );

  const mechanism = core.mechanismByFamily[family];
  const capabilityText = buildCapabilityProse(
    resolved.capabilities,
    resolved.rigidity,
    family,
  );
  const limitsSection = buildLimitsProse(resolved, family);
  const worldImpactText = buildWorldImpactProse(
    resolved,
    institution.title,
    resource.title,
  );
  const countermeasuresText = buildCountermeasuresProse(resolved, family);
  const contextLine = resolved.campaignContext
    ? `\n\n### Campaign Integration Note\nGrounded to fit your setting context: ${resolved.campaignContext}`
    : "";

  const content = [
    `## Overview & Sensory Signature\n${mechanism} Witnesses recognise working magic when ${core.visualTell}.${contextLine}`,
    `## Source & Practitioner Access\nAccess flows primarily through **${resolved.source}**. Ordinary folk interact with it through **${institution.title}** and the availability of **${resource.title}** rather than limitless personal talent.`,
    `## What It Can Do (Capabilities)\nPrimary focus: **${resolved.capabilities}**.\n\n${capabilityText}`,
    `${limitsSection.heading}\n${limitsSection.body}`,
    `## Failure & Visible Miscasting\nWhen craft or judgement falters, failure manifests as **${resolved.failureBehaviour.toLowerCase()}** rather than neat neutrality, leaving witnesses clear proof that something went wrong.`,
    `## Learning & Progression\nAdvancement follows **${resolved.learningProgression.toLowerCase()}**, rewarding patience, local patronage or survival over quick shortcuts.`,
    `## World Impact (${resolved.worldImpact})\n${worldImpactText}\n\n- **Controlling / Stewards Institution:** **${institution.title}**\n- **Key Resource / Canon:** **${resource.title}**`,
    `## Countermeasures & Ordinary Defences\n${countermeasuresText}`,
  ].join("\n\n");

  const authorGuidance =
    resolved.rigidity === "soft"
      ? "Judge borderline attempts by narrative weight, thematic truth and mysterious cost rather than strict rulebooks; protect uncertainty so magic stays wondrous and perilous."
      : resolved.rigidity === "hard"
        ? "Honour explicit constraints consistently so creative players can solve problems, exploit literal rules and engineer genuine countermeasures."
        : "Keep daily low-stakes techniques dependable as established, while treating deeper edge cases as unpredictable discoveries tied to factions and setting mysteries.";

  const lore = [
    `### At a Glance\n- **Genre / Setting:** ${resolved.genre}\n- **System Design:** ${resolved.designApproach}\n- **Tone:** ${resolved.tone}\n- **Source / Access:** ${resolved.source}\n- **Primary Capabilities:** ${resolved.capabilities}\n- **Limits & Costs:** ${resolved.limitsAndCosts}\n- **Failure Behaviour:** ${resolved.failureBehaviour}\n- **Learning & Progression:** ${resolved.learningProgression}\n- **World Impact:** ${resolved.worldImpact}`,
    `### Author Intent & Adjudication Guide\n${authorGuidance}`,
    `### Hidden Truths, Loopholes & Escalation\n- **Institution Secret (${institution.title}):** ${institution.secret}\n- **Resource / Canon Vulnerability (${resource.title}):** ${resource.gmSecret}`,
    `### Connected Entities\n- **${institution.title}** (Faction, ${institution.relationshipLabel}): ${institution.publicRole}\n- **${resource.title}** (${resource.entityType === "item" ? "Item" : "Note"}, ${resource.relationshipLabel}): ${resource.description}`,
    `### Adventure Hooks\n1. An audit inside **${institution.title}** reveals a shortage or alteration in **${resource.title}** just as an urgent protection contract falls due.\n2. Someone outside **${institution.title}** claims to have found an undocumented loophole in **${systemTitle}**, drawing both reformers and enforcers.\n3. A public failure marked by **${resolved.failureBehaviour.toLowerCase()}** hits a neutral district, forcing the party to decide whether to contain the fallout or expose who caused it.`,
  ].join("\n\n");

  const summary = `${systemTitle} is a ${resolved.rigidity} ${resolved.genre} magic system shaped by ${resolved.source.toLowerCase()} and anchored by ${institution.title}.`;
  const labels = [
    "magic-system",
    resolved.rigidity,
    resolved.genre
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, ""),
  ].filter(Boolean);

  const magicSystem: MagicSystemDocument = {
    title: systemTitle,
    summary,
    genre: resolved.genre,
    rigidity: resolved.rigidity,
    designApproach: resolved.designApproach,
    tone: resolved.tone,
    source: resolved.source,
    capabilities: resolved.capabilities,
    limitsAndCosts: resolved.limitsAndCosts,
    hasExplicitCosts: resolved.hasExplicitCosts,
    failureBehaviour: resolved.failureBehaviour,
    learningProgression: resolved.learningProgression,
    worldImpact: resolved.worldImpact,
    content,
    lore,
    labels,
    institution,
    resource,
  };

  return {
    type: "note",
    kind: "magic-system",
    title: systemTitle,
    summary,
    content,
    lore,
    labels,
    status: "active",
    magicSystem,
  };
}

export function extractMagicSystemNames(output: {
  title?: string;
  magicSystem?: MagicSystemDocument;
}): string[] {
  const names = [
    output.title,
    output.magicSystem?.institution?.title,
    output.magicSystem?.resource?.title,
  ];
  return [
    ...new Set(
      names.filter(
        (n): n is string => typeof n === "string" && n.trim().length > 0,
      ),
    ),
  ];
}
