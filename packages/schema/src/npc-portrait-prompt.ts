import {
  NPC_COLLECTION_SUMMARY_MAX_CHARS,
  NPC_PORTRAIT_PROMPT_MAX_CHARS,
  NPC_PORTRAIT_PROMPT_MIN_CHARS,
  NPC_PREVIOUS_IDENTITY_SUMMARY_MAX_CHARS,
  type AdminNpcVisualIdentity,
} from "./admin-artwork";
import {
  PORTRAIT_ANCESTRY_TOKENS,
  collectIdentityTokens,
  genreStyleBucket,
  isMedievalFantasyGenre,
  type BuildNpcSubjectTextOptions,
  type NpcIdentityCandidateData,
  type NpcIdentityLlmMessage,
  type PortraitPromptClauses,
  type PortraitProposalLike,
} from "./npc-portrait-identity-types";
import type { ProposalIdentityContextData } from "./proposal-identity-context";

function capitalize(value: string): string {
  return value.length > 0
    ? `${value.charAt(0).toUpperCase()}${value.slice(1)}`
    : value;
}

function formatIdentityLabel(cue: string): string {
  return cue
    .split("-")
    .filter(Boolean)
    .map((part) => capitalize(part))
    .join(" ");
}

function joinWithAnd(labels: readonly string[]): string {
  if (labels.length <= 1) return labels[0] ?? "";
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")}, and ${labels[labels.length - 1]}`;
}

interface RequestedIdentitySlices {
  readonly nationalityLabels: readonly string[];
  readonly heritageLabels: readonly string[];
  readonly appearancePhrases: readonly string[];
}

function isExplicitRequestedFacet(facet: {
  readonly requirement: string;
  readonly status: string;
}): boolean {
  return facet.requirement === "requested" && facet.status === "explicit";
}

function extractHairPhrase(
  facets: ProposalIdentityContextData["facets"],
): string | null {
  const { hairColour, hairTexture } = facets;
  const texture = isExplicitRequestedFacet(hairTexture)
    ? hairTexture.value
    : null;
  if (texture === "bald") return "bald head";

  const colours = isExplicitRequestedFacet(hairColour)
    ? joinWithAnd(hairColour.values.map((v) => v.replaceAll("-", " ")))
    : "";
  const parts = [colours, texture ? texture.replaceAll("-", " ") : ""].filter(
    Boolean,
  );
  return parts.length > 0 ? `${parts.join(" ")} hair` : null;
}

function extractAppearancePhrases(
  facets: ProposalIdentityContextData["facets"],
): readonly string[] {
  const phrases: string[] = [];
  if (isExplicitRequestedFacet(facets.complexion) && facets.complexion.value) {
    phrases.push(`${facets.complexion.value.replaceAll("-", " ")} complexion`);
  }
  const hair = extractHairPhrase(facets);
  if (hair) phrases.push(hair);
  return phrases;
}

function extractRequestedIdentitySlices(
  context: ProposalIdentityContextData | undefined,
): RequestedIdentitySlices {
  if (!context) {
    return {
      nationalityLabels: [],
      heritageLabels: [],
      appearancePhrases: [],
    };
  }
  const { nationality, culturalHeritage } = context.facets;
  const nationalityLabels = isExplicitRequestedFacet(nationality)
    ? nationality.values.map(formatIdentityLabel)
    : [];
  const nationalitySet = new Set(
    nationalityLabels.map((label) => label.toLowerCase()),
  );
  const heritageLabels = isExplicitRequestedFacet(culturalHeritage)
    ? culturalHeritage.values
        .map(formatIdentityLabel)
        .filter((label) => !nationalitySet.has(label.toLowerCase()))
    : [];
  return {
    nationalityLabels,
    heritageLabels,
    appearancePhrases: extractAppearancePhrases(context.facets),
  };
}

