import { updateMarkdownFence } from "./generator-markdown-sections.js";

export const MAX_ADVENTURE_HANDOFF_CONTEXT = 1800;

export const ADVENTURE_HANDOFF_PARAM_KEYS = [
  "handoffSource",
  "npcContext",
  "encounterContext",
  "dungeonContext",
  "handoffTheme",
  "handoffTone",
] as const;

type AdventureHandoffTarget = "npc" | "encounter" | "dungeon-generator";

interface CommonCardFields {
  role?: string;
  relation?: string;
  leverage?: string;
  dilemma?: string;
  hook?: string;
  stakes?: string;
  gate?: string;
  factionOwner?: string;
  isHorizon?: boolean;
  act?: number;
}

export interface ParsedAdventureLocationCard extends CommonCardFields {
  name: string;
  description: string;
  rawMarkdown: string;
  hazard?: string;
  wayIn?: string;
  connections?: string;
}

export interface ParsedAdventureNpcCard extends CommonCardFields {
  name: string;
  role: string;
  rawMarkdown: string;
  agenda?: string;
  tactic?: string;
  operatesAt?: string;
  opposes?: string;
  wants?: string;
  secret?: string;
}

interface CommonScenarioHint {
  name: string;
  detailState?: string;
  act?: number;
  role?: string;
  relation?: string;
  leverage?: string;
  dilemma?: string;
  horizon?: {
    hook?: string;
    stakes?: string;
    gate?: string;
    factionOwner?: string;
  };
}

export interface AdventureScenarioLocationHint extends CommonScenarioHint {
  description?: string;
  hazard?: string;
  gatedBy?: string;
  connectsTo?: string[];
}

export interface AdventureScenarioNpcHint extends CommonScenarioHint {
  agenda?: string;
  tactic?: string;
  goal?: string;
  operatesAt?: string;
  opposes?: string;
  secret?: string;
}

export interface AdventureScenarioHandoffHints {
  genre?: string;
  tone?: string;
  locations?: AdventureScenarioLocationHint[];
  npcs?: AdventureScenarioNpcHint[];
  lockedTruth?: {
    coldOpen?: string;
    primaryObjective?: string;
  };
}

export interface AdventureHandoffSource {
  title: string;
  summary?: string;
  genre?: string;
  tone?: string;
  coldOpen?: string;
  primaryObjective?: string;
  locations?: AdventureScenarioLocationHint[];
  npcs?: AdventureScenarioNpcHint[];
}

export type AdventureCardHandoffPayload =
  | {
      target: "npc";
      card: ParsedAdventureNpcCard;
      source: AdventureHandoffSource;
      hideGmSpoilers: boolean;
    }
  | {
      target: Exclude<AdventureHandoffTarget, "npc">;
      card: ParsedAdventureLocationCard;
      source: AdventureHandoffSource;
      hideGmSpoilers?: boolean;
    };

export interface ParsedAdventureHandoffParams {
  isAdventureHandoff: boolean;
  npcContext: string;
  encounterContext: string;
  dungeonContext: string;
  handoffTheme: string;
  handoffTone: string;
  paramKeysToClean: string[];
}

const CANONICAL_THEMES: readonly string[] = [
  "Classic Fantasy",
  "Pirate",
  "Cyberpunk / Corporate",
  "Gothic Horror",
  "Vampire / Urban Noir",
  "Cosmic Horror",
  "Sci-Fi / Space Opera",
  "Modern Conspiracy",
  "Post-Apocalyptic",
  "Western / Frontier",
  "Steampunk",
  "Lancer",
  "Space Opera Resistance",
  "Optimistic Exploration Sci-Fi",
  "Space Western",
  "Superhero / Comic Book",
];

