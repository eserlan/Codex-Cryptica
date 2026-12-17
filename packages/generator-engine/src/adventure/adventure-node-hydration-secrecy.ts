/**
 * Secrecy Sanitation, Player-Safe Projection & Artwork Matching for
 * Adventure Canvas Node Hydration (#6026).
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
} from "./adventure-graph-types";
import type {
  AdventureHydrationArtworkResult,
  AdventureNodeHydrationContext,
  HydratedVaultEntityType,
} from "./adventure-node-hydration-types";

const FORBIDDEN_BULLET_PATTERN =
  /^\s*-\s*\*\*(?:Knowledge\s*&\s*Secrets|Why\s+they\s+are\s+dangerous|GM\s+Interpretation|Author's\s+Central\s+Interpretation|Unlocks\s*\/\s*Opens|Secret|Leverage|Active\s*Move|Tactic|Dilemma|Agenda|Wants(?:\s*\/\s*Drive)?|Drive|Escalates|Escalation(?:\s+Beats)?|Opens|Gated\s*By|Hidden\s*Truth|Scenario\s+Hidden\s*Truth|Midpoint\s*Turn(?:\s+Tie-?In)?|Set-?Piece\s*\/\s*Hazard|Hazard)\*\*\s*:?.*$/gim;

const FORBIDDEN_HEADINGS = (
  "Why they are dangerous|Knowledge & Secrets|Secrets|Hidden Truth|Scenario Hidden Truth|" +
  "Midpoint Turn|Midpoint Turn Tie-In|Adventure Hooks|Ground Truth for the GM|At the Table Reference|" +
  "True Nature|Ultimate Goal|Fatal Flaw|The Villain's Plan|Tactical Notes|Hidden Abilities & Surprises|" +
  "Secret Weaknesses|True Origin & Hidden Ecology|GM Operational Notes|GM Notes|GM Interpretation|" +
  "Wants / Drive|Wants|Escalation Beats|Set-Piece / Hazard"
).split("|");

const FORBIDDEN_CONTENT_MARKERS = (
  "knowledge & secrets|why they are dangerous|wants / drive|escalation beats|" +
  "author's central interpretation|deliberate deception|fatal misunderstanding|hiddentruth|midpointturn"
).split("|");

const FORBIDDEN_CONTENT_LABEL_REGEX =
  /(?:^|\n)(?:#{1,6}\s*(?:gm\b|secrets?\b|hidden truth|scenario hidden truth|midpoint turn(?:\s+tie-?in)?|tactics?\b|escalation(?:\s+beats)?\b|wants(?:\s*\/\s*drive)?\b|why they are dangerous|adventure hooks|ground truth|true nature|ultimate goal|fatal flaw|the villain's plan|set-?piece\s*\/\s*hazard)|-\s*\*\*(?:knowledge\s*&\s*secrets|secret|leverage|active\s*move|tactic|dilemma|agenda|wants(?:\s*\/\s*drive)?|drive|escalates|escalation(?:\s+beats)?|opens|gated\s*by|hidden\s*truth|scenario\s+hidden\s*truth|midpoint\s*turn(?:\s+tie-?in)?|set-?piece\s*\/\s*hazard)\*\*)/i;

const COMMON_SHORT_STOPWORDS = new Set(
  "the and for are but not you all can her was one our out his has she two way who may its let use".split(
    " ",
  ),
);

const RESERVED_VISIBILITY_LABELS = new Set(
  "hidden revealed visible gm-only gm_only private secret draft report".split(
    " ",
  ),
);

/**
 * Removes reserved visibility/secrecy control labels (e.g. `hidden`,
 * `gm-only`, `revealed`) from hydrated player-facing entity labels.
 */
export function sanitizeHydratedLabels(labels: readonly string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of labels) {
    const trimmed = raw.trim();
    const lower = trimmed.toLowerCase();
    if (!trimmed || RESERVED_VISIBILITY_LABELS.has(lower) || seen.has(lower)) {
      continue;
    }
    seen.add(lower);
    cleaned.push(trimmed);
  }
  return cleaned;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesWholeTerm(
  normalizedHaystack: string,
  normalizedTerm: string,
): boolean {
  if (!normalizedHaystack || !normalizedTerm) return false;
  const pattern = new RegExp(
    `(?:^|[^a-z0-9])${escapeRegExp(normalizedTerm)}(?:$|[^a-z0-9])`,
    "i",
  );
  return pattern.test(normalizedHaystack);
}