function trimAtBoundary(value: string, max: number): string {
  const collapsed = value.replace(/\s+/g, " ").trim();
  if (collapsed.length <= max) return collapsed;
  const slice = collapsed.slice(0, max);
  const commaIdx = slice.lastIndexOf(",");
  const spaceIdx = slice.lastIndexOf(" ");
  const cut =
    commaIdx >= Math.floor(max * 0.55)
      ? commaIdx
      : spaceIdx >= Math.floor(max * 0.55)
        ? spaceIdx
        : max;
  return slice
    .slice(0, cut)
    .replace(/[,;\s]+$/, "")
    .trim();
}

/** Builds a compact labeled facial/hair/skin/gear summary within 400 chars so "New identity" avoids repeating the same person. */
export function summarizeNpcVisualIdentity(
  identity: AdminNpcVisualIdentity,
): string {
  const parts = [
    `age: ${trimAtBoundary(identity.apparentAge, 40)}`,
    `face: ${trimAtBoundary(identity.faceMorphology, 90)}`,
    `hair: ${trimAtBoundary(identity.hairAndGrooming, 82)}`,
    `skin: ${trimAtBoundary(identity.complexionAndMarks, 82)}`,
    `gear: ${trimAtBoundary(identity.attireAndAccessories, 65)}`,
  ];
  const joined = parts.join("; ");
  return joined.length <= NPC_PREVIOUS_IDENTITY_SUMMARY_MAX_CHARS
    ? joined
    : trimAtBoundary(joined, NPC_PREVIOUS_IDENTITY_SUMMARY_MAX_CHARS);
}

function buildIdentityContextMessageLines(
  context: ProposalIdentityContextData,
): string[] {
  const { facets, variantMode, representativeAppearanceHints } = context;
  const requested: string[] = [];
  const creative: string[] = [];

  const recordFacet = (
    name: string,
    requirement: string,
    status: string,
    values: readonly string[],
  ) => {
    if (requirement === "requested" && status === "explicit" && values.length) {
      requested.push(`${name}=${values.join(", ")}`);
    } else {
      creative.push(`${name} (${status})`);
    }
  };

  recordFacet(
    "nationality",
    facets.nationality.requirement,
    facets.nationality.status,
    facets.nationality.values,
  );
  recordFacet(
    "culturalHeritage",
    facets.culturalHeritage.requirement,
    facets.culturalHeritage.status,
    facets.culturalHeritage.values,
  );
  recordFacet(
    "complexion",
    facets.complexion.requirement,
    facets.complexion.status,
    facets.complexion.value ? [facets.complexion.value] : [],
  );
  recordFacet(
    "hairColour",
    facets.hairColour.requirement,
    facets.hairColour.status,
    facets.hairColour.values,
  );
  recordFacet(
    "hairTexture",
    facets.hairTexture.requirement,
    facets.hairTexture.status,
    facets.hairTexture.value ? [facets.hairTexture.value] : [],
  );

  const lines = [
    `Requested identity context (preserve without stereotyping): ${requested.length ? requested.join("; ") : "none"}`,
    `Creative-choice appearance dimensions (unspecified/unresolved): ${creative.length ? creative.join("; ") : "none"}`,
  ];
  if (
    variantMode === "representative-diversity" &&
    representativeAppearanceHints?.length
  ) {
    lines.push(
      `Optional non-mandatory inspiration hints (variety only, never claims nationality/heritage): ${representativeAppearanceHints.map((hint) => `${hint.facet}=${hint.value}`).join(", ")}`,
    );
  }
  return lines;
}