const THEME_ALIAS_MAP: Readonly<Record<string, string>> = (() => {
  const map: Record<string, string> = {};
  for (const label of CANONICAL_THEMES) {
    map[label.toLowerCase()] = label;
    map[
      label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
    ] = label;
  }
  const baseAliases: Record<string, string> = {
    fantasy: "Classic Fantasy",
    pirate: "Pirate",
    cyberpunk: "Cyberpunk / Corporate",
    horror: "Gothic Horror",
    "gothic-noir": "Gothic Horror",
    "gothic noir": "Gothic Horror",
    "vampire / gothic noir": "Gothic Horror",
    "vampire-gothic-noir": "Gothic Horror",
    "blood & noir": "Gothic Horror",
    "archival dossier": "Gothic Horror",
    vampire: "Vampire / Urban Noir",
    "urban noir": "Vampire / Urban Noir",
    "urban-noir": "Vampire / Urban Noir",
    "crimson velvet": "Vampire / Urban Noir",
    "nocturne dossier": "Vampire / Urban Noir",
    cosmic_horror: "Cosmic Horror",
    "cosmic horror": "Cosmic Horror",
    scifi: "Sci-Fi / Space Opera",
    "sci-fi": "Sci-Fi / Space Opera",
    "space opera": "Sci-Fi / Space Opera",
    starwars: "Sci-Fi / Space Opera",
    "space-opera-resistance": "Space Opera Resistance",
    modern: "Modern Conspiracy",
    apocalyptic: "Post-Apocalyptic",
    "post apocalyptic": "Post-Apocalyptic",
    fallout: "Post-Apocalyptic",
    western: "Western / Frontier",
    steampunk: "Steampunk",
    lancer: "Lancer",
    startrek: "Optimistic Exploration Sci-Fi",
    "optimistic-exploration-sci-fi": "Optimistic Exploration Sci-Fi",
    "space-western": "Space Western",
    superhero: "Superhero / Comic Book",
    "comic book": "Superhero / Comic Book",
  };
  for (const [key, label] of Object.entries(baseAliases)) {
    map[key] = label;
    map[`${key}_light`] = label;
    map[`${key}_dark`] = label;
  }
  return map;
})();

const TONE_KEYWORDS: ReadonlyArray<readonly [string, string]> = [
  ["humorous", "Humorous"],
  ["comed", "Humorous"],
  ["satiric", "Humorous"],
  ["farcical", "Humorous"],
  ["hostile", "Hostile"],
  ["brutal", "Hostile"],
  ["relentless", "Hostile"],
  ["horrifying", "Hostile"],
  ["desperate", "Desperate"],
  ["bleak", "Desperate"],
  ["grim & hopeless", "Desperate"],
  ["fatalistic", "Desperate"],
  ["strange", "Strange"],
  ["whimsical", "Strange"],
  ["dreamlike", "Strange"],
  ["weird", "Strange"],
  ["disorienting", "Strange"],
  ["mysterious", "Mysterious"],
  ["paranoid", "Mysterious"],
  ["dark & morally", "Mysterious"],
  ["noir", "Mysterious"],
  ["gothic", "Mysterious"],
  ["claustrophobic", "Mysterious"],
  ["tense", "Tense"],
  ["political & intrigue", "Tense"],
  ["political & guild-intrigue", "Tense"],
  ["political & port-side intrigue", "Tense"],
  ["high-pressure", "Tense"],
];

/** Resolve a genre label, slug, or theme ID against the 16 canonical themes. */
export function resolveHandoffTheme(raw?: string | null): string {
  const trimmed = raw?.trim();
  if (!trimmed) return "";
  return THEME_ALIAS_MAP[trimmed.toLowerCase()] ?? "";
}

/** Map an adventure tone label to one of `encounterConfig.tones`, or `""`. */
export function resolveEncounterTone(raw?: string | null): string {
  const lower = raw?.trim().toLowerCase();
  if (!lower) return "";
  for (const [needle, mapped] of TONE_KEYWORDS) {
    if (lower.includes(needle)) return mapped;
  }
  return "";
}

const TOP_LEVEL_CARD_RE = /^[-*]\s+\*\*(.+?)\*\*(.*)$/;
const HORIZON_TITLE_RE = /^\[Horizon\s*[—-]\s*Act\s*(\d+)\]\s*(.+)$/i;
const SUB_BULLET_RE = /^([ \t]+)[-*]\s+\*\*([^*]+?)\*\*\s*(.*)$/;
const LEVERAGE_SPLIT_RE = /\|\s*Leverage:\s*(.+)$/i;

interface CardBlock {
  name: string;
  lead: string;
  isHorizon?: boolean;
  act?: number;
  fields: Array<{ label: string; value: string }>;
  rawMarkdown: string;
}