const DECEPTION_SENTENCE_PATTERN =
  /[^.\n]*(?:author's central interpretation|deliberate deception|fatal misunderstanding|flawed premise|objective truth)[^.\n]*\.?/gi;

function normalizeTextForComparison(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function appendUniqueLoreBlock(
  lore: string,
  heading: string,
  additions: readonly string[],
): string {
  const cleanAdditions = additions
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && !lore.includes(item));
  if (cleanAdditions.length === 0) return lore.trim();
  const base = lore.trim();
  const block = `${heading}\n${cleanAdditions.join("\n")}`;
  return base ? `${base}\n\n${block}` : block;
}

function stripMarkdownSection(
  markdown: string,
  headingTitle: string,
): { cleaned: string; extracted: string | null } {
  const escaped = headingTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `(?:^|\\n)#{2,4}\\s+${escaped}\\b[^\\n]*\\n([\\s\\S]*?)(?=\\n#{1,4}\\s|$)`,
    "i",
  );
  const match = pattern.exec(markdown);
  if (!match) return { cleaned: markdown, extracted: null };
  const extracted = match[0].trim();
  const cleaned = (
    markdown.slice(0, match.index) +
    "\n" +
    markdown.slice(match.index + match[0].length)
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { cleaned, extracted };
}

/**
 * Removes forbidden GM-only bullets (`Knowledge & Secrets`, `Secret`, `Leverage`,
 * `Active Move`, `Dilemma`, etc.) from player-facing `content` and relocates them
 * into `lore`.
 */
export function stripForbiddenNpcTableCardSecrets(
  content: string,
  lore: string,
): { content: string; lore: string } {
  const relocated: string[] = [];
  const cleanedContent = content
    .replace(FORBIDDEN_BULLET_PATTERN, (line) => {
      relocated.push(line.trim());
      return "";
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return {
    content: cleanedContent,
    lore: appendUniqueLoreBlock(
      lore,
      "### Relocated GM Operational Notes",
      relocated,
    ),
  };
}

/**
 * Strips author-deception meta commentary and GM `Adventure Hooks` from
 * `public-tome` / handout outputs so player-facing clue `content` contains
 * only inspectable physical details and in-world text.
 */
export function splitTomeToPlayerHandout(
  content: string,
  lore: string,
  nodeContext?: { opens?: string; hiddenTruth?: string },
): { content: string; lore: string } {
  const relocated: string[] = [];
  let working = content.replace(DECEPTION_SENTENCE_PATTERN, (sentence) => {
    const trimmed = sentence.trim();
    if (trimmed) relocated.push(`- **GM Interpretation**: ${trimmed}`);
    return "";
  });

  const hooksSplit = stripMarkdownSection(working, "Adventure Hooks");
  working = hooksSplit.cleaned;
  if (hooksSplit.extracted) relocated.push(hooksSplit.extracted);

  if (nodeContext?.opens && !lore.includes(nodeContext.opens)) {
    relocated.push(`- **Unlocks / Opens**: ${nodeContext.opens}`);
  }
  if (nodeContext?.hiddenTruth && !lore.includes(nodeContext.hiddenTruth)) {
    relocated.push(`- **Tie to Hidden Truth**: ${nodeContext.hiddenTruth}`);
  }

  return {
    content: working.replace(/\n{3,}/g, "\n\n").trim(),
    lore: appendUniqueLoreBlock(lore, "### GM Clue Interpretation", relocated),
  };
}

/**
 * General secrecy pass across all hydrated entity drafts: strips any GM-only
 * headings (e.g. `Why they are dangerous`, `Knowledge & Secrets`, `Tactical Notes`)
 * and GM operational bullets from `content` and relocates them into `lore`.
 */
export function sanitizeHydratedContentAndLore(
  content: string,
  lore: string,
  options?: { opens?: string; hiddenTruth?: string },
): { content: string; lore: string } {
  const normalizedContent = content.replace(/\r\n/g, "\n");
  const normalizedLore = lore.replace(/\r\n/g, "\n");
  const bulletPass = stripForbiddenNpcTableCardSecrets(
    normalizedContent,
    normalizedLore,
  );
  let workingContent = bulletPass.content;
  const relocatedSections: string[] = [];

  for (const heading of FORBIDDEN_HEADINGS) {
    const stripped = stripMarkdownSection(workingContent, heading);
    workingContent = stripped.cleaned;
    if (stripped.extracted) {
      relocatedSections.push(stripped.extracted);
    }
  }

  let nextLore = bulletPass.lore;
  for (const section of relocatedSections) {
    if (!nextLore.includes(section)) {
      nextLore = nextLore ? `${nextLore}\n\n${section}` : section;
    }
  }

  return splitTomeToPlayerHandout(workingContent, nextLore, options);
}

/**
 * Collects sensitive GM-only phrases from the node and locked scenario truth.
 * Excludes short generic words or the node's own public title.
 */
export function collectSensitiveTerms(
  node: AdventureNode,
  scenario?: {
    hiddenTruth?: string;
    midpointTurn?: string;
    hiddenNeighborTitles?: readonly string[];
  },
): string[] {
  const publicTitle = normalizeTextForComparison(node.data.title ?? "");
  const publicSeedText = normalizeTextForComparison(
    [
      node.data.title,
      node.data.role,
      node.data.description,
      node.data.summary,
      node.data.relation,
    ]
      .filter(Boolean)
      .join(" "),
  );
  const candidates = [
    node.data.secret,
    node.data.leverage,
    node.data.dilemma,
    node.data.agenda,
    node.data.wants,
    node.data.tactic,
    node.data.hazard,
    node.data.gatedBy,
    node.data.climaxSetPiece,
    node.data.hiddenTruth,
    node.data.midpointTurn,
    ...(node.data.escalationBeats ?? []),
    ...(scenario?.hiddenNeighborTitles ?? []),
    node.data.horizon?.hook,
    node.data.horizon?.stakes,
    node.data.horizon?.gate,
    node.data.horizon?.factionOwner,
    scenario?.hiddenTruth,
    scenario?.midpointTurn,
  ];

  const seen = new Set<string>();
  const terms: string[] = [];
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const normalized = normalizeTextForComparison(raw);
    if (normalized.length < 2 || normalized === publicTitle) continue;
    if (
      normalized.length < 8 &&
      (COMMON_SHORT_STOPWORDS.has(normalized) ||
        matchesWholeTerm(publicSeedText, normalized))
    ) {
      continue;
    }
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    terms.push(raw.trim());
  }
  return terms;
}

/**
 * Returns a list of leak findings if `content` contains GM-only markers or
 * verbatim sensitive terms from the scenario / node.
 */
export function findPlayerContentLeaks(
  content: string,
  context: Pick<AdventureNodeHydrationContext, "sensitiveTerms">,
): string[] {
  const leaks: string[] = [];
  const normalized = normalizeTextForComparison(content);

  for (const marker of FORBIDDEN_CONTENT_MARKERS) {
    if (normalized.includes(marker)) {
      leaks.push(`Forbidden player-content marker: "${marker}"`);
    }
  }

  if (FORBIDDEN_CONTENT_LABEL_REGEX.test(content)) {
    leaks.push(
      "Forbidden GM operational heading or bullet label in player content",
    );
  }

  for (const term of context.sensitiveTerms) {
    const normalizedTerm = normalizeTextForComparison(term);
    if (!normalizedTerm) continue;
    const leaked =
      normalizedTerm.length >= 8
        ? normalized.includes(normalizedTerm)
        : matchesWholeTerm(normalized, normalizedTerm);
    if (leaked) {
      leaks.push(`Leaked GM-only field content: "${term.slice(0, 48)}"`);
    }
  }

  return leaks;
}

/**
 * Throws if `content` contains any GM-only marker or sensitive term.
 */
export function assertPlayerContentLeakFree(
  content: string,
  context: Pick<AdventureNodeHydrationContext, "sensitiveTerms">,
): void {
  const leaks = findPlayerContentLeaks(content, context);
  if (leaks.length > 0) {
    throw new Error(`Player content leak detected: ${leaks[0]}`);
  }
}

/**
 * Extracts strictly player-visible visual cues from an AdventureNode and genre,
 * explicitly excluding `secret`, `leverage`, `dilemma`, `agenda`, `tactic`,
 * `hazard`, `gatedBy`, `hiddenTruth`, `midpointTurn`, and `lore`.
 */
export function extractPlayerVisibleVisualCues(
  node: AdventureNode,
  genre: string,
  themeId?: string,
  extraCues: readonly string[] = [],
): string[] {
  const subjectType: "npc" | "monster" | "location" =
    node.type === "location"
      ? "location"
      : node.type === "threat"
        ? "monster"
        : "npc";

  const sensitiveSet = new Set(
    collectSensitiveTerms(node).map((term) => normalizeTextForComparison(term)),
  );
  const publicWordTokens = [
    node.data.role,
    node.data.description,
    node.data.summary,
  ]
    .filter((value): value is string => typeof value === "string")
    .flatMap((text) =>
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, " ")
        .split(/[\s-]+/)
        .filter((word) => word.length >= 3 && word.length <= 28),
    );
  const safeExtraCues = [...extraCues, ...publicWordTokens].filter((cue) => {
    const norm = normalizeTextForComparison(cue);
    if (!norm) return false;
    for (const secret of sensitiveSet) {
      if (secret.includes(norm) && norm.length >= 5) return false;
    }
    return true;
  });

  return sanitizePublicGeneratorCues({
    type: subjectType,
    curatedFields: [genre, themeId, node.type],
    visualCues: safeExtraCues,
    title: node.data.title,
    generatedText: [node.data.summary, node.data.description],
    allowSpaceToKebab: true,
    limit: 12,
  });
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