function formatCompositionLines(candidate: NpcIdentityCandidateData): string[] {
  const c = candidate.composition;
  const clauses = candidate.clauses;
  const line = (
    axis: string,
    raw: string,
    clause: string | null | undefined,
    fallbackNote?: string,
  ) => {
    const text =
      clause?.trim() || (fallbackNote ? `${raw} (${fallbackNote})` : raw);
    return `  - ${axis}: ${text}`;
  };

  return [
    "Locked composition & framing (honour every axis without contradicting or duplicating them):",
    line("age", c.age, clauses?.age),
    line(
      "genderPresentation",
      c.genderPresentation,
      clauses?.genderPresentation,
    ),
    line("physique", c.physique, clauses?.physique),
    line("expression", c.expression, clauses?.expression),
    line("pose", c.pose, clauses?.pose),
    line("framing", c.framing, clauses?.framing),
    line("cameraAngle", c.cameraAngle, clauses?.cameraAngle),
    line(
      "lightingMood",
      c.lightingMood,
      clauses?.lightingMood,
      "explicit source lighting; honour it cleanly",
    ),
  ];
}

const ELF_GUIDANCE =
  "elf: elegantly pointed ears of moderate length that sweep back close to the head, visible but in natural proportion (not oversized, not jutting out sideways, not buried under loose hair), high sculpted cheekbones, narrow tapering chin, fine straight brows, and slightly tilted/upswept almond-shaped luminous eyes (pale amber, slate-grey, sea-green, or silver-blue); even when aged or elderly, elves read as centuries-old, serene, and ageless with smooth, unweathered skin—communicating age through a knowing gaze, poised bearing, and silver-white hair rather than human wrinkles, deep nasolabial folds, or sun-weathered skin; straight, sleek, glossy, lustrous, or intricately woven/braided hair (even when silver or white) rather than loose/frizzy curls unless another hair texture is explicitly requested; and in medieval fantasy settings, deliberate, fine-woven, botanical or geometric medieval fantasy attire (fine-woven wool, muted silk, embroidered velvet, slender silver or brass leaf-motif clasps, sleeker high-collared lines) rather than coarse homespun peasant wool/linen";
const HALF_ELF_GUIDANCE =
  "half-elf: subtly/moderately tapered ears and refined angular features blending human warmth with elven poise";
const ORC_GUIDANCE =
  "orc/half-orc: lower tusks — clearly protruding ivory lower tusks curving over the lower lip, heavier and thicker on full orc, sturdy and unmistakable on half-orc — heavy-boned non-elven facial anatomy with thick overhanging brow ridge, broad flattened/rugged nasal bridge, wide jutting square jaw/mandible, thick muscular neck/traps, matte ash-grey/slate-green/sage-green skin, and broad ruggedly flared/tapered ears, never delicate human/elven cheekbones or tiny barely visible teeth";
const SMALL_FOLK_GUIDANCE =
  "dwarf/halfling/gnome: unmistakable stature, proportions, and brow/ear cues";
const UNDEAD_LINEAGE_GUIDANCE =
  "vampire/dhampir/revenant/thin-blood/ghoul: restrained predatory stillness grounded in genre (historical gothic or contemporary urban noir) — subtle sharp canines if expression parts the lips, quiet hollow-cheeked or cold nocturnal gaze, and muted blood-crimson accents without campy Halloween costume clichés, always preserving any explicitly requested skin tone or complexion faithfully rather than washing darker skin tones pale";