function parseCardHeader(
  rawTitle: string,
  rest: string,
): {
  name: string;
  lead: string;
  isHorizon?: boolean;
  act?: number;
} {
  const cleanTitle = rawTitle.replace(/:$/, "").trim();
  const cleanLead = rest.replace(/^\s*(?::|—|–|-)?\s*/, "").trim();
  const horizonMatch = HORIZON_TITLE_RE.exec(cleanTitle);
  if (horizonMatch) {
    return {
      name: horizonMatch[2]!.trim(),
      lead: cleanLead,
      isHorizon: true,
      act: Number(horizonMatch[1]),
    };
  }
  return { name: cleanTitle, lead: cleanLead };
}

function splitTopLevelCardBlocks(body: string): CardBlock[] {
  if (!body.trim()) return [];
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const blocks: Array<{
    header: ReturnType<typeof parseCardHeader>;
    rawLines: string[];
  }> = [];
  let fence: string | null = null;
  let current: (typeof blocks)[number] | null = null;

  for (const line of lines) {
    const nextFence = updateMarkdownFence(line, fence);
    if (nextFence !== fence) {
      fence = nextFence;
      current?.rawLines.push(line);
      continue;
    }
    if (fence === null && !/^[ \t]/.test(line)) {
      const topMatch = TOP_LEVEL_CARD_RE.exec(line);
      if (topMatch) {
        current = {
          header: parseCardHeader(topMatch[1]!, topMatch[2]!),
          rawLines: [line],
        };
        blocks.push(current);
        continue;
      }
    }
    current?.rawLines.push(line);
  }

  return blocks.map((block) => parseBlockFields(block));
}

function indentWidth(indent: string): number {
  let width = 0;
  for (const ch of indent) width += ch === "\t" ? 2 : 1;
  return width;
}

function appendContinuationLine(
  fields: Array<{ label: string; value: string }>,
  line: string,
  activeSubIndent: number | null,
): boolean {
  if (activeSubIndent === null || !line.trim() || fields.length === 0) {
    return false;
  }
  const lineIndent = indentWidth(/^([ \t]*)/.exec(line)?.[1] ?? "");
  if (lineIndent <= activeSubIndent) return false;
  const last = fields[fields.length - 1]!;
  last.value = last.value ? `${last.value} ${line.trim()}` : line.trim();
  return true;
}

function parseBlockFields(block: {
  header: ReturnType<typeof parseCardHeader>;
  rawLines: string[];
}): CardBlock {
  const fields: Array<{ label: string; value: string }> = [];
  let fence: string | null = null;
  let activeSubIndent: number | null = null;

  for (const line of block.rawLines.slice(1)) {
    const nextFence = updateMarkdownFence(line, fence);
    if (nextFence !== fence) {
      fence = nextFence;
      activeSubIndent = null;
      continue;
    }
    if (fence !== null) continue;

    const subMatch = SUB_BULLET_RE.exec(line);
    if (subMatch) {
      const label = subMatch[2]!.replace(/:$/, "").trim().toLowerCase();
      const value = subMatch[3]!.replace(/^\s*:\s*/, "").trim();
      fields.push({ label, value });
      activeSubIndent = indentWidth(subMatch[1]!);
      continue;
    }

    if (!appendContinuationLine(fields, line, activeSubIndent)) {
      activeSubIndent = null;
    }
  }

  return {
    ...block.header,
    fields,
    rawMarkdown: block.rawLines.join("\n").trimEnd(),
  };
}

const COMMON_FIELD_MAP: Readonly<Record<string, keyof CommonCardFields>> = {
  hook: "hook",
  stakes: "stakes",
  gate: "gate",
  faction: "factionOwner",
  "faction owner": "factionOwner",
  relation: "relation",
  leverage: "leverage",
  dilemma: "dilemma",
};

function applyCommonField(
  target: CommonCardFields,
  label: string,
  value: string,
): boolean {
  if (label === "role") {
    if (!target.role) target.role = value;
    return true;
  }
  const key = COMMON_FIELD_MAP[label];
  if (!key) return false;
  (target as Record<string, unknown>)[key] = value;
  return true;
}

const LOCATION_FIELD_MAP: Readonly<
  Record<string, keyof ParsedAdventureLocationCard>
> = {
  "set-piece / hazard": "hazard",
  hazard: "hazard",
  "set-piece": "hazard",
  "way in": "wayIn",
  "gated by": "wayIn",
  connections: "connections",
};

