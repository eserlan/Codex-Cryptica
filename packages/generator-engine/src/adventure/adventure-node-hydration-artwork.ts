/**
 * Player-Safe Visual Cue Filtering (3-10 bounded) & R2 Artwork / Silhouette
 * Resolution for Adventure Canvas Node Hydration (#6026).
 */

import {
  sanitizePublicGeneratorCues,
  selectIllustration,
  type ArtworkAliases,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import { resolveEntitySilhouette } from "@codex/adventure-artwork-engine/silhouettes";
import type {
  AdventureHydrationKind,
  AdventureNode,
  AdventureNodeType,
} from "./adventure-graph-types";
import {
  assertPlayerContentLeakFree,
  findPlayerContentLeaks,
  resolveEffectiveSensitiveTerms,
} from "./adventure-node-hydration-leak-guard";
import {
  matchesWholeTerm,
  normalizeTextForComparison,
} from "./adventure-node-hydration-text";
import type {
  AdventureHydrationArtworkResult,
  AdventureNodeHydrationContext,
  HydratedVaultEntityType,
} from "./adventure-node-hydration-types";

const MIN_PUBLIC_CUES = 3;
const MAX_PUBLIC_CUES = 10;

const CUE_STOPWORDS = new Set(
  (
    "the and for are but not you all can her was one our out his has she two way who may its let use " +
    "with from into that this under over above below near inside within without through across " +
    "against between among behind around during before after until while where when which whose what " +
    "they them their there these those have been will would could should only even still also very " +
    "more most some such each every many much"
  ).split(" "),
);

const SAFE_FALLBACK_CUES_BY_NODE_TYPE: Record<
  AdventureNodeType,
  readonly string[]
> = {
  npc: ["character", "traveller", "portrait", "silhouette"],
  location: ["landmark", "setting", "architecture", "atmosphere"],
  threat: ["adversary", "menace", "encounter", "shadow"],
  clue: ["relic", "evidence", "artefact", "detail"],
  situation: ["scene", "opening", "setting", "moment"],
  outcome: ["aftermath", "resolution", "turning-point", "scene"],
};

const UNIVERSAL_SAFE_BACKUP_CUES = [
  "scene",
  "adventure",
  "setting",
  "detail",
  "story",
  "chronicle",
  "motif",
  "record",
] as const;

export interface CueContextFilterInput {
  genre?: string;
  themeId?: string;
  hiddenTruth?: string;
  midpointTurn?: string;
  sensitiveTerms?: readonly string[];
  neighbors?: AdventureNodeHydrationContext["neighbors"];
}

interface CueSecrecyFilter {
  sensitiveTerms: readonly string[];
  secretPhrases: readonly string[];
  nonPublicSecretTokens: ReadonlySet<string>;
}

function extractCueTokens(text: string): string[] {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !CUE_STOPWORDS.has(token));
}

function collectPublicSeedTokens(
  node: AdventureNode,
  gmContext?: CueContextFilterInput,
): Set<string> {
  const fields = [
    node.data.title,
    node.data.role,
    node.data.description,
    node.data.summary,
    node.data.coldOpen,
    gmContext?.genre,
    gmContext?.themeId,
    node.type,
  ].filter((value): value is string => typeof value === "string");
  return new Set(fields.flatMap(extractCueTokens));
}

function buildCueSecrecyFilter(
  node: AdventureNode,
  gmContext?: CueContextFilterInput,
): CueSecrecyFilter {
  const publicSeedTokens = collectPublicSeedTokens(node, gmContext);
  const sensitiveTerms = resolveEffectiveSensitiveTerms({
    node,
    hiddenTruth: gmContext?.hiddenTruth,
    midpointTurn: gmContext?.midpointTurn,
    neighbors: gmContext?.neighbors,
    sensitiveTerms: gmContext?.sensitiveTerms ?? [],
  });
  const secretPhrases = sensitiveTerms
    .map(normalizeTextForComparison)
    .filter((phrase) => phrase.length >= 3);
  const nonPublicSecretTokens = new Set(
    sensitiveTerms
      .flatMap(extractCueTokens)
      .filter((token) => !publicSeedTokens.has(token)),
  );
  return { sensitiveTerms, secretPhrases, nonPublicSecretTokens };
}

function isCueSecretLeak(cue: string, filter: CueSecrecyFilter): boolean {
  const spacedCue = normalizeTextForComparison(cue.replace(/[-_]+/g, " "));
  if (!spacedCue) return false;
  const tokens = extractCueTokens(spacedCue);
  if (tokens.some((token) => filter.nonPublicSecretTokens.has(token))) {
    return true;
  }
  if (
    tokens.length >= 2 &&
    filter.secretPhrases.some((phrase) => matchesWholeTerm(phrase, spacedCue))
  ) {
    return true;
  }
  return filter.secretPhrases.some(
    (phrase) => phrase.length >= 3 && matchesWholeTerm(spacedCue, phrase),
  );
}

/**
 * Throws if AI-returned `publicCues` include GM-only secrets or component tokens
 * of non-public GM truth.
 */