const ANCESTRY_VISUAL_GUIDANCE: Readonly<Record<string, string>> = {
  aasimar:
    "aasimar: luminous pale-gold/silver eyes or pupilless glowing opalescent eyes, subtle pale-gold or pearlescent skin sheen and/or silver-gold hair streaks, fine glowing geometric celestial markings along temples or collarbone, and a faint floating halo ring or soft radiant light motes behind the head/shoulders",
  elf: ELF_GUIDANCE,
  "half-elf": HALF_ELF_GUIDANCE,
  tiefling: "tiefling: horns, solid/glowing eyes, and tail when in frame",
  orc: ORC_GUIDANCE,
  "half-orc": ORC_GUIDANCE,
  goliath:
    "goliath: towering build, stone-toned skin — ash-grey, granite, or pale slate-blue mottled complexion with bold symmetrical dark-charcoal or chalk-white natural geometric skin bands/swirls — naturally bald or shaved scalp or minimal topknot with subtle bony pebble-like lithoderm ridges along brow, temples, or shoulders, broad human-proportioned jaw with even unprotruding teeth (never protruding fangs or lower teeth), and massive 7-8 ft half-giant neck/shoulder scale against nearby props/architecture",
  dwarf: SMALL_FOLK_GUIDANCE,
  halfling: SMALL_FOLK_GUIDANCE,
  gnome: SMALL_FOLK_GUIDANCE,
  dragonborn: "dragonborn: draconic snout/crest, scales, and reptilian eyes",
  goblin: "goblin: pointed ears, sharp features, and compact build",
  vampire: UNDEAD_LINEAGE_GUIDANCE,
  dhampir: UNDEAD_LINEAGE_GUIDANCE,
  revenant: UNDEAD_LINEAGE_GUIDANCE,
  "thin-blood": UNDEAD_LINEAGE_GUIDANCE,
  ghoul: UNDEAD_LINEAGE_GUIDANCE,
};

function resolveRequestedAncestryGuidance(
  candidate: NpcIdentityCandidateData,
): readonly string[] {
  const seen = new Set<string>();
  for (const token of collectIdentityTokens(candidate)) {
    const guidance = ANCESTRY_VISUAL_GUIDANCE[token];
    if (guidance) seen.add(guidance);
  }
  return [...seen];
}

const DIVINE_ROLE_CUES = new Set([
  "cleric",
  "priest",
  "priestess",
  "paladin",
  "cultist",
]);

const ARCANE_ROLE_CUES = new Set([
  "wizard",
  "mage",
  "archmage",
  "sorcerer",
  "sorceress",
  "warlock",
]);

const DIVINE_DOMAIN_GUIDANCE: Readonly<Record<string, string>> = {
  sun: "sun: white-and-gold solar-ray vestments, sunburst bronze or gold medallion, radiant brazier or lantern, warm golden rim lighting",
  death:
    "death: black-and-ash funerary vestments with bone or hourglass motifs, swinging brass or bone censer, pale mortuary candlelight",
  life: "life: ivory-and-sage sanctuary vestments with chalice or evergreen embroidery, herb-bound healer satchel or blessed vial, soft warm sanctuary light",
  nature:
    "nature: moss-green and russet woven stole with antler, oak-leaf, or thorn motifs, gnarled staff or carved wooden totem, dappled woodland light",
  tyranny:
    "tyranny: austere crimson-and-obsidian high-collared vestments with chain or iron-gauntlet motifs, iron crown or heavy signet rod, stark dramatic chiaroscuro lighting",
  war: "war: martial surcoat or weathered tabard over mail or brigandine with crossed-blade or shield iconography, blessed warhammer or scarred pommel, ember-lit forge or battle-torch glow",
  tempest:
    "tempest: storm-slate and sea-teal layered vestments with wave or lightning embroidery, copper-ringed storm staff or brass compass, cool slate-blue stormlight",
  trickery:
    "trickery: reversible plum-and-charcoal hooded vestments with twin-mask or fox-key motifs, concealed silver charm or loaded bone dice, oblique split shadow lighting",
};

