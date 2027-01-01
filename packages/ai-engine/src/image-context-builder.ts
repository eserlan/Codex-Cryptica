/**
 * Authoritative entity-first image context builder.
 *
 * Hydrates the target `entityId` directly regardless of `selectedEntityId`,
 * `status === "draft"`, search ranking, or the 10k chat budget, while
 * enforcing a strict public-by-default secrecy boundary.
 */

import { isRetrievalEntityVisible } from "./context-retrieval-records";
import { hydrateEntityContent } from "./context-retrieval-hydration";
import {
  isPrivateConnection,
  prepareSubject,
  isEditorialSentence,
  resolveEntityArtCategory,
  sanitizePlayerSafeEntity,
  stripGmOnlySections,
  stripGmOnlySectionsWithSecrets,
  type BuildEntityImageContextOptions,
  type Entity,
  type ImageEntityContext,
  type VaultMinimal,
} from "schema";

export { stripGmOnlySections };

const DEFAULT_MAX_LINKED_CHARS = 4000;
const MAX_HYDRATED_NEIGHBORS = 8;
const MAX_GM_BACKGROUND_CHARS = 2000;
/** An encounter's people, place, and stakes usually live in its GM notes. */
const MAX_ENCOUNTER_GM_CHARS = 4000;
const MAX_TITLE_WORDS = 6;

const SYSTEM_VISIBILITY_LABELS = new Set([
  "hidden",
  "gm-only",
  "gm_only",
  "visible",
  "private",
]);

const LOOK_DEFINING_PRIORITY: Record<string, number> = {
  world: 0,
  culture: 1,
  faction: 2,
  organization: 2,
  organisation: 2,
  location: 3,
  place: 3,
};

const SECRET_STOPWORDS = new Set(
  "about after again against almost alone along already also always among another around because before behind below between beyond could during every first found great hidden however inside never notes other outside secret secrets should since still their there these thing those though through under until where which while would".split(
    " ",
  ),
);

const HEADING_WORDS = new Set(
  "appearance approaches background complication consequences description discoveries encounter environment event events failure first glance goals happened happening happens history information killer location motives notes objectives optional outcome outcomes overview participants personality plot possible real rewards running scene setup situation stakes success summary true truth twist".split(
    " ",
  ),
);

const VISUAL_CUE_RE =
  /\b(?:wear(?:s|ing)?|dressed|coat|hat|boots?|cloak|armou?r|hair|curls?|eyes?|skin|scar|scars|tattoo|build|tall|short|wiry|broad|age|aged|twenties|thirties|forties|fifties|sixties|pale|dark|weathered|patched|leather|wool|linen|brass|iron|steel|silver|gold|glass|wooden|stone|glance|gaze|hands?|hold(?:s|ing)?|carry(?:ing)?|carrying|harness|horse|lantern|blade|sword|wand|staff|crest|emblem|banner|painted|carved)\b/i;

const VISUAL_SECTION_HEADING_RE =
  /^#{1,6}\s+.*(?:appearance|physical|visual|description|attire|gear|equipment|bearing|look|portrait|architecture|exterior|interior)/i;

/** For an encounter, who is there matters more than who runs the region. */
const ENCOUNTER_PRIORITY: Record<string, number> = {
  character: 0,
  npc: 0,
  creature: 0,
  location: 1,
  place: 1,
  item: 2,
};

export interface BuildEntityImageContextDeps {
  retrieveStyle?: (
    vault: VaultMinimal,
  ) => Promise<{ context: string; title?: string }>;
}