function createCardShell(block: CardBlock): CommonCardFields & {
  name: string;
  rawMarkdown: string;
} {
  return {
    name: block.name,
    rawMarkdown: block.rawMarkdown,
    ...(block.isHorizon ? { isHorizon: true } : {}),
    ...(block.act !== undefined ? { act: block.act } : {}),
  };
}

/** Parse bullet cards inside `## Key Locations` (returns `[]` for prose-only). */
export function parseAdventureLocationCards(
  body: string,
): ParsedAdventureLocationCard[] {
  return splitTopLevelCardBlocks(body).map((block) => {
    const card: ParsedAdventureLocationCard = {
      ...createCardShell(block),
      description: block.lead,
    };

    for (const { label, value } of block.fields) {
      if (!value || applyCommonField(card, label, value)) continue;
      const key = LOCATION_FIELD_MAP[label];
      if (key) (card as unknown as Record<string, unknown>)[key] = value;
    }

    return card;
  });
}

function applyDriveAndFaction(
  card: ParsedAdventureNpcCard,
  value: string,
): void {
  const agendaParts: string[] = [];
  for (const part of value.split("|").map((s) => s.trim())) {
    if (!part) continue;
    const operatesMatch = /^Operates at\s+(.+)$/i.exec(part);
    if (operatesMatch) {
      card.operatesAt = operatesMatch[1]!.trim();
      continue;
    }
    const opposesMatch = /^Opposes\s+(.+)$/i.exec(part);
    if (opposesMatch) {
      card.opposes = opposesMatch[1]!.trim();
      continue;
    }
    agendaParts.push(part);
  }
  if (agendaParts.length > 0) {
    card.agenda = agendaParts.join(" | ");
  }
}

function applySecretAndLeverage(
  card: ParsedAdventureNpcCard,
  value: string,
): void {
  const leverageMatch = LEVERAGE_SPLIT_RE.exec(value);
  if (!leverageMatch) {
    card.secret = value;
    return;
  }
  const secretPart = value
    .slice(0, leverageMatch.index)
    .replace(/^Secret:\s*/i, "")
    .trim();
  const leveragePart = leverageMatch[1]!.trim();
  if (secretPart) card.secret = secretPart;
  if (leveragePart) card.leverage = leveragePart;
}

const NPC_FIELD_HANDLERS: Readonly<
  Record<string, (card: ParsedAdventureNpcCard, value: string) => void>
> = {
  "drive & faction": applyDriveAndFaction,
  drive: applyDriveAndFaction,
  agenda: (card, value) => (card.agenda = value),
  "active move": (card, value) => (card.tactic = value),
  tactic: (card, value) => (card.tactic = value),
  wants: (card, value) => (card.wants = value),
  goal: (card, value) => (card.wants = value),
  "operates at": (card, value) => (card.operatesAt = value),
  opposes: (card, value) => (card.opposes = value),
  secret: (card, value) => (card.secret = value),
  "secret & leverage": applySecretAndLeverage,
};

/** Parse bullet cards inside `## Important NPCs & Factions` (returns `[]` for prose-only). */
export function parseAdventureNpcCards(body: string): ParsedAdventureNpcCard[] {
  return splitTopLevelCardBlocks(body).map((block) => {
    const card: ParsedAdventureNpcCard = {
      ...createCardShell(block),
      role: block.lead,
    };

    for (const { label, value } of block.fields) {
      if (!value || applyCommonField(card, label, value)) continue;
      NPC_FIELD_HANDLERS[label]?.(card, value);
    }

    return card;
  });
}

const COMMON_HINT_KEYS = ["role", "relation", "leverage", "dilemma"] as const;

const HORIZON_HINT_KEYS = ["hook", "stakes", "gate", "factionOwner"] as const;

function fillMissingKeys<K extends string>(
  target: Record<string, unknown>,
  card: Record<string, unknown>,
  hint: Record<string, unknown> | undefined,
  keys: readonly K[],
): void {
  for (const key of keys) {
    target[key] = card[key] || hint?.[key];
  }
}