const ARCANE_SCHOOL_GUIDANCE: Readonly<Record<string, string>> = {
  necromancy:
    "necromancy: charcoal-and-violet layered scholar vestments with bone-clasp or skull-moth filigree, bone-bound tome or phylactery flask, cold pale-green or candlelit glow",
  evocation:
    "evocation: scorched crimson-and-brass battle-mage coat or mantle with flare-sigil trim, ember-crowned staff or rune-etched wand, warm fiery spark-lit illumination",
  divination:
    "divination: indigo-and-silver star-charted robes with third-eye or celestial-wheel embroidery, brass astral astrolabe or scrying mirror, cool starlit or moonlit sheen",
  illusion:
    "illusion: iridescent plum-and-teal layered silks with prism or mirrored-mask clasps, crystal prism lens or shimmering smoke phial, soft refractive dual-tone lighting",
  abjuration:
    "abjuration: structured cobalt-and-steel warded robes with interlocking shield-glyph piping, silver sigil-warded bracers or protective talisman, steady cool protective rim glow",
  conjuration:
    "conjuration: saffron-and-slate expedition robes with summoning-circle and compass motifs, chalk-dusted pouch or brass summoning bell, crisp arcane portal-edge glow",
  transmutation:
    "transmutation: stained leather-and-ochre alchemist vestments with crucible and mercury-spiral clasps, brass calipers or reagent phials, warm furnace-amber side light",
  enchantment:
    "enchantment: velvet burgundy-and-gilt courtly vestments with serpent-vine or silver-bell embroidery, filigree tuning fork or perfumed charm-censer, soft rose-amber candlelit warmth",
};

function collectMatchingGuidanceKeys(
  tokens: readonly string[],
  guidanceMap: Readonly<Record<string, string>>,
  suffixPattern: RegExp,
): string[] {
  const keys = new Set<string>();
  for (const token of tokens) {
    const normalized = token.replace(suffixPattern, "");
    if (Object.hasOwn(guidanceMap, normalized)) keys.add(normalized);
  }
  return [...keys];
}

function formatTraditionGuidanceSection(
  label: string,
  description: string,
  hasRole: boolean,
  matchedKeys: readonly string[],
  guidanceMap: Readonly<Record<string, string>>,
): string | null {
  if (!hasRole && matchedKeys.length === 0) return null;
  const keys = matchedKeys.length > 0 ? matchedKeys : Object.keys(guidanceMap);
  const details = keys.map((key) => guidanceMap[key]).join("; ");
  return `${label} (avoid plain, unadorned robes — ${description}: ${details}).`;
}

function resolveDomainAndSchoolGuidance(
  candidate: NpcIdentityCandidateData,
): readonly string[] {
  const tokens = [...candidate.requiredPrimary, ...candidate.optionalCues]
    .map((token) => token.trim().toLowerCase().replace(/\s+/g, "-"))
    .filter(Boolean);

  const hasDivineRole = tokens.some((token) => DIVINE_ROLE_CUES.has(token));
  const hasArcaneRole = tokens.some((token) => ARCANE_ROLE_CUES.has(token));
  const domains = collectMatchingGuidanceKeys(
    tokens,
    DIVINE_DOMAIN_GUIDANCE,
    /-domain$/,
  );
  const schools = collectMatchingGuidanceKeys(
    tokens,
    ARCANE_SCHOOL_GUIDANCE,
    /-(?:school|magic)$/,
  );

  return [
    formatTraditionGuidanceSection(
      "Divine domain visual language",
      "express the deity's portfolio through unmistakable vestments, holy motifs, props, and lighting",
      hasDivineRole,
      domains,
      DIVINE_DOMAIN_GUIDANCE,
    ),
    formatTraditionGuidanceSection(
      "Arcane school visual language",
      "express the magical tradition through unmistakable vestments, arcane motifs, focus props, and lighting",
      hasArcaneRole,
      schools,
      ARCANE_SCHOOL_GUIDANCE,
    ),
  ].filter((section): section is string => section !== null);
}