export function assertPlayerCuesLeakFree(
  cues: readonly string[] | undefined,
  context: AdventureNodeHydrationContext,
): void {
  if (!cues || cues.length === 0) return;
  const filter = buildCueSecrecyFilter(context.node, context);
  for (const cue of cues) {
    assertPlayerContentLeakFree(cue, context);
    if (isCueSecretLeak(cue, filter)) {
      throw new Error(
        `Player content leak detected: GM-derived visual cue "${cue.slice(0, 32)}"`,
      );
    }
  }
}

function enforceVisualCueBounds(
  filteredCues: readonly string[],
  nodeType: AdventureNodeType,
  filter: CueSecrecyFilter,
): string[] {
  const bounded: string[] = [];
  const seen = new Set<string>();
  const tryPush = (cue: string) => {
    if (bounded.length >= MAX_PUBLIC_CUES || seen.has(cue)) return;
    if (
      isCueSecretLeak(cue, filter) ||
      findPlayerContentLeaks(cue, { sensitiveTerms: filter.sensitiveTerms })
        .length > 0
    ) {
      return;
    }
    seen.add(cue);
    bounded.push(cue);
  };

  for (const cue of filteredCues) {
    tryPush(cue);
  }
  if (bounded.length >= MIN_PUBLIC_CUES) {
    return bounded;
  }

  for (const candidate of [
    ...SAFE_FALLBACK_CUES_BY_NODE_TYPE[nodeType],
    ...UNIVERSAL_SAFE_BACKUP_CUES,
  ]) {
    if (bounded.length >= MIN_PUBLIC_CUES) break;
    tryPush(candidate);
  }
  return bounded;
}

/**
 * Extracts strictly player-visible visual cues (3-10 bounded) from an
 * AdventureNode and genre, filtering against full scenario/node secret context
 * before artwork selection.
 */
export function extractPlayerVisibleVisualCues(
  node: AdventureNode,
  genre: string,
  themeId?: string,
  extraCues: readonly string[] = [],
  gmContext?: CueContextFilterInput,
): string[] {
  const subjectType: "npc" | "monster" | "location" =
    node.type === "location"
      ? "location"
      : node.type === "threat"
        ? "monster"
        : "npc";

  const filter = buildCueSecrecyFilter(node, {
    ...gmContext,
    genre,
    themeId,
  });
  const publicWordTokens = [
    node.data.role,
    node.data.description,
    node.data.summary,
  ]
    .filter((value): value is string => typeof value === "string")
    .flatMap(extractCueTokens)
    .filter((word) => word.length <= 28);
  const safeExtraCues = [...extraCues, ...publicWordTokens].filter((cue) => {
    const norm = normalizeTextForComparison(cue);
    return norm.length > 0 && !isCueSecretLeak(cue, filter);
  });

  const cues = sanitizePublicGeneratorCues({
    type: subjectType,
    curatedFields: [genre, themeId, node.type],
    visualCues: safeExtraCues,
    title: node.data.title,
    generatedText: [node.data.summary, node.data.description],
    allowSpaceToKebab: true,
    limit: MAX_PUBLIC_CUES,
  });

  return enforceVisualCueBounds(cues, node.type, filter);
}

function artworkSubjectTypeForHydrationKind(
  hydrationKind: AdventureHydrationKind,
): "npc" | "creature" | "location" | null {
  switch (hydrationKind) {
    case "character":
    case "villain":
      return "npc";
    case "creature":
      return "creature";
    case "location":
      return "location";
    case "faction":
    case "item":
    case "note":
      return null;
  }
}

/**
 * Resolves R2 catalogue `illustrationId` (for supported subject types when
 * `assets` are provided) and deterministic `silhouette` using strictly
 * player-visible cues and sanitized `content` (never `lore` or `secret`).
 */
export function resolveAdventureNodeArtwork(input: {
  hydrationKind: AdventureHydrationKind;
  entityType: HydratedVaultEntityType;
  entityKind?: string;
  title: string;
  labels: readonly string[];
  content: string;
  publicCues: readonly string[];
  genre: string;
  themeId?: string;
  assets?: readonly ArtworkAsset[];
  aliases?: ArtworkAliases;
}): AdventureHydrationArtworkResult {
  const artworkType = artworkSubjectTypeForHydrationKind(input.hydrationKind);
  const theme = input.themeId?.trim() || input.genre;
  let illustrationId: string | undefined;

  if (artworkType && input.assets && input.assets.length > 0) {
    const match = selectIllustration(
      input.assets,
      {
        type: artworkType,
        title: input.title,
        seed: input.title,
        labels: input.labels,
        cues: input.publicCues,
      },
      theme,
      input.aliases,
    );
    illustrationId = match?.id;
  }

  const silhouette = resolveEntitySilhouette(
    {
      type: input.entityType,
      kind: input.entityKind,
      title: input.title,
      labels: input.labels,
      content: input.content,
    },
    { worldTheme: theme },
  ).id;

  return {
    ...(illustrationId ? { illustrationId } : {}),
    silhouette,
    publicCues: [...input.publicCues],
  };
}