function mergeCommonCardHint<T extends CommonCardFields>(
  card: T,
  hint: CommonScenarioHint | undefined,
): CommonCardFields {
  if (!hint) return card;
  const out: CommonCardFields = {
    act: card.act ?? hint.act,
    isHorizon:
      card.isHorizon ??
      (hint.detailState ? hint.detailState === "horizon" : undefined),
  };
  fillMissingKeys(
    out as Record<string, unknown>,
    card as Record<string, unknown>,
    hint as unknown as Record<string, unknown>,
    COMMON_HINT_KEYS,
  );
  fillMissingKeys(
    out as Record<string, unknown>,
    card as Record<string, unknown>,
    hint.horizon as Record<string, unknown> | undefined,
    HORIZON_HINT_KEYS,
  );
  return out;
}

function indexHintsByName<T extends { name: string }>(
  hints?: T[],
): Map<string, T> | null {
  if (!hints?.length) return null;
  return new Map(hints.map((h) => [h.name.trim().toLowerCase(), h] as const));
}

function resolveWayInHint(
  current: string | undefined,
  gatedBy: string | undefined,
): string | undefined {
  if (current) return current;
  return gatedBy ? `Locked; needs ${gatedBy}` : undefined;
}

function resolveConnectionsHint(
  current: string | undefined,
  connectsTo: string[] | undefined,
): string | undefined {
  if (current) return current;
  return connectsTo?.length ? connectsTo.join(", ") : undefined;
}

/** Enrich parsed location cards with matching structured scenario metadata. */
export function enrichLocationCards(
  cards: ParsedAdventureLocationCard[],
  hints?: AdventureScenarioLocationHint[],
): ParsedAdventureLocationCard[] {
  const byName = indexHintsByName(hints);
  if (!byName) return cards;
  return cards.map((card) => {
    const hint = byName.get(card.name.trim().toLowerCase());
    if (!hint) return card;
    return {
      ...card,
      ...mergeCommonCardHint(card, hint),
      description: card.description || hint.description || "",
      hazard: card.hazard || hint.hazard,
      wayIn: resolveWayInHint(card.wayIn, hint.gatedBy),
      connections: resolveConnectionsHint(card.connections, hint.connectsTo),
    };
  });
}

const NPC_HINT_KEYS = ["agenda", "tactic", "operatesAt", "opposes"] as const;

/** Enrich parsed NPC cards with matching scenario metadata, honoring `hideGmSpoilers`. */
export function enrichNpcCards(
  cards: ParsedAdventureNpcCard[],
  hints?: AdventureScenarioNpcHint[],
  options?: { hideGmSpoilers?: boolean },
): ParsedAdventureNpcCard[] {
  const hideSpoilers = Boolean(options?.hideGmSpoilers);
  const byName = indexHintsByName(hints);

  return cards.map((card) => {
    const hint = byName?.get(card.name.trim().toLowerCase());
    const mergedCommon = mergeCommonCardHint(card, hint);
    const enriched: ParsedAdventureNpcCard = {
      ...card,
      ...mergedCommon,
      role: mergedCommon.role || "",
      wants: card.wants || hint?.goal,
      secret: hideSpoilers ? undefined : card.secret || hint?.secret,
    };
    fillMissingKeys(
      enriched as unknown as Record<string, unknown>,
      card as unknown as Record<string, unknown>,
      hint as unknown as Record<string, unknown> | undefined,
      NPC_HINT_KEYS,
    );
    return enriched;
  });
}

function clipWithEllipsis(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  if (maxLen <= 1) return "…".slice(0, maxLen);
  return `${text.slice(0, maxLen - 1).trimEnd()}…`;
}

function assembleBoundedContext(
  coreLines: string[],
  premiseLines: string[],
  maxLen = MAX_ADVENTURE_HANDOFF_CONTEXT,
): string {
  const coreText = coreLines.join("\n").trim();
  if (coreText.length >= maxLen) {
    return clipWithEllipsis(coreText, maxLen);
  }
  const parts = coreText ? [coreText] : [];
  let length = coreText.length;

  for (const line of premiseLines) {
    const clean = line.trim();
    if (!clean) continue;
    const prefixLen = parts.length > 0 ? 1 : 0;
    if (length + prefixLen + clean.length <= maxLen) {
      parts.push(clean);
      length += prefixLen + clean.length;
      continue;
    }
    const remaining = maxLen - length - prefixLen;
    if (remaining >= 24) {
      parts.push(clipWithEllipsis(clean, remaining));
    }
    break;
  }

  return parts.join("\n");
}