const MEDIEVAL_FANTASY_ERA_RULE =
  "Medieval-fantasy era discipline (ALL roles): " +
  "Garments & fastenings must be pre-industrial medieval attire (tunics, laced doublets, tabards, surcoats, cloaks, belted wool/linen/velvet robes or gowns with wide sleeves, leather girdle/belt pouches, buckles, frog closures, or brass clasps) — never 18th/19th-century Victorian/Regency or modern tailoring (waistcoat, frock coat, tailcoat, top hat, cravat, bow tie, necktie, breast pocket, pince-nez, monocle, pocket watch, suit jacket, zipper). " +
  "Scholarly & everyday props must fit the era (goose-feather quills, inkhorns/inkpots, parchment, wax seals, tallow candles, wire-rimmed or rivet spectacles) — never pen, fountain pen, or ballpoint. " +
  "Armour & weaponry must use medieval arms and armour (gambeson, brigandine, boiled leather, chainmail, riveted plate, heater/kite/buckler shields, swords, axes, warhammers, polearms, spears, bows, crossbows, daggers) — never firearms or modern tactical gear (flintlock, musket, pistol, revolver, rifle, shotgun, holster, bandolier of cartridges).";

/** Constructs bounded system + user messages for worker-side LLM visual identity + prompt authoring. */
export function buildNpcVisualIdentityMessages(
  candidate: NpcIdentityCandidateData,
  previousSummary?: string,
): NpcIdentityLlmMessage[] {
  const paletteLabel = `cohesive ${candidate.genre.replaceAll("-", " ")} palette`;
  const effectivePrevious =
    candidate.previousSummary?.trim() || previousSummary?.trim() || "";
  const collectionSummary = candidate.collectionSummary?.trim() || "";
  const ancestryGuidance = resolveRequestedAncestryGuidance(candidate);
  const hasNonHumanGuidance = ancestryGuidance.length > 0;
  const domainAndSchoolGuidance = resolveDomainAndSchoolGuidance(candidate);

  const lines = [
    `Genre & style bucket: ${candidate.genre} (${genreStyleBucket(candidate.genre)}; ${paletteLabel})`,
    `Archetype: ${candidate.archetype}`,
    `Required demographic cues: ${candidate.requiredDemographic.filter(Boolean).join(", ") || "none"}`,
    `Required ancestry & role cues: ${candidate.requiredPrimary.filter(Boolean).join(", ") || "none"}`,
    `Optional character, gear & setting cues (weave naturally in prose; never echo raw token lists): ${candidate.optionalCues.filter(Boolean).join(", ") || "none"}`,
    ...(candidate.identityContext
      ? buildIdentityContextMessageLines(candidate.identityContext)
      : []),
    ...formatCompositionLines(candidate),
    `Portrait format & negative constraints: Start with "Painterly tabletop RPG character illustration, vertical 3:4 portrait:" and end with "${paletteLabel}. No text, watermarks, borders or UI."`,
  ];

  if (candidate.preservedIdentity) {
    lines.push(
      `Preserved character identity (keep age, presentation, physique, face, hair, complexion, species traits, and attire consistent; adapt ONLY pose, expression, framing, camera angle, and lighting to the new locked composition): ${JSON.stringify(candidate.preservedIdentity)}`,
    );
  } else {
    if (effectivePrevious) {
      lines.push(
        `Previous identity to avoid repeating: ${effectivePrevious.slice(0, NPC_PREVIOUS_IDENTITY_SUMMARY_MAX_CHARS)}`,
      );
    }
    if (collectionSummary) {
      lines.push(
        `Collection context (avoid overrepresented optional motifs while preserving all required cues): ${collectionSummary.slice(0, NPC_COLLECTION_SUMMARY_MAX_CHARS)}`,
      );
    }
  }

  lines.push(
    "Respond with a single JSON object matching the { prompt, identity } schema.",
  );

  const systemParts = [
    "You design distinctive visual identities and complete, ready-to-render portrait prompts for tabletop RPG characters so characters never share the same face.",
    `Return ONLY valid JSON with two keys: "prompt" (a single cohesive image-generation prompt, ${NPC_PORTRAIT_PROMPT_MIN_CHARS}-${NPC_PORTRAIT_PROMPT_MAX_CHARS} chars) and "identity" (compact provenance metadata under 1,400 bytes: apparentAge, physique, presentation, faceMorphology, hairAndGrooming, complexionAndMarks, attireAndAccessories, and concise speciesTraits under 220 chars or null for humans).`,
    'Author "prompt" as fluid, concrete visual prose starting with "Painterly tabletop RPG character illustration, vertical 3:4 portrait:" and ending with the genre palette and "No text, watermarks, borders or UI." Mention each required demographic, ancestry, role, expression, pose, framing, camera angle, and lighting detail once (keeping every required ancestry and role word explicitly by name) without duplicating clauses or leaking raw internal slugs or unpunctuated token lists (turn cues like cord, knot, cutlass into natural phrases).',
    "Match all locked age, gender presentation, physique, ancestry, feature cues, and genre era strictly. When only broad adult is locked, vary adult ages broadly across twenties, thirties, forties, and fifties+.",
    "Role-first visual hierarchy: attire, gear, and bearing must read unmistakably as the primary role first (for example, a fighter reads unmistakably as a combatant in martial attire and gear); treat optional feature and setting cues as secondary accents rather than letting them override the primary role.",
    hasNonHumanGuidance
      ? "Ordinary, unmarked skin and understated appearances are valid and welcome for non-marked characters without suppressing innate requested ancestry features; for complexionAndMarks, non-marked characters typically have ordinary unmarked skin, and optional distinguishing marks, jewellery, religious symbols, and ornate hair styling must not be added as defaults unless requested."
      : "Ordinary, unmarked skin and understated appearances are valid and welcome; for complexionAndMarks, characters typically have ordinary unmarked skin, and optional distinguishing marks, jewellery, religious symbols, and ornate hair styling must not be added as defaults unless requested.",
    "Crop and lighting coherence: describe only anatomy, clothing, and gear visible or plausible in the locked framing (in tight close-up or chest-up crops, omit out-of-frame legs, feet, boots, tails, and waist pouches; never depict bare or furred feet together with boots unless barefoot is requested; keep one coherent primary light source unless requested).",
    "Preserve any requested nationality, cultural heritage, fantasy ancestry, and explicit requested appearance traits faithfully. Never stereotype or assume skin tone, facial structure, hair texture, attire, or personality from nationality or cultural heritage alone; treat unspecified, optional, ambiguous, contradictory, or historical-unknown dimensions as open creative choices, and never override explicit requested appearance traits.",
    ...(hasNonHumanGuidance
      ? [
          `Give the requested ancestry unmistakable visual presence across 2-3 clear visual signals (face, markings/anatomy, silhouette, or lighting) in both "prompt" and identity.speciesTraits rather than a single subtle detail drowned out by role or setting grit, while keeping the character grounded in their role (${ancestryGuidance.join("; ")}).`,
        ]
      : []),
    ...domainAndSchoolGuidance,
    ...(isMedievalFantasyGenre(candidate.genre)
      ? [MEDIEVAL_FANTASY_ERA_RULE]
      : []),
    "Never use generic filler ('generic', 'typical', 'average', 'unspecified', 'ordinary looking') or put art/camera boilerplate inside identity fields.",
  ];

  return [
    {
      role: "system",
      content: systemParts.join(" "),
    },
    {
      role: "user",
      content: lines.join("\n"),
    },
  ];
}