function cleanMarkdownToPlain(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`~>#]/g, " ")
    .replace(/^\s*[-+]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitSentences(text: string): string[] {
  return text
    ? text
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
}

function extractVisualSectionSentences(markdown: string): string[] {
  const visualLines: string[] = [];
  let inVisual = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^#{1,6}\s+/.test(line)) {
      inVisual = VISUAL_SECTION_HEADING_RE.test(line);
    } else if (inVisual && line.trim()) {
      visualLines.push(line);
    }
  }
  return splitSentences(cleanMarkdownToPlain(visualLines.join("\n")));
}

function pickOrderedVisualSentences(ordered: readonly string[]): string {
  const chosen: string[] = [];
  const seen = new Set<string>();
  let totalLen = 0;
  for (const sentence of ordered) {
    const norm = sentence.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    if (totalLen + sentence.length > 360 && chosen.length > 0) break;
    chosen.push(sentence);
    totalLen += sentence.length + 1;
    if (totalLen >= 300) break;
  }
  return chosen.join(" ");
}

/** What can be seen first, then the rest, without notes about running the game. */
function orderByVisualDetail(markdown: string): string[] {
  const scene = splitSentences(cleanMarkdownToPlain(markdown));
  return [
    ...extractVisualSectionSentences(markdown),
    ...scene.filter((sentence) => VISUAL_CUE_RE.test(sentence)),
    ...scene,
  ].filter((sentence) => !isEditorialSentence(sentence));
}

/** Extracts a concise, name-free descriptive subject for deterministic fallback. */
export function extractGroundedFallbackSubject(params: {
  entityType?: string;
  labels?: readonly string[];
  publicMarkdown: string;
  forbiddenNames: readonly string[];
}): string {
  const plain = cleanMarkdownToPlain(params.publicMarkdown);
  const descriptor = params.entityType
    ? `a ${params.entityType.toLowerCase()}`
    : undefined;
  const publicLabels = (params.labels || [])
    .map((l) => l.trim())
    .filter((l) => l && !SYSTEM_VISIBILITY_LABELS.has(l.toLowerCase()));

  if (!plain) {
    const raw = [descriptor || "subject", publicLabels.slice(0, 3).join(", ")]
      .filter(Boolean)
      .join(", ");
    return prepareSubject(raw, {
      names: [...params.forbiddenNames],
      descriptor,
    }).subject;
  }

  const combined = pickOrderedVisualSentences(
    orderByVisualDetail(params.publicMarkdown),
  );
  return (
    prepareSubject(combined, { names: [...params.forbiddenNames], descriptor })
      .subject ||
    descriptor ||
    "the subject"
  );
}

function addCandidateToken(
  candidate: string,
  publicLower: string,
  tokens: Set<string>,
): void {
  if (!publicLower.includes(candidate.toLowerCase())) tokens.add(candidate);
}

function collectSecretPhrases(
  plain: string,
  publicLower: string,
  tokens: Set<string>,
): void {
  const phrases =
    plain.match(/\b[A-Z][A-Za-z0-9'-]+(?:\s+[A-Z][A-Za-z0-9'-]+)+\b/g) || [];
  for (const phrase of phrases) {
    if (phrase.length >= 5) addCandidateToken(phrase, publicLower, tokens);
  }
}

/**
 * Single capitalised names (`Vexatra`). A sentence's first word is capitalised
 * anyway, so it only counts when the whole block is a title.
 */
function collectSecretNames(
  plain: string,
  publicLower: string,
  tokens: Set<string>,
): void {
  if (!/[.!?]/.test(plain) && plain.split(" ").length <= MAX_TITLE_WORDS) {
    addCandidateToken(plain, publicLower, tokens);
  }
  for (const sentence of splitSentences(plain)) {
    for (const word of sentence.split(/[^\p{L}\p{N}'-]+/u).slice(1)) {
      if (
        /^\p{Lu}/u.test(word) &&
        word.length >= 4 &&
        !SECRET_STOPWORDS.has(word.toLowerCase())
      ) {
        addCandidateToken(word, publicLower, tokens);
      }
    }
  }
}

/**
 * Headings are title case, so a capital proves nothing. A word is only taken
 * as a name when it isn't a usual heading and no notes use it in lowercase.
 */
function collectHeadingNames(
  heading: string,
  blockWords: ReadonlySet<string>,
  publicLower: string,
  tokens: Set<string>,
): void {
  for (const word of heading.split(/[^\p{L}\p{N}'-]+/u)) {
    const lower = word.toLowerCase();
    if (
      /^\p{Lu}/u.test(word) &&
      word.length >= 4 &&
      !SECRET_STOPWORDS.has(lower) &&
      !HEADING_WORDS.has(lower) &&
      !blockWords.has(lower)
    ) {
      addCandidateToken(word, publicLower, tokens);
    }
  }
}

/**
 * Names that must stay out of the prompt. Ordinary words are left out: `woman`
 * or `window` in a secret says nothing, and banning them rejects harmless
 * prompts.
 */
function extractSecretTokens(
  secretBlocks: readonly string[],
  publicText: string,
): string[] {
  const publicLower = publicText.toLowerCase();
  const tokens = new Set<string>();
  for (const block of secretBlocks) {
    const blockWords = new Set(block.split(/[^\p{L}\p{N}'-]+/u));
    // Line by line, so a heading or list item never runs into the next one.
    for (const line of block.split(/\r?\n/)) {
      const plain = cleanMarkdownToPlain(line);
      if (!plain) continue;
      collectSecretPhrases(plain, publicLower, tokens);
      if (/^\s*#{1,6}\s/.test(line)) {
        collectHeadingNames(plain, blockWords, publicLower, tokens);
      } else {
        collectSecretNames(plain, publicLower, tokens);
      }
    }
  }
  return Array.from(tokens);
}

function neighborPriority(
  type: string | undefined,
  isEncounter: boolean,
): number {
  const key = (type || "").toLowerCase();
  const priorities = isEncounter ? ENCOUNTER_PRIORITY : LOOK_DEFINING_PRIORITY;
  return priorities[key] ?? 10;
}

interface NeighborCandidate {
  id: string;
  relation: string;
  priority: number;
}

function collectPublicNeighbors(
  entityId: string,
  entity: Entity,
  vault: VaultMinimal,
  secretSources: string[],
  isEncounter: boolean,
): NeighborCandidate[] {
  const seen = new Set<string>([entityId]);
  const candidates: NeighborCandidate[] = [];
  const consider = (targetId: string, relation: string, hidden?: boolean) => {
    const target = vault.entities?.[targetId];
    if (!target) return;
    if (hidden === true || !isRetrievalEntityVisible(target, vault)) {
      if (target.title) secretSources.push(target.title);
      return;
    }
    if (seen.has(targetId)) return;
    seen.add(targetId);
    candidates.push({
      id: targetId,
      relation,
      priority: neighborPriority(target.type, isEncounter),
    });
  };
  for (const conn of entity.connections || []) {
    consider(
      conn.target,
      conn.label || conn.type || "",
      isPrivateConnection(conn),
    );
  }
  for (const item of vault.inboundConnections?.[entityId] || []) {
    consider(
      item.sourceId,
      item.connection?.label || item.connection?.type || "",
      isPrivateConnection(item.connection),
    );
  }
  return candidates
    .sort((a, b) => a.priority - b.priority)
    .slice(0, MAX_HYDRATED_NEIGHBORS);
}

type GuestIds = { includedIds: Set<string>; allKnownIds: Set<string> } | null;

function buildGuestSafeIds(vault: VaultMinimal): NonNullable<GuestIds> {
  const allKnownIds = new Set<string>(Object.keys(vault.entities || {}));
  const includedIds = new Set<string>();
  for (const [id, candidate] of Object.entries(vault.entities || {})) {
    if (isRetrievalEntityVisible(candidate, vault)) includedIds.add(id);
  }
  return { includedIds, allKnownIds };
}

function projectPublicEntity(
  rawEntity: Entity,
  vault: VaultMinimal,
  includeGmLore: boolean,
  guestIds: GuestIds,
  secretSources: string[],
): { entity: Entity; publicBody: string } {
  if (!includeGmLore && rawEntity.lore?.trim()) {
    secretSources.push(rawEntity.lore.trim());
  }
  const { publicMarkdown, omittedBlocks } = stripGmOnlySectionsWithSecrets(
    rawEntity.content || "",
  );
  secretSources.push(...omittedBlocks);

  if (guestIds) {
    const sanitized = sanitizePlayerSafeEntity(
      { ...rawEntity, content: publicMarkdown },
      guestIds.includedIds,
      guestIds.allKnownIds,
    );
    return { entity: sanitized, publicBody: sanitized.content || "" };
  }

  const projected: Entity = {
    ...rawEntity,
    content: publicMarkdown,
    ...(includeGmLore ? {} : { lore: undefined }),
  };
  const publicBody =
    includeGmLore && rawEntity.lore?.trim()
      ? [publicMarkdown, rawEntity.lore.trim()].filter(Boolean).join("\n\n")
      : publicMarkdown;
  return { entity: projected, publicBody };
}

function formatPrimarySubject(
  entity: Entity,
  publicBody: string,
  publicLabels: string[],
): string {
  const lines = [
    `Title: ${entity.title}`,
    `Type: ${entity.type || "note"}`,
    ...(publicLabels.length ? [`Labels: ${publicLabels.join(", ")}`] : []),
    ...(entity.aliases?.length
      ? [`Aliases: ${entity.aliases.join(", ")}`]
      : []),
  ];
  if (publicBody.trim()) lines.push("", publicBody.trim());
  return lines.join("\n");
}

/** The subject's own GM notes, for the vault owner only. */
function buildGmBackground(
  vault: VaultMinimal,
  secretSources: readonly string[],
  maxChars: number,
): Pick<ImageEntityContext, "gmBackgroundText"> {
  if (vault.isGuest) return {};
  const text = secretSources
    .map(cleanMarkdownToPlain)
    .filter(Boolean)
    .join("\n")
    .slice(0, maxChars);
  return text ? { gmBackgroundText: text } : {};
}

function emptyImageContext(
  entityId: string,
  omittedSecretTokens: string[] = [],
): ImageEntityContext {
  return {
    entityId,
    title: "",
    entityType: "note",
    labels: [],
    aliases: [],
    primarySubjectText: "",
    linkedContextText: "",
    sourceIds: [],
    forbiddenNames: [],
    omittedSecretTokens,
    groundedFallbackSubject: "",
    hasUsableContext: false,
  };
}

async function appendStyleSnippet(
  deps: BuildEntityImageContextDeps,
  vault: VaultMinimal,
  remainingChars: number,
  linkedChunks: string[],
): Promise<string | undefined> {
  if (!deps.retrieveStyle || remainingChars <= 80) return undefined;
  const styleResult = await deps.retrieveStyle(vault);
  const strippedStyle = stripGmOnlySections(styleResult.context || "");
  if (!strippedStyle) return undefined;
  linkedChunks.push(strippedStyle.slice(0, remainingChars).trimEnd());
  return styleResult.title;
}

/** An encounter gets short looks, so one long entry can't crowd out the cast. */
function linkedBody(publicBody: string, isEncounter: boolean): string {
  return isEncounter
    ? pickOrderedVisualSentences(orderByVisualDetail(publicBody))
    : publicBody.trim();
}

async function assembleLinkedContext(
  entityId: string,
  rawEntity: Entity,
  vault: VaultMinimal,
  maxLinkedChars: number,
  guestIds: GuestIds,
  secretSources: string[],
  deps: BuildEntityImageContextDeps,
  isEncounter: boolean,
) {
  const neighbors = collectPublicNeighbors(
    entityId,
    rawEntity,
    vault,
    secretSources,
    isEncounter,
  );
  if (neighbors.length > 0) {
    await Promise.all(neighbors.map((n) => hydrateEntityContent(vault, n.id)));
  }

  const linkedChunks: string[] = [];
  const linkedSourceIds: string[] = [];
  const neighborTitles: string[] = [];
  let linkedChars = 0;

  for (const neighbor of neighbors) {
    const rawNeighbor = vault.entities?.[neighbor.id];
    if (!rawNeighbor) continue;
    const { entity: safeNeighbor, publicBody } = projectPublicEntity(
      rawNeighbor,
      vault,
      false,
      guestIds,
      secretSources,
    );
    neighborTitles.push(safeNeighbor.title);
    const relationLabel = neighbor.relation ? ` (${neighbor.relation})` : "";
    const header = `--- Related ${safeNeighbor.type || "note"}: ${safeNeighbor.title}${relationLabel} ---\n`;
    const body = linkedBody(publicBody, isEncounter);
    const snippet = body ? `${header}${body}` : header.trimEnd();
    if (linkedChars + snippet.length + 2 > maxLinkedChars) {
      const remaining = maxLinkedChars - linkedChars - header.length - 4;
      if (remaining > 80 && body) {
        linkedChunks.push(`${header}${body.slice(0, remaining).trimEnd()}...`);
        linkedSourceIds.push(neighbor.id);
        linkedChars = maxLinkedChars;
      }
      break;
    }
    linkedChunks.push(snippet);
    linkedSourceIds.push(neighbor.id);
    linkedChars += snippet.length + 2;
  }

  const activeStyleTitle = await appendStyleSnippet(
    deps,
    vault,
    maxLinkedChars - linkedChars,
    linkedChunks,
  );

  return {
    linkedContextText: linkedChunks.join("\n\n").trim(),
    linkedSourceIds,
    neighborTitles,
    activeStyleTitle,
  };
}

/**
 * Builds the authoritative entity-first image context for `entityId`,
 * independent of `selectedEntityId`, `status === "draft"`, and chat budgets.
 */
export async function buildEntityImageContext(
  entityId: string,
  vault: VaultMinimal,
  options: BuildEntityImageContextOptions = {},
  deps: BuildEntityImageContextDeps = {},
): Promise<ImageEntityContext> {
  await hydrateEntityContent(vault, entityId);
  const rawEntity = vault.entities?.[entityId];
  if (!rawEntity) {
    return emptyImageContext(entityId);
  }

  if (vault.isGuest && !isRetrievalEntityVisible(rawEntity, vault)) {
    const hiddenTokens = extractSecretTokens(
      [
        rawEntity.title,
        ...(rawEntity.aliases || []),
        rawEntity.content || "",
        rawEntity.lore || "",
      ].filter(Boolean),
      "",
    );
    return emptyImageContext(entityId, hiddenTokens);
  }

  const includeGmLore = vault.isGuest ? false : Boolean(options.includeGmLore);
  const maxLinkedChars = options.maxLinkedChars ?? DEFAULT_MAX_LINKED_CHARS;
  const guestIds = vault.isGuest ? buildGuestSafeIds(vault) : null;
  const secretSources: string[] = [];

  const { entity: safePrimary, publicBody } = projectPublicEntity(
    rawEntity,
    vault,
    includeGmLore,
    guestIds,
    secretSources,
  );

  // Taken before linked entries add their own secrets, which stay excluded.
  const categoryId = resolveEntityArtCategory({
    type: safePrimary.type,
    categoryId: (safePrimary as { categoryId?: string }).categoryId,
    kind: safePrimary.kind,
    labels: safePrimary.labels,
    text: vault.isGuest
      ? publicBody
      : [publicBody, ...secretSources].join("\n"),
  });
  const isEncounter = categoryId === "encounter";
  const gmBackground = buildGmBackground(
    vault,
    secretSources,
    isEncounter ? MAX_ENCOUNTER_GM_CHARS : MAX_GM_BACKGROUND_CHARS,
  );

  const publicLabels = (safePrimary.labels || [])
    .map((l) => l.trim())
    .filter((l) => l && !SYSTEM_VISIBILITY_LABELS.has(l.toLowerCase()));

  const linked = await assembleLinkedContext(
    entityId,
    rawEntity,
    vault,
    maxLinkedChars,
    guestIds,
    secretSources,
    deps,
    isEncounter,
  );

  const forbiddenNames = Array.from(
    new Set(
      [
        safePrimary.title,
        ...(safePrimary.aliases || []),
        ...linked.neighborTitles,
      ]
        .map((n) => (n || "").trim())
        .filter(Boolean),
    ),
  );
  const publicCorpus = [
    safePrimary.title,
    publicLabels.join(" "),
    publicBody,
    linked.linkedContextText,
  ].join("\n");

  return {
    entityId,
    title: safePrimary.title,
    entityType: safePrimary.type || "note",
    categoryId,
    labels: publicLabels,
    aliases: safePrimary.aliases || [],
    primarySubjectText: formatPrimarySubject(
      safePrimary,
      publicBody,
      publicLabels,
    ),
    linkedContextText: linked.linkedContextText,
    ...gmBackground,
    activeStyleTitle: linked.activeStyleTitle,
    sourceIds: [entityId, ...linked.linkedSourceIds],
    forbiddenNames,
    omittedSecretTokens: extractSecretTokens(secretSources, publicCorpus),
    groundedFallbackSubject: extractGroundedFallbackSubject({
      entityType: safePrimary.type,
      labels: publicLabels,
      publicMarkdown: publicBody,
      forbiddenNames,
    }),
    hasUsableContext: Boolean(publicBody.trim()),
  };
}