function appendLabeledPairs(
  out: string[],
  pairs: ReadonlyArray<readonly [string, string | undefined]>,
): void {
  for (const [label, value] of pairs) {
    if (value?.trim()) out.push(`${label}: ${value.trim()}`);
  }
}

function buildPremiseLines(source: AdventureHandoffSource): string[] {
  const lines: string[] = [];
  const theme = resolveHandoffTheme(source.genre) || source.genre?.trim();
  const cleanColdOpen = source.coldOpen
    ?.replace(/^\*\*Cold Open:\*\*\s*/i, "")
    .trim();
  appendLabeledPairs(lines, [
    ["Adventure", source.title],
    ["Genre", theme],
    ["Premise", source.summary],
    ["Cold Open", cleanColdOpen],
    ["Primary Objective", source.primaryObjective],
  ]);
  return lines;
}

function commonContextPairs(
  card: CommonCardFields,
): ReadonlyArray<readonly [string, string | undefined]> {
  return [
    ["Relation", card.relation],
    ["Leverage", card.leverage],
    ["Dilemma", card.dilemma],
    ["Hook", card.hook],
    ["Stakes", card.stakes],
    ["Gate", card.gate],
    ["Faction", card.factionOwner],
  ];
}

/** Build a bounded, spoiler-safe context string for `/generators/npc`. */
export function buildAdventureNpcHandoffContext(
  card: ParsedAdventureNpcCard,
  source: AdventureHandoffSource,
  options: { hideGmSpoilers: boolean },
): string {
  const core: string[] = ["[Adventure NPC]"];
  appendLabeledPairs(core, [
    ["Name", card.name],
    ["Role", card.role],
    ["Drive & Agenda", card.agenda],
    ["Active Move", card.tactic],
    ["Wants", card.wants],
    ["Operates At", card.operatesAt],
    ["Opposes", card.opposes],
    ...commonContextPairs(card),
    ["Secret", options.hideGmSpoilers ? undefined : card.secret],
  ]);

  return assembleBoundedContext(core, buildPremiseLines(source));
}

/** Build a bounded, spoiler-safe context string for `/generators/encounter` or `/generators/dungeon-generator`. */
export function buildAdventureLocationHandoffContext(
  card: ParsedAdventureLocationCard,
  source: AdventureHandoffSource,
  target: "encounter" | "dungeon-generator",
): string {
  const core: string[] = ["[Adventure Location]"];
  appendLabeledPairs(core, [
    ["Location", card.name],
    ["Description", card.description],
    ["Set-Piece / Hazard", card.hazard],
    ["Way In", card.wayIn],
    ["Connections", card.connections],
    ["Role", card.role],
    ...commonContextPairs(card),
  ]);

  const premise = buildPremiseLines(source);
  if (target === "encounter" && source.tone?.trim()) {
    premise.splice(2, 0, `Tone: ${source.tone.trim()}`);
  }

  return assembleBoundedContext(core, premise);
}

/** Build query parameters for an adventure card handoff. */
export function buildAdventureHandoffQueryParams(
  payload: AdventureCardHandoffPayload,
): URLSearchParams {
  const params = new URLSearchParams({ handoffSource: "adventure" });
  const theme = resolveHandoffTheme(payload.source.genre);
  if (theme) params.set("handoffTheme", theme);

  if (payload.target === "npc") {
    params.set(
      "npcContext",
      buildAdventureNpcHandoffContext(payload.card, payload.source, {
        hideGmSpoilers: payload.hideGmSpoilers,
      }),
    );
    return params;
  }

  if (payload.target === "encounter") {
    params.set(
      "encounterContext",
      buildAdventureLocationHandoffContext(
        payload.card,
        payload.source,
        "encounter",
      ),
    );
    const tone = resolveEncounterTone(payload.source.tone);
    if (tone) params.set("handoffTone", tone);
    return params;
  }

  params.set(
    "dungeonContext",
    buildAdventureLocationHandoffContext(
      payload.card,
      payload.source,
      "dungeon-generator",
    ),
  );
  return params;
}

/** Build relative route path + query string (for `resolve(...)` or `${basePath()}/...`). */
export function buildAdventureHandoffPath(
  payload: AdventureCardHandoffPayload,
): string {
  const params = buildAdventureHandoffQueryParams(payload);
  return `generators/${payload.target}?${params.toString()}`;
}