/** Builds the canonical NPC subject phrase from proposal facets without duplicating demographic tokens. */
export function buildNpcSubjectText(
  proposal: Pick<
    PortraitProposalLike,
    | "requiredDemographic"
    | "requiredPrimary"
    | "optionalCues"
    | "identityContext"
  >,
  options: BuildNpcSubjectTextOptions = {},
): string {
  const words = (values: readonly string[]) =>
    values.map((value) => value.replaceAll("-", " "));
  const slices = extractRequestedIdentitySlices(proposal.identityContext);
  const demographic = words(proposal.requiredDemographic);
  const ancestry = words(
    proposal.requiredPrimary.filter((cue) => PORTRAIT_ANCESTRY_TOKENS.has(cue)),
  );
  const roles = words(
    proposal.requiredPrimary.filter(
      (cue) => !PORTRAIT_ANCESTRY_TOKENS.has(cue),
    ),
  );

  const nationalityPhrase = slices.nationalityLabels.length
    ? [joinWithAnd(slices.nationalityLabels)]
    : [];
  const heritagePrefixPhrase =
    !nationalityPhrase.length && slices.heritageLabels.length
      ? [`${joinWithAnd(slices.heritageLabels)} heritage`]
      : [];
  const heritageContextPhrase =
    nationalityPhrase.length && slices.heritageLabels.length
      ? [`${joinWithAnd(slices.heritageLabels)} heritage`]
      : [];

  const required = [
    ...new Set([
      ...demographic,
      ...ancestry,
      ...nationalityPhrase,
      ...heritagePrefixPhrase,
      ...roles,
    ]),
  ];
  const appearanceContext =
    options.includeExplicitAppearance === false ? [] : slices.appearancePhrases;
  const context = [
    ...heritageContextPhrase,
    ...appearanceContext,
    ...words(proposal.optionalCues),
  ];
  if (!required.length) return context.join(", ");
  return context.length
    ? `${required.join(" ")}, ${context.join(", ")}`
    : required.join(" ");
}

