import type { AdminNpcVisualIdentity } from "./admin-artwork";
import {
  PORTRAIT_ANCESTRY_TOKENS,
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

  const colours =
    isExplicitRequestedFacet(hairColour) && hairColour.values.length > 0
      ? joinWithAnd(hairColour.values.map((v) => v.replaceAll("-", " ")))
      : "";
  const formattedTexture = texture ? texture.replaceAll("-", " ") : "";
  if (colours && formattedTexture) return `${colours} ${formattedTexture} hair`;
  if (colours) return `${colours} hair`;
  if (formattedTexture) return `${formattedTexture} hair`;
  return null;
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

/** Builds a short non-identifying facial/hair summary so "New identity" avoids repeating the same person. */
export function summarizeNpcVisualIdentity(
  identity: AdminNpcVisualIdentity,
): string {
  return [
    identity.faceMorphology,
    identity.hairAndGrooming,
    identity.complexionAndMarks,
  ]
    .join("; ")
    .slice(0, 200)
    .trim();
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

/** Constructs bounded system + user messages for worker-side LLM visual identity generation. */
export function buildNpcVisualIdentityMessages(
  candidate: NpcIdentityCandidateData,
  previousSummary?: string,
): NpcIdentityLlmMessage[] {
  const cues = [
    ...candidate.requiredDemographic,
    ...candidate.requiredPrimary,
    ...candidate.optionalCues,
  ]
    .filter(Boolean)
    .join(", ");

  const lines = [
    `Genre: ${candidate.genre}`,
    `Archetype: ${candidate.archetype}`,
    `Required & optional cues: ${cues || "none"}`,
    `Locked composition axes: age=${candidate.composition.age}, physique=${candidate.composition.physique}, genderPresentation=${candidate.composition.genderPresentation}, expression=${candidate.composition.expression}, pose=${candidate.composition.pose}, framing=${candidate.composition.framing}, cameraAngle=${candidate.composition.cameraAngle}, lightingMood=${candidate.composition.lightingMood}`,
    ...(candidate.identityContext
      ? buildIdentityContextMessageLines(candidate.identityContext)
      : []),
  ];
  if (previousSummary?.trim()) {
    lines.push(
      `Previous identity to avoid repeating: ${previousSummary.trim().slice(0, 200)}`,
    );
  }
  lines.push(
    "Respond with a single JSON object matching the visual identity schema.",
  );

  return [
    {
      role: "system",
      content: [
        "You design distinctive visual identities for tabletop RPG character portraits so characters never share the same face.",
        "Return ONLY valid JSON matching the schema: apparentAge, physique, presentation, faceMorphology, hairAndGrooming, complexionAndMarks, attireAndAccessories, and optional speciesTraits (omit or null for humans).",
        "Give concrete, grounded facial structure, hair, skin/marks, and role-appropriate attire details. Match all locked age, gender presentation, physique, ancestry, feature cues, and genre era strictly.",
        "Preserve any requested nationality, cultural heritage, fantasy ancestry, and explicit requested appearance traits faithfully. Never stereotype or assume skin tone, facial structure, hair texture, attire, or personality from nationality or cultural heritage alone; treat unspecified, optional, ambiguous, contradictory, or historical-unknown dimensions as open creative choices for a coherent individual, and never override explicit requested appearance traits.",
        "Never use generic filler ('generic', 'typical', 'average', 'unspecified') or art/camera boilerplate ('painterly', '3:4', 'no text', 'watermark'). Keep the whole JSON concise (under 1,200 bytes).",
      ].join(" "),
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