const SLUG_CLEANUP_KEYS: Readonly<Record<string, readonly string[]>> = {
  encounter: [
    "handoffSource",
    "handoffTheme",
    "encounterContext",
    "handoffTone",
  ],
  "dungeon-generator": ["handoffSource", "handoffTheme", "dungeonContext"],
};

function collectCleanedParamKeys(
  slug: string,
  isAdventureHandoff: boolean,
  searchParams: Pick<URLSearchParams, "has">,
): string[] {
  const candidates =
    slug === "npc"
      ? isAdventureHandoff
        ? ["handoffSource", "handoffTheme", "npcContext"]
        : []
      : (SLUG_CLEANUP_KEYS[slug] ?? []);
  return candidates.filter((key) => searchParams.has(key));
}

/** Parse adventure handoff params for a target slug and report consumed keys for URL cleanup. */
export function parseAdventureHandoffParams(
  slug: string,
  searchParams: Pick<URLSearchParams, "get" | "has">,
): ParsedAdventureHandoffParams {
  const isAdventureHandoff = searchParams.get("handoffSource") === "adventure";
  const isTargetSlug =
    slug === "npc" || slug === "encounter" || slug === "dungeon-generator";

  return {
    isAdventureHandoff,
    npcContext: slug === "npc" ? (searchParams.get("npcContext") ?? "") : "",
    encounterContext:
      slug === "encounter" ? (searchParams.get("encounterContext") ?? "") : "",
    dungeonContext:
      slug === "dungeon-generator"
        ? (searchParams.get("dungeonContext") ?? "")
        : "",
    handoffTheme: isTargetSlug
      ? resolveHandoffTheme(searchParams.get("handoffTheme"))
      : "",
    handoffTone:
      slug === "encounter"
        ? resolveEncounterTone(searchParams.get("handoffTone"))
        : "",
    paramKeysToClean: collectCleanedParamKeys(
      slug,
      isAdventureHandoff,
      searchParams,
    ),
  };
}

/**
 * Extract a spoiler-minimal handoff source from generated adventure output.
 * Intentionally excludes `hiddenTruth`, `villainMotive`, `midpointTurn`, and `initialSituation`.
 */
export function extractAdventureHandoffSource(
  data:
    | {
        title?: string;
        summary?: string;
        adventureScenario?: AdventureScenarioHandoffHints;
      }
    | null
    | undefined,
  worldTheme?: string,
): AdventureHandoffSource | undefined {
  if (!data) return undefined;
  const scenario = data.adventureScenario;
  return {
    title: data.title ?? "",
    summary: data.summary,
    genre: scenario?.genre ?? worldTheme,
    tone: scenario?.tone,
    coldOpen: scenario?.lockedTruth?.coldOpen,
    primaryObjective: scenario?.lockedTruth?.primaryObjective,
    locations: scenario?.locations?.map((loc) => ({
      name: loc.name,
      description: loc.description,
      detailState: loc.detailState,
      act: loc.act,
      hazard: loc.hazard,
      gatedBy: loc.gatedBy,
      connectsTo: loc.connectsTo,
      role: loc.role,
      relation: loc.relation,
      leverage: loc.leverage,
      dilemma: loc.dilemma,
      horizon: loc.horizon
        ? {
            hook: loc.horizon.hook,
            stakes: loc.horizon.stakes,
            gate: loc.horizon.gate,
            factionOwner: loc.horizon.factionOwner,
          }
        : undefined,
    })),
    npcs: scenario?.npcs?.map((npc) => ({
      name: npc.name,
      role: npc.role,
      detailState: npc.detailState,
      act: npc.act,
      agenda: npc.agenda,
      tactic: npc.tactic,
      goal: npc.goal,
      operatesAt: npc.operatesAt,
      opposes: npc.opposes,
      relation: npc.relation,
      secret: npc.secret,
      leverage: npc.leverage,
      dilemma: npc.dilemma,
      horizon: npc.horizon
        ? {
            hook: npc.horizon.hook,
            stakes: npc.horizon.stakes,
            gate: npc.horizon.gate,
            factionOwner: npc.horizon.factionOwner,
          }
        : undefined,
    })),
  };
}