/** Joins non-empty portrait clauses with house lighting, genre palette, and negative constraints. */
export function assemblePortraitPromptText(
  genre: string,
  lightingMood: string | null | undefined,
  detailParts: readonly (string | null | undefined)[],
): string {
  const details = detailParts.filter((part): part is string =>
    Boolean(part && part.trim()),
  );
  const lightingClause = lightingMood
    ? capitalize(lightingMood)
    : "Consistent scene lighting";
  const palette = `cohesive ${genre.replaceAll("-", " ")} palette`;
  return `Painterly tabletop RPG character illustration, vertical 3:4 portrait: ${details.join(", ")}. ${lightingClause}, ${palette}. No text, watermarks, borders or UI.`;
}

export function preserveRequestedContextInSubject(
  proposal: Pick<PortraitProposalLike, "identityContext">,
  subject: string,
): string {
  const slices = extractRequestedIdentitySlices(proposal.identityContext);
  const lower = subject.toLowerCase();
  const missingNationalities = slices.nationalityLabels.filter(
    (label) => !lower.includes(label.toLowerCase()),
  );
  const missingHeritages = slices.heritageLabels.filter(
    (label) => !lower.includes(label.toLowerCase()),
  );
  let next = subject;
  if (missingNationalities.length > 0) {
    next = `${joinWithAnd(missingNationalities)} ${next}`;
  }
  if (missingHeritages.length > 0) {
    next = `${next}, ${joinWithAnd(missingHeritages)} heritage`;
  }
  return next;
}

/** Assembles a portrait prompt from a proposal, subject phrase, validated visual identity, and composition clauses. */
export function assemblePortraitFromClauses(
  proposal: Pick<
    PortraitProposalLike,
    "genre" | "archetype" | "identityContext"
  >,
  subjectText: string,
  identity: AdminNpcVisualIdentity,
  clauses?: PortraitPromptClauses | null,
): string {
  const baseSubject =
    subjectText.trim() ||
    proposal.archetype.replaceAll("+", " ").replaceAll("-", " ") ||
    "character";
  const subject = preserveRequestedContextInSubject(proposal, baseSubject);

  return assemblePortraitPromptText(proposal.genre, clauses?.lightingMood, [
    subject,
    identity.apparentAge,
    identity.presentation,
    identity.physique,
    identity.speciesTraits,
    identity.faceMorphology,
    identity.hairAndGrooming,
    identity.complexionAndMarks,
    identity.attireAndAccessories,
    clauses?.expression,
    clauses?.pose,
    clauses?.framing,
    clauses?.cameraAngle,
  ]);
}
